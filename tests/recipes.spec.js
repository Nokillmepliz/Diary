const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const book = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));
const food = (page) => page.getByRole("combobox", { name: "Продукты" });
const addFood = (page) => page.getByRole("button", { name: "Добавить", exact: true }).click();
const amount = (page) => page.getByLabel("Вес порции Макароны с сыром");
async function openRecipe(page) {
  await page.getByRole("button", { name: "Новое блюдо" }).click();
}
async function fillRecipe(page, name = "Макароны с сыром") {
  await page.getByLabel("Название блюда").fill(name);
  await page.getByLabel("Ингредиент 1", { exact: true }).fill("Макароны");
  await page.getByLabel("Вес ингредиента 1, г").fill("200");
  await page.getByRole("button", { name: "Ингредиент", exact: true }).click();
  await page.getByLabel("Ингредиент 2", { exact: true }).fill("Сыр");
  await page.getByLabel("Вес ингредиента 2, г").fill("50");
  await page.getByLabel("Вес готового блюда, г").fill("300");
}
async function saveRecipe(page) {
  await openRecipe(page);
  await fillRecipe(page);
  await page.getByRole("button", { name: "Сохранить блюдо" }).click();
}
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-21T10:00:00+03:00"));
  await page.goto(diary);
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await page.getByRole("button", { name: "Открыть дневник" }).click();
  await expect(page.locator("footer")).toContainText("v" + require("../package.json").version);
  await addFood(page);
});

test("Рецепт складывает КБЖУ по готовому весу, а порция сохраняется одной строкой", async ({ page }) => {
  await saveRecipe(page);
  await expect(amount(page)).toHaveValue("");
  await expect(page.locator("form .submit")).toBeDisabled();
  await amount(page).fill("180");
  await expect(page.locator("form b")).toHaveText("≈ 285 ккал");
  await page.locator("form .submit").click();
  await page.reload();
  const data = await book(page);
  const [recipe] = data.products;
  expect(recipe.recipe).toMatchObject({
    cookedWeight: 300,
    ingredients: [{ name: "Макароны", g: 200 }, { name: "Сыр", g: 50 }],
  });
  expect(data.days[data.start].food).toMatchObject([{ name: "Макароны с сыром", g: 180, productId: recipe.id }]);
  await addFood(page);
  await food(page).fill("150 г макароны с сыром и чай");
  await expect(amount(page)).toHaveValue("150");
  await expect(page.locator(".food-portion")).toHaveCount(2);
});

test("Без точного названия сохраняется разовый разбор на два продукта", async ({ page }) => {
  await food(page).fill("Макароны с сыром");
  await expect(page.locator(".food-portion")).toHaveCount(2);
  await page.getByRole("option", { name: "Сыр", exact: true }).click();
  await page.locator("form .submit").click();
  const data = await book(page);
  expect(data.days[data.start].food.map(({ name, meal }) => [name, meal])).toEqual([
    ["Макароны", undefined], ["Сыр", undefined],
  ]);
});

test("Нельзя сохранить дубликат, неизвестный ингредиент или нулевой вес", async ({ page }) => {
  await openRecipe(page);
  await fillRecipe(page, "сыр");
  const save = page.getByRole("button", { name: "Сохранить блюдо" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Название блюда").fill("Домашнее блюдо");
  await page.getByLabel("Ингредиент 2", { exact: true }).fill("Несуществующий сыр");
  await expect(save).toBeDisabled();
  await page.getByLabel("Ингредиент 2", { exact: true }).fill("Сыр");
  await page.getByLabel("Вес готового блюда, г").fill("0");
  await expect(save).toBeDisabled();
  await page.getByLabel("Вес готового блюда, г").fill("300");
  await expect(save).toBeEnabled();
});

test("Карточка блюда сохраняет состав и исправляет КБЖУ старой порции без изменения её веса", async ({ page }) => {
  await saveRecipe(page);
  await amount(page).fill("180");
  await page.locator("form .submit").click();
  await addFood(page);
  await food(page).fill("Макароны с сыром");
  await page.getByRole("button", { name: "Настроить продукт Макароны с сыром" }).click();
  await expect(page.getByLabel("Ингредиент 2", { exact: true })).toHaveValue("Сыр");
  await page.getByLabel("Вес готового блюда, г").fill("250");
  await page.getByRole("button", { name: "Сохранить блюдо" }).click();
  const data = await book(page);
  const item = data.days[data.start].food[0];
  expect(item.g).toBe(180);
  expect(item.v[0]).toBe(190);
  expect(data.products[0].recipe.cookedWeight).toBe(250);
});
