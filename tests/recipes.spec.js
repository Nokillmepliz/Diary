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

test("Рецепт складывает КБЖУ по сумме ингредиентов, а порция сохраняется одной строкой", async ({ page }) => {
  await saveRecipe(page);
  await expect(amount(page)).toHaveValue("");
  await expect(page.locator("form .submit")).toBeDisabled();
  await amount(page).fill("180");
  await expect(page.locator("form b")).toHaveText("≈ 342 ккал");
  await page.locator("form .submit").click();
  await page.reload();
  const data = await book(page);
  const [recipe] = data.products;
  expect(recipe.recipe).toMatchObject({
    cookedWeight: 250, weightMode: "auto",
    ingredients: [{ name: "Макароны", g: 200 }, { name: "Сыр", g: 50 }],
  });
  expect(data.days[data.start].food).toMatchObject([{ name: "Макароны с сыром", g: 180, productId: recipe.id }]);
  await addFood(page);
  await food(page).fill("150 г макароны с сыром, чай");
  await expect(amount(page)).toHaveValue("150");
  await expect(page.locator(".food-portion")).toHaveCount(2);
});

test("Разовый список через запятую сохраняется двумя продуктами", async ({ page }) => {
  await food(page).fill("Макароны, сыр");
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
  await page.getByLabel("Вес ингредиента 2, г").fill("0");
  await expect(save).toBeDisabled();
  await page.getByLabel("Вес ингредиента 2, г").fill("50");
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
  await page.getByLabel("Вес ингредиента 2, г").fill("75");
  await page.getByRole("button", { name: "Сохранить блюдо" }).click();
  const data = await book(page);
  const item = data.days[data.start].food[0];
  expect(item.g).toBe(180);
  const saved = data.products[0];
  expect(saved.recipe.cookedWeight).toBe(275);
  const kcal = saved.recipe.ingredients.reduce((sum, p) => sum + p.v[0] * p.g, 0) / 275;
  expect(item.v[0]).toBeCloseTo(kcal, 8);
});

test("Яйца в штуках дают тот же КБЖУ, что их вес, и выбор переживает перезагрузку", async ({ page }) => {
  await openRecipe(page);
  await page.getByLabel("Название блюда").fill("Домашний омлет");
  await page.getByLabel("Ингредиент 1", { exact: true }).fill("Яйцо");
  const unit = page.getByLabel("Единица ингредиента 1");
  await expect(unit).toHaveValue("grams");
  await unit.selectOption("pieces");
  const pieces = page.getByLabel("Количество ингредиента 1, шт.");
  await pieces.fill("1.5");
  await expect(page.getByRole("button", { name: "Сохранить блюдо" })).toBeDisabled();
  await pieces.fill("2");
  await expect(page.locator(".recipe-nutrition")).toContainText("155 ккал");
  await unit.selectOption("grams");
  await expect(page.getByLabel("Вес ингредиента 1, г")).toHaveValue("100");
  await unit.selectOption("pieces");
  await expect(pieces).toHaveValue("2");
  await page.getByRole("button", { name: "Сохранить блюдо" }).click();
  expect((await book(page)).products[0].recipe.ingredients[0]).toMatchObject({
    name: "Яйцо", pieces: 2, pieceWeight: 50, g: 100,
  });
  await page.reload();
  await addFood(page);
  await food(page).fill("Домашний омлет");
  await page.getByRole("button", { name: "Настроить продукт Домашний омлет" }).click();
  await expect(unit).toHaveValue("pieces");
  await expect(pieces).toHaveValue("2");
  await page.getByLabel("Ингредиент 1", { exact: true }).fill("Рис");
  await expect(unit).toHaveCount(0);
  await expect(page.getByLabel("Вес ингредиента 1, г")).toHaveValue("");
});

test("Вес блюда складывается сразу и не редактируется вручную", async ({ page }) => {
  await openRecipe(page);
  await page.getByLabel("Название блюда").fill("Салат на вечер");
  await page.getByLabel("Ингредиент 1", { exact: true }).fill("Огурец");
  await page.getByLabel("Вес ингредиента 1, г").fill("200");
  const totalWeight = page.locator("output[aria-label='Вес готового блюда']");
  await expect(totalWeight).toHaveText("200 г");
  await expect(page.getByRole("button", { name: "Сохранить блюдо" })).toBeEnabled();
  await page.getByRole("button", { name: "Ингредиент", exact: true }).click();
  await expect(totalWeight).toHaveText("200 г");
  await page.getByLabel("Ингредиент 2", { exact: true }).fill("Помидор");
  await page.getByLabel("Вес ингредиента 2, г").fill("100");
  await expect(totalWeight).toHaveText("300 г");
  await expect(page.getByRole("button", { name: "Указать вес после готовки" })).toHaveCount(0);
  await expect(page.getByLabel("Вес готового блюда, г", { exact: true })).toHaveCount(0);
  await page.getByLabel("Вес ингредиента 2, г").fill("150");
  await expect(totalWeight).toHaveText("350 г");
  await page.getByRole("button", { name: "Сохранить блюдо" }).click();
  expect((await book(page)).products[0].recipe).toMatchObject({ cookedWeight: 350, weightMode: "auto" });
});

