const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-18T09:00:00+03:00"));
  await page.goto(diary);
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await page.getByRole("button", { name: "Открыть дневник" }).click();
  await expect(page.getByText("Сохранено на устройстве")).toBeVisible();
});

test("Утренний вес по датам и после перезагрузки", async ({ page }, info) => {
  const date = page.locator('input[type="date"]');
  const arrows = page.locator(".hero-date .row").first().getByRole("button");
  const back = arrows.first();
  const forward = arrows.last();
  const hero = page.locator(".hero");
  const weight = hero.getByLabel(/Старт 130 · Цель 100/);
  const bar = hero.getByRole("progressbar", { name: "Прогресс к цели по весу" });
  await expect(hero.getByRole("heading", { name: "Утренний вес" })).toBeVisible();
  await expect(page.locator(".grid input[inputmode=decimal]")).toHaveCount(0);

  async function checkStart() {
    await expect(date).toHaveValue("2026-12-18");
    await expect(back).toBeDisabled();
    await expect(weight).toHaveValue("130");
    await expect(page.getByText("Стартовый вес")).toBeVisible();
    await expect(page.getByText("До цели 30 кг")).toBeVisible();
    await expect(bar).toHaveJSProperty("position", 0);
  }

  async function checkToday() {
    await expect(date).toHaveValue("2026-12-20");
    await expect(forward).toBeDisabled();
    await expect(weight).toHaveValue("127,5");
    await expect(page.getByText("На 2,5 кг меньше, чем на старте")).toBeVisible();
    await expect(page.getByText("До цели 27,5 кг")).toBeVisible();
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((el) => el.position)).toBeCloseTo(2.5 / 30, 6);
  }

  await checkStart();
  await page.clock.setFixedTime(new Date("2026-12-20T09:00:00+03:00"));
  await page.reload();
  await expect(weight).toHaveValue("");
  await expect(bar).toHaveCount(0);
  await weight.pressSequentially("127,5");
  await weight.blur();
  await checkToday();
  expect((await hero.boundingBox()).height).toBeLessThanOrEqual(136);

  await back.click();
  await expect(date).toHaveValue("2026-12-19");
  await expect(weight).toHaveValue("");
  await expect(bar).toHaveCount(0);
  await weight.fill("129");
  await back.click();
  await checkStart();
  await page.screenshot({ path: info.outputPath("start.png"), fullPage: true });
  await forward.click();
  await expect(weight).toHaveValue("129");
  await expect(page.getByText("До цели 29 кг")).toBeVisible();
  await page.getByRole("button", { name: "Сегодня" }).click();
  await checkToday();
  await page.reload();
  await checkToday();
  await page.screenshot({ path: info.outputPath("today.png"), fullPage: true });

  await date.fill("2026-12-18");
  await checkStart();
  await date.fill("2026-12-19");
  await expect(weight).toHaveValue("129");
  await forward.click();
  await checkToday();
  await back.click();
  await page.reload();
  await checkToday();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath("mobile.png"), fullPage: true });
  await expect(page.locator(".weight-progress")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("Оба разделителя работают в целях и утреннем весе", async ({ page }) => {
  await page.getByRole("button", { name: "Настройки" }).click();
  const initial = page.getByLabel("Начальный вес, кг");
  const target = page.getByLabel("Желаемый вес, кг");
  const save = page.getByRole("button", { name: "Сохранить" });
  await initial.fill("130,5");
  await target.fill("0");
  await save.click();
  await expect(target).toHaveAttribute("aria-invalid", "true");
  await target.fill("100.5");
  await save.click();

  const weight = page.getByLabel(/Старт 130,5 · Цель 100,5/);
  for (const raw of ["127.5", "127,5"]) {
    await weight.fill("");
    await weight.pressSequentially(raw);
    await weight.blur();
    await page.reload();
    await expect(weight).toHaveValue("127,5");
    await expect(page.getByText("На 3 кг меньше, чем на старте")).toBeVisible();
    await expect(page.getByText("До цели 27 кг")).toBeVisible();
  }
  for (const raw of ["127,,5", "-1", "127.51", "1e2"]) {
    await weight.fill(raw);
    await expect(page.getByRole("alert")).toBeVisible();
  }
  await page.reload();
  await expect(weight).toHaveValue("127,5");
  await weight.fill("");
  await page.reload();
  await expect(weight).toHaveValue("");
});

async function addExercise(page, name, reps) {
  await page.getByRole("button", { name: "Упражнение", exact: true }).click();
  await page.getByPlaceholder("Например, приседания").fill(name);
  await page.getByRole("button", { name: "Сохранить" }).click();
  await page.getByLabel(name, { exact: true }).fill(reps);
}

test("Еда, шаги, упражнения и заметки сохраняются", async ({ page }) => {
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByRole("combobox").fill("100 г яблоко, 100 г банан");
  await expect(page.locator("form")).toContainText("≈ 141 ккал");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await page.getByLabel("Шаги").fill("6500");
  await addExercise(page, "Приседания", "10");
  const note = page.getByPlaceholder("Что запомнилось сегодня?");
  await note.fill("Прогулка в парке");
  await page.reload();
  await expect(page.getByText("≈ 141 ккал")).toBeVisible();
  await expect(page.getByText("Осталось 1859 ккал")).toBeVisible();
  await expect(page.getByLabel("Шаги")).toHaveValue("6500");
  await expect(page.getByLabel("Приседания", { exact: true })).toHaveValue("10");
  await expect(note).toHaveValue("Прогулка в парке");
});

test("Перетаскивание меняет порядок, сохраняя повторы и историю", async ({ page }, info) => {
  const grip = (name) => page.getByRole("button", { name: "Переместить " + name });
  const order = page.locator(".exercise > span");
  const first = "Приседания";
  const second = "Отжимания";
  const third = "Выпады";
  await addExercise(page, first, "10");
  await expect(grip(first)).toHaveCount(0);
  await addExercise(page, second, "7");
  await addExercise(page, third, "12");
  await grip(first).dragTo(grip(third));
  await expect(order).toHaveText([second, third, first]);
  await page.reload();
  await expect(order).toHaveText([second, third, first]);
  for (const [name, reps] of [[first, "10"], [second, "7"], [third, "12"]]) {
    await expect(page.getByLabel(name, { exact: true })).toHaveValue(reps);
  }
  await page.screenshot({ path: info.outputPath("exercises.png"), fullPage: true });

  await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
  await page.reload();
  await expect(order).toHaveText([second, third, first]);
  await expect(page.getByLabel(first, { exact: true })).toHaveValue("10");
  await grip(first).dragTo(grip(second));
  await expect(order).toHaveText([first, second, third]);
  await page.locator('input[type="date"]').fill("2026-12-18");
  await expect(order).toHaveText([second, third, first]);
  await grip(third).press("ArrowUp");
  await expect(order).toHaveText([third, second, first]);
  await expect(page.getByLabel(third, { exact: true })).toHaveValue("12");
  await page.getByRole("button", { name: "Сегодня" }).click();
  await expect(order).toHaveText([first, second, third]);
  await page.clock.setFixedTime(new Date("2026-12-20T09:00:00+03:00"));
  await page.reload();
  await expect(order).toHaveText([first, second, third]);
});

test("Упражнения на узком экране, отмена и управление стрелками", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const first = "Приседания с паузой";
  const second = "Отжимания";
  await addExercise(page, first, "15");
  await addExercise(page, second, "8");
  const grip = page.getByRole("button", { name: "Переместить " + first });
  const order = page.locator(".exercise > span");
  await grip.hover();
  await page.mouse.down();
  await page.getByRole("button", { name: "Переместить " + second }).hover();
  await expect(page.locator(".moving")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(order).toHaveText([first, second]);
  await grip.press("ArrowDown");
  await expect(order).toHaveText([second, first]);
  await page.reload();
  await expect(order).toHaveText([second, first]);
  await page.screenshot({ path: info.outputPath("exercises-mobile.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Убрать упражнение" }).first().click();
  await expect(order).toHaveText([first]);
  await expect(page.getByLabel(first, { exact: true })).toHaveValue("15");
});

const done = (page, name) => page.getByRole("button", { name: "Выполнено — " + name, exact: true });
const repeats = (page, name) => page.getByRole("spinbutton", { name, exact: true });
const readBook = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));

