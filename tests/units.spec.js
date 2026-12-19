const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const button = (page, name) => page.getByRole("button", { name, exact: true });
const query = (page) => page.getByRole("combobox");
const count = (page) => page.locator(".piece-count input");
const grams = (page) => page.locator(".portion label.line input");
const weight = (page) => page.getByLabel("Вес одной штуки", { exact: true });
const kcal = (page, n) => expect(page.locator("form b")).toHaveText("≈ " + n + " ккал");
const book = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));
const open = (page) => button(page, "Добавить").click();

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-19T10:00:00+03:00"));
  await page.goto(pathToFileURL(resolve(__dirname, "../Diary.html")).href);
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await button(page, "Открыть дневник").click();
  await open(page);
});

test("Единица из справочника и явный вес порции в граммах", async ({ page }, info) => {
  await query(page).fill("Яйцо");
  await expect(count(page)).toHaveValue("1");
  await expect(button(page, "Уменьшить количество")).toBeDisabled();
  await kcal(page, 78);
  for (const text of ["Яйцо 3", "3 яйца", "Яйцо 3 шт"]) {
    await query(page).fill(text);
    await expect(count(page)).toHaveValue("3");
    await expect(page.locator(".portion-weight")).toHaveText("3 × 50 г = 150 г");
    await kcal(page, 233);
    if (text === "Яйцо 3")
      await page.locator("form").screenshot({ path: info.outputPath("pieces.png") });
  }
  await query(page).fill("Яйцо 150 г");
  await expect(count(page)).toHaveCount(0);
  await expect(grams(page)).toHaveValue("150");
  await kcal(page, 233);
  await query(page).fill("Гречка 150");
  await expect(grams(page)).toHaveValue("150");
  await kcal(page, 165);
});

test("Подсказки, кнопки и ручное количество сохраняют соседние порции", async ({ page }) => {
  await query(page).fill("Гречка 150, Яй");
  await page.getByRole("option", { name: "Яйцо" }).click();
  await query(page).pressSequentially(" 3 шт, Яйцо 100 г");
  await expect(count(page)).toHaveValue("3");
  await button(page, "Увеличить количество").click();
  await expect(query(page)).toHaveValue("Гречка 150, Яйцо 4 шт, Яйцо 100 г");
  await button(page, "Уменьшить количество").click();
  await expect(count(page)).toHaveValue("3");
  await count(page).fill("0");
  await button(page, "Добавить в дневник").click();
  await expect(count(page)).toBeVisible();
  await count(page).fill("2");
  await kcal(page, 475);
  await button(page, "Добавить в дневник").click();
  await page.reload();
  const data = await book(page);
  const rows = data.days[data.start].food;
  expect(rows.map((item) => item.g)).toEqual([150, 100, 100]);
  expect(rows[1]).toMatchObject({ name: "Яйцо", pieces: 2, pieceWeight: 50 });
  expect(rows[2].pieces).toBeUndefined();
  await expect(page.locator(".macros b")).toHaveText(["32 г", "24 г", "34 г"]);
});

test("Карточка яйца меняет будущие порции, история и старый справочник сохраняются", async ({ page }, info) => {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("quiet-day-v1"));
    data.products = [{ name: "Пита", v: [200, 8, 4, 33] }];
    data.days[data.start].food = [{ name: "Яйцо", g: 55, v: [155, 13, 11, 1] }];
    localStorage.setItem("quiet-day-v1", JSON.stringify(data));
  });
  await page.reload();
  await open(page);
  await query(page).fill("Яйцо 3, Пита 75");
  await button(page, "Добавить в дневник").click();
  const before = await book(page);
  await open(page);
  await query(page).fill("Яйцо");
  await button(page, "Настроить продукт Яйцо").click();
  await expect(weight(page)).toHaveValue("50");
  await expect(page.getByText("Без скорлупы")).toBeVisible();
  await page.locator("form").screenshot({ path: info.outputPath("product-card.png") });
  await weight(page).fill("60");
  await button(page, "Сохранить продукт").click();
  await kcal(page, 93);
  await page.reload();
  await open(page);
  await query(page).fill("3 яйца");
  await kcal(page, 279);
  const data = await book(page);
  expect(data.days).toEqual(before.days);
  expect(data.days[data.start].food.map((item) => item.g)).toEqual([55, 150, 75]);
  expect(data.products[0]).toEqual(before.products[0]);
  expect(data.products[1]).toMatchObject({ name: "Яйцо", unit: "pieces", pieceWeight: 60 });
});

