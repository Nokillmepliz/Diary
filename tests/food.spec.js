const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const unknown = "Нет в справочнике, укажите КБЖУ на 100 грамм";
const input = (page) => page.getByRole("combobox");
const option = (page, name) => page.getByRole("option", { name, exact: true });
const grams = (page) => page.locator("form label input");
const save = (page) => page.getByRole("button", { name: "Сохранить" });
const kcal = (page, n) => expect(page.locator("form b")).toHaveText("≈ " + n + " ккал");
const book = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));

async function open(page) {
  await page.getByRole("button", { name: "Добавить" }).click();
}

async function potato(page, weight = "180") {
  await input(page).fill("Картоф");
  await option(page, "Картофель").click();
  await kcal(page, 153);
  await grams(page).fill(weight);
  await input(page).press("End");
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-19T10:00:00+03:00"));
  await page.goto(diary);
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await page.getByRole("button", { name: "Открыть дневник" }).click();
  await open(page);
});

test("Фри привязывается только после явного выбора, вес остаётся 180 г", async ({ page }) => {
  await potato(page);
  await input(page).pressSequentially(" ф");
  await kcal(page, 0);
  await expect(page.getByText(unknown)).toHaveCount(0);
  await expect(option(page, "Картофель фри")).toBeVisible();
  await input(page).pressSequentially("ри");
  await kcal(page, 0);
  await expect(save(page)).toBeDisabled();
  await option(page, "Картофель фри").click();
  await expect(grams(page)).toHaveValue("180");
  await kcal(page, 562);
  await save(page).click();
  await page.reload();
  await expect(page.locator(".macros b")).toHaveText(["6 г", "27 г", "75 г"]);
  const data = await book(page);
  expect(data.days[data.start].food[0]).toMatchObject({
    name: "Картофель фри", g: 180, v: [312, 3.43, 14.73, 41.44],
  });
  expect(data.products).toHaveLength(0);
});

test("Новая карточка сохраняется отдельно и доступна повторно без дубликатов", async ({ page }) => {
  await potato(page, "215");
  await input(page).pressSequentially(" по-домашнему");
  await expect(page.getByText(unknown)).toBeVisible();
  await expect(grams(page)).toHaveValue("215");
  await kcal(page, 0);
  const fields = page.locator("form .row input");
  await expect(fields).toHaveCount(4);
  const v = [200, 3, 8, 29];
  for (const [i, value] of v.entries()) {
    await expect(fields.nth(i)).toHaveValue("");
    await fields.nth(i).fill(String(value));
  }
  await kcal(page, 430);
  await save(page).click();
  await page.reload();
  await open(page);
  await potato(page, "125");
  await input(page).fill("КАРТОФЕЛЬ   ПО-ДОМАШНЕМУ");
  await kcal(page, 0);
  await input(page).press("Enter");
  await expect(grams(page)).toHaveValue("125");
  await kcal(page, 250);
  await save(page).click();
  const data = await book(page);
  expect(data.products).toEqual([{ name: "Картофель по-домашнему", v }]);
  expect(data.days[data.start].food.map((x) => x.g)).toEqual([215, 125]);
  await open(page);
  await potato(page);
  await kcal(page, 153);
});

test("Начало, середина, удаление и вставка из буфера сбрасывают выбор", async ({ page }) => {
  const field = input(page);
  await field.fill("Картофель фри");
  await field.press("Control+a");
  await field.press("Control+c");
  await potato(page, "210");
  for (const position of [0, 4]) {
    await field.press("Home");
    for (let i = 0; i < position; i++) await field.press("ArrowRight");
    await field.pressSequentially("я");
    await expect(page.getByText(unknown)).toBeVisible();
    await kcal(page, 0);
    await expect(grams(page)).toHaveValue("210");
    await field.press("Backspace");
    await expect(option(page, "Картофель")).toBeVisible();
    await kcal(page, 0);
    await option(page, "Картофель").click();
    await kcal(page, 179);
  }
  await field.press("End");
  await field.press("Backspace");
  await kcal(page, 0);
  await option(page, "Картофель").click();
  await field.press("Control+a");
  await field.press("Control+v");
  await expect(field).toHaveValue("Картофель фри");
  await kcal(page, 0);
  await option(page, "Картофель фри").click();
  await expect(grams(page)).toHaveValue("210");
  await kcal(page, 655);
});

test("Изменение только веса пересчитывает все КБЖУ выбранной карточки", async ({ page }) => {
  await potato(page, "250");
  await kcal(page, 213);
  await expect(page.getByText(unknown)).toHaveCount(0);
  await save(page).click();
  await expect(page.locator(".macros b")).toHaveText(["5 г", "0 г", "48 г"]);
  const data = await book(page);
  expect(data.days[data.start].food[0]).toMatchObject({ g: 250, v: [85, 2, 0, 19] });
});

test("Ручной вес важнее старого количества в строке, полная замена очищает КБЖУ", async ({ page }) => {
  const field = input(page);
  await field.fill("180 г Картоф");
  await option(page, "Картофель").click();
  await grams(page).fill("215");
  await field.press("End");
  await field.pressSequentially(" фри");
  await option(page, "Картофель фри").click();
  await expect(field).toHaveValue("180 г Картофель фри");
  await expect(grams(page)).toHaveValue("215");
  await kcal(page, 671);
  await field.fill("");
  await field.fill("Картофель");
  await kcal(page, 0);
  await expect(grams(page)).toHaveValue("215");
  await option(page, "Картофель").click();
  await kcal(page, 183);
});