test("Выполнение независимо от числа повторов, мышь и клавиатура", async ({ page }, info) => {
  const name = "Приседания";
  await addExercise(page, name, "12");
  await addExercise(page, "Отжимания", "8");
  const activity = page.locator(".activity");
  const toggle = done(page, name);
  const input = repeats(page, name);
  await expect(activity.getByText("Повторы", { exact: true })).toHaveCount(1);
  await expect(input).toHaveAccessibleDescription("Повторы");
  await expect(activity).not.toContainText(/(^|[^а-яё])раз(?![а-яё])/i);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle.locator("svg")).toBeHidden();
  await toggle.click();
  await expect(input).toHaveValue("12");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle.locator("svg")).toBeVisible();
  await expect(activity.getByRole("button", { pressed: true })).toHaveAccessibleName("Выполнено — " + name);
  await input.fill("15");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(done(page, "Отжимания")).toHaveAttribute("aria-pressed", "false");
  await expect(input).toHaveValue("15");
  await activity.screenshot({ path: info.outputPath("completion.png") });
  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(input).toHaveValue("15");
  await input.fill("20");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(input).toHaveValue("20");
});

test("Переносятся только план и порядок, отметки и правки в прошлом остаются на своей дате", async ({ page }) => {
  const first = "Приседания";
  const second = "Выпады";
  const grip = (name) => page.getByRole("button", { name: "Переместить " + name });
  const order = page.locator(".exercise > span");
  await addExercise(page, first, "10");
  await addExercise(page, second, "8");
  await done(page, first).click();
  await grip(first).dragTo(grip(second));
  await page.reload();
  await expect(order).toHaveText([second, first]);
  await expect(done(page, first)).toHaveAttribute("aria-pressed", "true");
  await expect(done(page, second)).toHaveAttribute("aria-pressed", "false");

  await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
  await page.reload();
  await expect(order).toHaveText([second, first]);
  await expect(repeats(page, first)).toHaveValue("10");
  await expect(repeats(page, second)).toHaveValue("8");
  await expect(page.locator('.exercise [aria-pressed="true"]')).toHaveCount(0);
  await done(page, second).click();
  await repeats(page, second).fill("12");
  await page.getByRole("button", { name: "Предыдущий день" }).click();
  await expect(done(page, first)).toHaveAttribute("aria-pressed", "true");
  await expect(done(page, second)).toHaveAttribute("aria-pressed", "false");
  await expect(repeats(page, second)).toHaveValue("8");
  await repeats(page, second).fill("30");
  await done(page, first).click();
  await grip(first).press("ArrowUp");
  await page.getByRole("button", { name: "Сегодня" }).click();
  await expect(order).toHaveText([second, first]);
  await expect(done(page, second)).toHaveAttribute("aria-pressed", "true");
  await expect(repeats(page, second)).toHaveValue("12");
  const days = (await readBook(page)).days;
  await page.clock.setFixedTime(new Date("2026-12-21T09:00:00+03:00"));
  await page.reload();
  await expect(order).toHaveText([second, first]);
  await expect(repeats(page, second)).toHaveValue("12");
  await expect(page.locator('.exercise [aria-pressed="true"]')).toHaveCount(0);
  await done(page, first).click();
  const saved = await readBook(page);
  for (const date of Object.keys(days)) expect(saved.days[date]).toEqual(days[date]);
});

