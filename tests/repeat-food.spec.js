const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const destination = (page) => page.locator('.hero-date input[type="date"]');
const dialog = (page) => page.getByRole("dialog", { name: "Повторить еду" });
const repeat = (page) => button(page, "Повторить еду").click();
const checks = (page) => dialog(page).getByRole("checkbox");
const selection = (page) => dialog(page).getByRole("group", { name: "Что выбрано" });
const book = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));
const day = (number) => "2026-12-" + number;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-20T00:15:00+03:00"));
  await page.goto(diary);
  await page.getByLabel("Дата начала ведения дневника").fill(day(15));
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await button(page, "Открыть дневник").click();
});

async function add(page, number, text) {
  await destination(page).fill(day(number));
  await button(page, "Добавить").click();
  await page.getByRole("combobox").fill(text);
  await page.locator("form .submit").click();
  await expect(page.getByRole("combobox")).toHaveCount(0);
}

async function source(page, number) {
  const field = page.getByLabel("Дата источника");
  if (!await field.isVisible()) await button(page, "Другая дата").click();
  await field.fill(day(number));
  await expect(dialog(page).getByRole("heading", { name: new RegExp(number + " декабря") })).toBeVisible();
}

test("19-е и 17-е в одной подборке, возврат к источнику и двойной клик", async ({ page }, info) => {
  await add(page, 17, "Котлета 100 г");
  await add(page, 19, "Гречка 150, Яйцо 2");
  await add(page, 20, "Творог 100 г");
  await page.locator("textarea").fill("Сохранить заметку");
  const before = await book(page);
  await repeat(page);
  await expect(dialog(page)).toContainText("Добавить в дневник за 20 декабря 2026");
  await expect(dialog(page).getByRole("heading", { name: /19 декабря/ })).toBeVisible();
  await expect(button(page, "Добавить 0 позиций")).toBeDisabled();
  await expect(checks(page)).toHaveCount(2);
  await expect(dialog(page).getByRole("checkbox", { checked: true })).toHaveCount(0);
  await checks(page).first().check();
  await checks(page).last().check();
  await source(page, 17);
  await checks(page).check();
  await expect(button(page, "Добавить 3 позиции")).toBeEnabled();
  await source(page, 18);
  await expect(checks(page)).toHaveCount(0);
  await expect(dialog(page).getByText("За этот день нет записей о еде.")).toBeVisible();
  await expect(selection(page).getByRole("group")).toHaveCount(3);
  await source(page, 19);
  await expect(dialog(page).getByRole("checkbox", { checked: true })).toHaveCount(2);
  await expect(selection(page)).toContainText("17 декабря");
  await expect(selection(page)).toContainText("19 декабря");
  await expect(dialog(page).getByText("≈ 550 ккал")).toBeVisible();
  await expect(destination(page)).toHaveValue(day(20));
  expect(await book(page)).toEqual(before);
  await button(page, "Готово").click();
  await dialog(page).screenshot({ path: info.outputPath("repeat-food.png") });
  await button(page, "Добавить 3 позиции").dblclick();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator(".food-entry")).toHaveCount(4);
  await page.reload();
  const after = await book(page);
  const original = before.days[day(20)];
  const target = after.days[day(20)];
  expect(target.food.map((item) => item.name)).toEqual(["Творог", "Гречка", "Яйцо", "Котлета"]);
  expect(target.food.map((item) => item.g)).toEqual([100, 150, 100, 100]);
  expect(target.food[2].pieces).toBe(2);
  expect(target).toEqual({ ...original, food: [original.food[0], ...target.food.slice(1)] });
  expect(after).toEqual({ ...before, days: { ...before.days, [day(20)]: target } });
  const ids = Object.values(after.days).flatMap((d) => d.food.map((f) => f.id));
  expect(ids.every(Boolean)).toBe(true);
  expect(new Set(ids).size).toBe(7);
  await expect(page.getByText("≈ 671 ккал")).toBeVisible();
});

test("Одинаковые порции, удаление с другой даты, снятие галочки и отмена", async ({ page }) => {
  await add(page, 17, "Гречка 150");
  await add(page, 19, "Гречка 150, Гречка 150, Гречка 200");
  await button(page, "Сегодня").click();
  const before = await book(page);
  await repeat(page);
  for (const row of await checks(page).all()) await row.check();
  await source(page, 17);
  await checks(page).check();
  await expect(button(page, "Добавить 4 позиции")).toBeEnabled();
  await selection(page).getByRole("button", { name: /Убрать из подборки .*19 декабря/ }).nth(1).click();
  await source(page, 19);
  await expect(checks(page).first()).toBeChecked();
  await expect(checks(page).nth(1)).not.toBeChecked();
  await expect(checks(page).last()).toBeChecked();
  await checks(page).first().uncheck();
  await expect(button(page, "Добавить 2 позиции")).toBeEnabled();
  await expect(selection(page).getByRole("spinbutton").first()).toHaveValue("200");
  await source(page, 17);
  await expect(checks(page)).toBeChecked();
  await button(page, "Отмена").click();
  expect(await book(page)).toEqual(before);
  await repeat(page);
  await expect(button(page, "Добавить 0 позиций")).toBeDisabled();
  await expect(dialog(page).getByRole("checkbox", { checked: true })).toHaveCount(0);
  await checks(page).first().press("Space");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(await book(page)).toEqual(before);
});