test("Старый ручной вес и КБЖУ сохраняются при переименовании", async ({ page }) => {
  await saveRecipe(page);
  await amount(page).fill("180");
  await page.locator("form .submit").click();
  const before = await book(page);
  before.products[0].recipe.cookedWeight = 300;
  before.products[0].recipe.weightMode = "manual";
  const v = before.products[0].v = before.products[0].v.map(n => n * 250 / 300);
  before.days[before.start].food[0].v = v;
  await page.evaluate(data => localStorage.setItem("quiet-day-v1", JSON.stringify(data)), before);
  await page.reload();
  await expect(page.locator(".food-entry .end")).toHaveText("285 ккал");
  await addFood(page);
  await food(page).fill("Макароны с сыром");
  await page.getByRole("button", { name: "Настроить продукт Макароны с сыром" }).click();
  const weight = page.getByLabel("Вес готового блюда", { exact: true });
  await expect(weight).toHaveText("300 г");
  await page.getByLabel("Название блюда").fill("Мои макароны с сыром");
  await page.getByRole("button", { name: "Сохранить блюдо" }).click();
  const renamed = await book(page);
  const portion = renamed.days[renamed.start].food[0];
  expect(portion).toMatchObject({ name: "Мои макароны с сыром", g: 180 });
  portion.v.forEach((n, i) => expect(n).toBeCloseTo(v[i], 8));
  expect(renamed.products[0].recipe).toMatchObject({ cookedWeight: 300, weightMode: "manual" });
  await page.getByRole("button", { name: "Настроить продукт Мои макароны с сыром" }).click();
  await page.getByLabel("Вес ингредиента 2, г").fill("75");
  await expect(weight).toHaveText("275 г");
  await page.getByRole("button", { name: "Сохранить блюдо" }).click();
  const edited = await book(page);
  expect(edited.products[0].recipe).toMatchObject({ cookedWeight: 275, weightMode: "auto" });
  expect(edited.days[edited.start].food[0].g).toBe(180);
});

test("Неточный перевод не теряет граммы, штуки можно выбрать явным действием", async ({ page }) => {
  await openRecipe(page);
  await page.getByLabel("Название блюда").fill("Яичница");
  await page.getByLabel("Ингредиент 1", { exact: true }).fill("Яйцо");
  const grams = page.getByLabel("Вес ингредиента 1, г");
  const unit = page.getByLabel("Единица ингредиента 1");
  const count = page.getByLabel("Количество ингредиента 1, шт.");
  const totalWeight = page.locator("output[aria-label='Вес готового блюда']");
  await grams.fill("2");
  await expect(totalWeight).toHaveText("2 г");
  await unit.selectOption("pieces");
  await expect(unit).toHaveValue("grams");
  await expect(grams).toHaveValue("2");
  await expect(totalWeight).toHaveText("2 г");
  await page.getByRole("button", { name: "Записать как 2 шт. (100 г)" }).click();
  await expect(count).toHaveValue("2");
  await expect(totalWeight).toHaveText("100 г");
  await unit.selectOption("grams");
  await expect(grams).toHaveValue("100");
  await unit.selectOption("pieces");
  await expect(count).toHaveValue("2");
  await expect(page.getByText("Этот вес не переводится в целое число штук.")).toHaveCount(0);
});