test("Старые повторы не считаются выполненными, удаление не оставляет галочку", async ({ page }) => {
  const legacy = await readBook(page);
  const name = "Планка";
  legacy.names = [name];
  legacy.days[legacy.start].names = [name];
  legacy.days[legacy.start].reps = { [name]: "5" };
  await page.evaluate((data) => localStorage.setItem("quiet-day-v1", JSON.stringify(data)), legacy);
  await page.reload();
  await expect(done(page, name)).toHaveAttribute("aria-pressed", "false");
  await expect(repeats(page, name)).toHaveValue("5");
  await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
  await page.reload();
  await expect(repeats(page, name)).toHaveValue("5");
  await done(page, name).click();
  await page.getByRole("button", { name: "Убрать упражнение" }).click();
  await expect(page.getByText("Повторы", { exact: true })).toHaveCount(0);
  await addExercise(page, name, "7");
  await expect(done(page, name)).toHaveAttribute("aria-pressed", "false");
  expect((await readBook(page)).days[legacy.start]).toEqual(legacy.days[legacy.start]);
});

test.describe("Отметки на телефоне", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 800 } });
  test("Касание, длинные названия и выравнивание колонки", async ({ page }, info) => {
    const name = "Приседания с паузой";
    await addExercise(page, name, "15");
    await addExercise(page, "Выпады", "10");
    await done(page, name).tap();
    await expect(done(page, name)).toHaveAttribute("aria-pressed", "true");
    const activity = page.locator(".activity");
    await activity.screenshot({ path: info.outputPath("completion-mobile.png") });
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      const heading = await activity.getByText("Повторы", { exact: true }).boundingBox();
      const input = await repeats(page, name).boundingBox();
      const mark = await done(page, name).boundingBox();
      expect(Math.abs((heading.x + heading.width / 2) - (input.x + input.width / 2))).toBeLessThan(1);
      expect(mark.x + mark.width).toBeLessThanOrEqual(input.x);
      expect(mark.width).toBeGreaterThanOrEqual(44);
      expect(await activity.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await done(page, name).tap();
    await expect(done(page, name)).toHaveAttribute("aria-pressed", "false");
    await expect(repeats(page, name)).toHaveValue("15");
  });
});