test("Копии старых записей используют свои КБЖУ и вес штуки, назначение в прошлом", async ({ page }) => {
  const before = await book(page);
  const empty = { ...before.days[day(15)], weight: "" };
  before.products = [{ name: "Яйцо", unit: "pieces", pieceWeight: 60, v: [170, 15, 11, 1] }];
  const egg = { name: "Яйцо", pieces: 2, pieceWeight: 45, g: 90, v: [150, 12, 10, 1] };
  before.days[day(17)] = { ...empty, food: [egg, egg, { name: "Гречка", g: 150, v: [100, 4, 1, 21] }] };
  await page.evaluate((data) => localStorage.setItem("quiet-day-v1", JSON.stringify(data)), before);
  await page.reload();
  await destination(page).fill(day(18));
  await repeat(page);
  await expect(dialog(page)).toContainText("Добавить в дневник за 18 декабря");
  await checks(page).nth(1).check();
  await checks(page).last().check();
  const copies = selection(page);
  await copies.getByLabel("Вес порции Гречка").fill("0");
  await expect(button(page, "Добавить 2 позиции")).toBeDisabled();
  await copies.getByLabel("Вес порции Гречка").fill("200");
  await copies.getByLabel("Количество Яйцо").fill("1.5");
  await expect(button(page, "Добавить 2 позиции")).toBeDisabled();
  await copies.getByLabel("Количество Яйцо").fill("2");
  await button(page, "Увеличить количество").click();
  await expect(copies).toContainText("3 × 45 г = 135 г");
  await expect(dialog(page).getByText("≈ 403 ккал")).toBeVisible();
  await expect(dialog(page).locator(".macros b")).toHaveText(["24 г", "16 г", "43 г"]);
  await source(page, 16);
  await expect(page.getByLabel("Дата источника")).toHaveAttribute("max", day(17));
  await source(page, 17);
  await expect(checks(page).first()).not.toBeChecked();
  await expect(checks(page).nth(1)).toBeChecked();
  await expect(copies.getByLabel("Количество Яйцо")).toHaveValue("3");
  expect(await book(page)).toEqual(before);
  await button(page, "Добавить 2 позиции").press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await expect(destination(page)).toHaveValue(day(18));
  await page.reload();
  const after = await book(page);
  expect(after.days[day(18)].food).toMatchObject([
    { ...egg, pieces: 3, g: 135 }, { name: "Гречка", g: 200, v: [100, 4, 1, 21] },
  ]);
  expect(after.days[day(17)]).toEqual(before.days[day(17)]);
  expect(after.products).toEqual(before.products);
  expect(after.days[day(20)]).toBeUndefined();
});

test("Узкий экран, пустой источник и управление клавиатурой", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await add(page, 17, "Яйцо 2, Гречка 150");
  await button(page, "Сегодня").click();
  await button(page, "Повторить еду").press("Enter");
  await expect(checks(page)).toHaveCount(0);
  await button(page, "Другая дата").press("Space");
  const field = page.getByLabel("Дата источника");
  await expect(field).toBeFocused();
  await field.fill(day(17));
  await checks(page).first().press("Space");
  await expect(button(page, "Добавить 1 позицию")).toBeEnabled();
  await button(page, "Увеличить количество").press("Enter");
  await expect(selection(page).getByLabel("Количество Яйцо")).toHaveValue("3");
  await page.screenshot({ path: info.outputPath("repeat-mobile.png") });
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await dialog(page).evaluate((el) => [el, ...el.querySelectorAll("form,.repeat-body,.repeat-copy")]
      .every((node) => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
  }
  await button(page, "Добавить 1 позицию").press("Space");
  await expect(page.locator(".food-entry")).toContainText("3 шт. · 150 г");
});

test("Длинный список, граница месяца и закрытие без записи", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const data = await book(page);
  data.start = "2026-11-30";
  data.days[data.start] = {
    ...data.days[day(15)],
    food: Array.from({ length: 11 }, (_, i) => ({
      name: "Гречка с овощами и шампиньонами", g: 100 + i, v: [100, 4, 1, 21],
    })),
  };
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  await destination(page).fill("2026-12-01");
  await repeat(page);
  await expect(dialog(page)).toContainText("30 ноября 2026");
  for (const row of await checks(page).all()) await row.check();
  await expect(button(page, "Добавить 11 позиций")).toBeInViewport();
  await selection(page).getByRole("spinbutton").last().fill("210");
  await expect(button(page, "Добавить 11 позиций")).toBeInViewport();
  await button(page, "Закрыть без сохранения").click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await book(page)).toEqual(data);
});