test("Новый штучный продукт, обязательный вес, БЖУ и возврат к граммам", async ({ page }, info) => {
  await button(page, "Новый продукт").click();
  await page.getByLabel("Название").fill("Батончик");
  await button(page, "В штуках").click();
  await page.getByLabel("Белки").fill("10");
  await page.getByLabel("Жиры").fill("4");
  await page.getByLabel("Углеводы").fill("20");
  const calories = page.getByLabel("ккал", { exact: true });
  await expect(calories).toHaveValue("156");
  await calories.fill("180");
  await page.getByLabel("Жиры").fill("5");
  await expect(calories).toHaveValue("180");
  for (const invalid of ["", "0", "-1"]) {
    await weight(page).fill(invalid);
    await button(page, "Сохранить продукт").click();
    await expect(weight(page)).toBeVisible();
  }
  await weight(page).fill("40");
  await weight(page).blur();
  await page.locator("form").screenshot({ path: info.outputPath("new-product.png") });
  await button(page, "Сохранить продукт").click();
  await expect(count(page)).toHaveValue("1");
  await kcal(page, 72);
  const created = await book(page);
  expect(created.days[created.start].food).toHaveLength(0);
  expect(created.products).toEqual([{ name: "Батончик", unit: "pieces", pieceWeight: 40, v: [180, 10, 5, 20] }]);
  await page.reload();
  await open(page);
  await query(page).fill("Бат 3");
  await page.getByRole("option", { name: "Батончик" }).click();
  await expect(count(page)).toHaveValue("3");
  await kcal(page, 216);
  await button(page, "Настроить продукт Батончик").click();
  await button(page, "В граммах").click();
  await expect(weight(page)).toHaveCount(0);
  await button(page, "Сохранить продукт").click();
  await expect(grams(page)).toHaveValue("120");
  await expect(query(page)).toHaveValue("Батончик 120 г");
  await page.reload();
  await open(page);
  await query(page).fill("Батончик 150");
  await kcal(page, 270);
  expect((await book(page)).products).toEqual([{ name: "Батончик", unit: "grams", v: [180, 10, 5, 20] }]);
});

test("Составное название остаётся одной карточкой рядом с другими продуктами", async ({ page }) => {
  await button(page, "Новый продукт").click();
  await page.getByLabel("Название").fill("Пита с сыром");
  await button(page, "В штуках").click();
  await weight(page).fill("90");
  await page.getByLabel("Белки").fill("10");
  await page.getByLabel("Жиры").fill("4");
  await page.getByLabel("Углеводы").fill("20");
  await button(page, "Сохранить продукт").click();
  await kcal(page, 140);
  await page.reload();
  await open(page);
  await query(page).fill("Яйцо, Пита с сыром 2, Гречка 150");
  await expect(count(page)).toHaveCount(2);
  await count(page).first().fill("3");
  await count(page).last().fill("4");
  await expect(query(page)).toHaveValue("Яйцо 3 шт, Пита с сыром 4 шт, Гречка 150");
  await kcal(page, 959);
});

test("На телефоне можно создать продукт прямо в порции и указать дробный вес штуки", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await query(page).fill("Пита");
  await button(page, "В штуках").click();
  await weight(page).fill("45,5");
  await page.getByLabel("Белки").fill("10");
  await page.getByLabel("Жиры").fill("4");
  await page.getByLabel("Углеводы").fill("20");
  await button(page, "Увеличить количество").click();
  await kcal(page, 142);
  await button(page, "Добавить в дневник").click();
  await page.reload();
  await open(page);
  await query(page).fill("Пита 2");
  await expect(page.locator(".portion-weight")).toHaveText("2 × 45,5 г = 91 г");
  await kcal(page, 142);
  await page.screenshot({ path: info.outputPath("units-mobile.png") });
  expect(await page.locator("form").evaluate((form) => form.scrollWidth <= form.clientWidth)).toBe(true);
});