test("Повтор одного нового продукта создаёт одну карточку с разными порциями", async ({ page }) => {
  await input(page).fill("120 г Пита, 80 г пита");
  await expect(page.getByText(unknown)).toHaveCount(2);
  const fields = page.locator("form .row input");
  for (const [i, value] of [250, 10, 2, 48].entries())
    await fields.nth(i).fill(String(value));
  await kcal(page, 500);
  await save(page).click();
  const data = await book(page);
  expect(data.products).toEqual([{ name: "Пита", v: [250, 10, 2, 48] }]);
  expect(data.days[data.start].food.map((x) => x.g)).toEqual([120, 80]);
});

test("Ккал по БЖУ, пересчёт порции и повторный выбор сохранённой карточки", async ({ page }, info) => {
  await input(page).fill("Котлет");
  await option(page, "Котлета").click();
  await input(page).pressSequentially(" карден блю");
  await expect(grams(page)).toHaveValue("100");
  const calories = page.getByLabel("ккал", { exact: true });
  const fat = page.getByLabel("Жиры");
  await page.getByLabel("Белки").pressSequentially("17,0");
  await fat.pressSequentially("20.3");
  await expect(calories).toHaveValue("");
  await save(page).click();
  await expect(page.getByRole("combobox")).toBeVisible();
  await page.getByLabel("Углеводы").pressSequentially("16,9");
  await expect(calories).toHaveValue("318,3");
  await kcal(page, 318);
  await fat.fill("21,3");
  await expect(calories).toHaveValue("327,3");
  await fat.fill("");
  await expect(calories).toHaveValue("");
  await fat.fill("20,3");
  await fat.blur();
  await page.locator("form").screenshot({ path: info.outputPath("calories.png") });
  await grams(page).fill("200");
  await expect(calories).toHaveValue("318,3");
  await kcal(page, 637);
  await save(page).click();
  await page.reload();
  await expect(page.locator(".macros b")).toHaveText(["34 г", "41 г", "34 г"]);
  const data = await book(page);
  const name = "Котлета карден блю";
  const v = [318.3, 17, 20.3, 16.9];
  expect(data.products).toEqual([{ name, v }]);
  expect(data.days[data.start].food[0]).toMatchObject({ name, g: 200, v });
  await open(page);
  await input(page).fill("Котлет");
  await option(page, name).click();
  await grams(page).fill("100");
  await kcal(page, 318);
});

test("Калорийность с упаковки имеет приоритет до очистки поля", async ({ page }) => {
  await input(page).fill("Пита");
  const calories = page.getByLabel("ккал", { exact: true });
  await page.getByLabel("Белки").fill("10");
  await page.getByLabel("Жиры").fill("0");
  await page.getByLabel("Углеводы").fill("40");
  await kcal(page, 200);
  await calories.pressSequentially("210,5");
  await page.getByLabel("Белки").fill("12");
  await expect(calories).toHaveValue("210,5");
  await kcal(page, 211);
  await calories.fill("");
  await kcal(page, 208);
  await page.getByLabel("Жиры").fill("2");
  await expect(calories).toHaveValue("226");
  await calories.fill("0");
  await kcal(page, 0);
  await calories.fill("225.5");
  await grams(page).fill("200");
  await kcal(page, 451);
  await save(page).click();
  await page.reload();
  expect((await book(page)).products[0].v).toEqual([225.5, 12, 2, 40]);
});

test("Авторасчёт не затрагивает соседние позиции и сбрасывается при переименовании", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await input(page).fill("50 г Пита, 150 г пита, 100 г яблоко");
  for (const [name, value] of [["Белки", "0"], ["Жиры", "0"], ["Углеводы", "25"]])
    await page.getByLabel(name).first().fill(value);
  await kcal(page, 252);
  const calories = page.getByLabel("ккал", { exact: true });
  await expect(calories.last()).toHaveValue("100");
  await input(page).fill("50 г Пита, 150 г пита, 100 г яблоко, Пита особая");
  await expect(calories.first()).toHaveValue("100");
  await expect(calories.last()).toHaveValue("");
  await page.getByLabel("Белки").last().fill("1");
  await page.getByLabel("Жиры").last().fill("2");
  await page.getByLabel("Углеводы").last().fill("3");
  await expect(calories.last()).toHaveValue("34");
  await kcal(page, 286);
  await input(page).fill("50 г Пита, 150 г пита, 100 г яблоко, Пита особая новая");
  await expect(calories.last()).toHaveValue("");
  await kcal(page, 252);
  expect(await page.locator("form").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("Правка в середине списка не затрагивает соседей и старые записи", async ({ page }) => {
  const data = await book(page);
  const old = { name: "Картофель фри", g: 180, v: [85, 2, 0, 19] };
  data.days[data.start].food = [old];
  delete data.products;
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  await open(page);
  const field = input(page);
  await field.fill("100 г яблоко, картоф");
  await option(page, "Картофель").click();
  await grams(page).nth(1).fill("215");
  await field.press("End");
  await field.pressSequentially(", 100 г банан");
  await grams(page).nth(2).fill("120");
  await field.press("Home");
  for (const char of "100 г яблоко, Картофель") await field.press("ArrowRight");
  await field.pressSequentially(" фри");
  await kcal(page, 159);
  await option(page, "Картофель фри").click();
  await expect(field).toHaveValue("100 г яблоко, Картофель фри, 100 г банан");
  await save(page).click();
  await page.reload();
  const food = (await book(page)).days[data.start].food;
  expect(food[0]).toEqual(old);
  expect(food.map((x) => x.g)).toEqual([180, 100, 215, 120]);
  expect(food.map((x) => x.v[0])).toEqual([85, 52, 312, 89]);
});