test("Подсказки ингредиента используют общий список и не предлагают готовые блюда", async ({ page }) => {
  await saveRecipe(page);
  await page.locator("form h2 button").click();
  await addFood(page);
  await food(page).fill("Макар");
  await expect(page.getByRole("listbox")).toHaveClass("product-suggestions");
  await expect(page.getByRole("option", { name: "Макароны с сыром" })).toBeVisible();
  await food(page).fill("");
  await openRecipe(page);
  const ingredient = page.getByRole("combobox", { name: "Ингредиент 1" });
  await ingredient.fill("Макар");
  await expect(page.getByRole("listbox")).toHaveClass("product-suggestions");
  await expect(page.getByRole("option", { name: "Макароны", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Макароны с сыром" })).toHaveCount(0);
  await ingredient.press("Enter");
  await expect(ingredient).toHaveValue("Макароны");
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("Новый продукт создаётся из рецепта без потери названия, состава и веса", async ({ page }) => {
  await openRecipe(page);
  await page.getByLabel("Название блюда").fill("Мой салат");
  await page.getByLabel("Ингредиент 1", { exact: true }).fill("Огурец");
  await page.getByLabel("Вес ингредиента 1, г").fill("100");
  await page.getByRole("button", { name: "Ингредиент", exact: true }).click();
  const ingredient = page.getByLabel("Ингредиент 2", { exact: true });
  await ingredient.fill("Груд");
  await expect(page.getByRole("option", { name: "Грудка", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Создать продукт" }).click();
  await expect(page.getByLabel("Название", { exact: true })).toHaveValue("Груд");
  await page.getByRole("button", { name: "Закрыть карточку" }).click();
  await ingredient.fill("Грудка варёная");
  await page.getByLabel("Вес ингредиента 2, г").fill("150");
  await page.getByRole("button", { name: "Создать продукт" }).click();
  await expect(page.getByLabel("Название", { exact: true })).toHaveValue("Грудка варёная");
  await page.getByRole("button", { name: "Закрыть карточку" }).click();
  await expect(page.getByLabel("Ингредиент 2", { exact: true })).toHaveValue("Грудка варёная");
  await expect(page.getByLabel("Вес готового блюда", { exact: true })).toHaveText("100 г");
  await page.getByRole("button", { name: "Создать продукт" }).click();
  await page.getByLabel("Белки", { exact: true }).fill("30");
  await page.getByLabel("Жиры", { exact: true }).fill("3");
  await page.getByLabel("Углеводы", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Сохранить продукт" }).click();
  await expect(page.getByLabel("Название блюда")).toHaveValue("Мой салат");
  await expect(page.getByLabel("Ингредиент 1", { exact: true })).toHaveValue("Огурец");
  await expect(page.getByLabel("Ингредиент 2", { exact: true })).toHaveValue("Грудка варёная");
  await expect(page.getByLabel("Вес ингредиента 2, г")).toHaveValue("150");
  await expect(page.getByLabel("Вес готового блюда", { exact: true })).toHaveText("250 г");
  await page.getByRole("button", { name: "Сохранить блюдо" }).click();
  const data = await book(page);
  expect(data.products).toMatchObject([
    { name: "Грудка варёная", v: [147, 30, 3, 0] },
    { name: "Мой салат", recipe: { cookedWeight: 250,
      ingredients: [{ name: "Огурец", g: 100 }, { name: "Грудка варёная", g: 150 }] } },
  ]);
  await page.reload();
  await addFood(page);
  await food(page).fill("Грудка вар");
  await expect(page.getByRole("option", { name: "Грудка варёная" })).toBeVisible();
});

test("Метка «Блюдо» видна у рецепта в поиске и питании, но не у продукта", async ({ page }) => {
  await saveRecipe(page);
  await page.locator("form h2 button").click();
  await addFood(page);
  await food(page).fill("Макар");
  const ingredient = page.getByRole("option", { name: "Макароны", exact: true });
  const dish = page.getByRole("option", { name: "Макароны с сыром", exact: true });
  await expect(ingredient.locator(".suggestion-kind")).toHaveCount(0);
  await expect(dish.locator(".suggestion-kind")).toHaveText("Блюдо");
  await expect(dish).toHaveAccessibleDescription("Блюдо");
  await dish.click();
  await amount(page).fill("180");
  await page.locator("form .submit").click();
  await expect(page.locator(".food-entry")).toHaveCount(1);
  const dishRow = page.locator(".food-entry").filter({ hasText: "Макароны с сыром" });
  await expect(dishRow.locator(".dish-badge")).toHaveText("Блюдо");
  await addFood(page);
  await food(page).fill("Макароны");
  await page.getByRole("option", { name: "Макароны", exact: true }).click();
  await page.locator("form .submit").click();
  await page.reload();
  await expect(page.locator(".food-entry")).toHaveCount(2);
  await expect(page.locator(".food-entry .dish-badge")).toHaveCount(1);
  await expect(dishRow.locator(".dish-badge")).toBeVisible();
  await page.getByRole("button", { name: /Углеводы/ }).click();
  await expect(dishRow.locator(".dish-badge")).toBeVisible();
});
