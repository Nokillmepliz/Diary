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

const editCard = (page) => button(page, "Редактировать продукт").click();
const saveCard = (page) => button(page, "Сохранить продукт").click();
const entry = (page, index) => page.locator(".food-entry").nth(index);
const nutrient = (page, name) => page.getByLabel(name, { exact: true });

test("Ккал пересчитываются только при правке БЖУ в обоих редакторах", async ({ page }) => {
  const data = await book(page);
  const card = { id: "pita", name: "Пита", v: [150, 10, 5, 3] };
  data.products = [card];
  for (const [date, g] of [[19, 80], [20, 200]]) {
    data.days[day(date)] = { ...data.days[day(15)], food: [
      { id: String(date), productId: card.id, name: card.name, g, v: card.v },
    ] };
  }
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  await button(page, "Добавить").click();
  await page.getByRole("combobox").fill("Пита 150 г, 3 яйца");
  await button(page, "Настроить продукт Пита").click();
  const kcal = nutrient(page, "ккал");
  const protein = nutrient(page, "Белки");
  const fat = nutrient(page, "Жиры");
  await expect(kcal).toHaveValue("150");
  await protein.fill("20");
  await expect(kcal).toHaveValue("137");
  await kcal.fill("140");
  await expect(kcal).toHaveValue("140");
  await fat.fill("6");
  await expect(kcal).toHaveValue("146");
  await fat.fill("5");
  await kcal.fill("140");
  expect(await book(page)).toEqual(data);
  await saveCard(page);
  const saved = await book(page);
  for (const date of [19, 20]) {
    expect(saved.days[day(date)].food).toEqual([
      { ...data.days[day(date)].food[0], v: [140, 20, 5, 3] },
    ]);
  }
  await expect(page.locator("form b")).toHaveText("≈ 443 ккал");
  await page.reload();
  await entry(page, 0).click();
  await editCard(page);
  await nutrient(page, "Название").fill("Пита с зеленью");
  await expect(kcal).toHaveValue("140");
  await saveCard(page);
  const renamed = await book(page);
  expect(renamed.products[0].v).toEqual([140, 20, 5, 3]);
  await editCard(page);
  await expect(kcal).toHaveValue("140");
  await fat.fill("6");
  await expect(kcal).toHaveValue("146");
  const carbs = nutrient(page, "Углеводы");
  for (const invalid of ["", "3,", "-1", "1e2"]) {
    await carbs.fill(invalid);
    await expect(kcal).toHaveValue("");
    await saveCard(page);
    await expect(carbs).toBeVisible();
    expect(await book(page)).toEqual(renamed);
  }
  await carbs.fill("0");
  await expect(kcal).toHaveValue("134");
  await saveCard(page);
  await page.reload();
  await expect(entry(page, 0)).toContainText("268 ккал");
  expect((await book(page)).products[0].v).toEqual([134, 20, 6, 0]);
});

test("Шестерёнка открывает общий редактор и сохраняет черновик с соседними порциями", async ({ page }) => {
  await add(page, 19, "Салат 80 г, Сыр 50 г");
  await add(page, 20, "Салат 190 г");
  const before = await book(page);
  await button(page, "Добавить").click();
  const input = page.getByRole("combobox");
  const text = "Сыр, 150 г Салат, 3 яйца";
  await input.fill(text);
  await nutrient(page, "Вес порции Сыр").fill("71");
  const gear = button(page, "Настроить продукт Салат");
  await gear.click();
  await expect(page.locator("form [role=status]")).toContainText("Количество записей — 2");
  await nutrient(page, "ккал").fill("151");
  await nutrient(page, "Название").fill(" сЫр ");
  await expect(button(page, "Сохранить продукт")).toBeDisabled();
  await button(page, "Отмена").click();
  await expect(input).toHaveValue(text);
  await expect(nutrient(page, "Вес порции Сыр")).toHaveValue("71");
  await expect(nutrient(page, "Вес порции Салат")).toHaveValue("150");
  await expect(nutrient(page, "Количество Яйцо")).toHaveValue("3");
  expect(await book(page)).toEqual(before);
  await gear.click();
  await nutrient(page, "Название").fill("Салат с фасолью");
  await nutrient(page, "ккал").fill("151");
  await button(page, "В штуках").click();
  await nutrient(page, "Вес одной штуки").fill("120");
  await saveCard(page);
  await expect(input).toHaveValue("Сыр, 150 г Салат с фасолью, 3 яйца");
  await expect(nutrient(page, "Вес порции Салат с фасолью")).toHaveValue("150");
  await expect(nutrient(page, "Вес порции Сыр")).toHaveValue("71");
  await expect(nutrient(page, "Количество Яйцо")).toHaveValue("3");
  await expect(page.locator("form b")).toHaveText("≈ 708 ккал");
  const expected = structuredClone(before.days);
  for (const date of [day(19), day(20)]) {
    expected[date].food[0].name = "Салат с фасолью";
    expected[date].food[0].v[0] = 151;
  }
  expect((await book(page)).days).toEqual(expected);
  await button(page, "Увеличить количество").click();
  await expect(input).toHaveValue("Сыр, 150 г Салат с фасолью, Яйцо 4 шт");
  await button(page, "Добавить в дневник").click();
  await page.reload();
  const saved = await book(page);
  expect(saved.days[day(20)].food.map((x) => x.g)).toEqual([190, 71, 150, 200]);
  expect(saved.days[day(20)].food[2].productId).toBe(before.days[day(19)].food[0].productId);
  await entry(page, 0).click();
  await editCard(page);
  await expect(nutrient(page, "Название")).toHaveValue("Салат с фасолью");
  await expect(nutrient(page, "ккал")).toHaveValue("151");
  await expect(nutrient(page, "Вес одной штуки")).toHaveValue("120");
});

test("Шестерёнка без истории сохраняет количество, ручной вес и выбор", async ({ page }) => {
  await button(page, "Добавить").click();
  const input = page.getByRole("combobox");
  await input.fill("Яйцо 3, Гречка, Яйцо 100 г");
  await nutrient(page, "Вес порции Гречка").fill("150");
  await button(page, "Настроить продукт Гречка").click();
  await expect(page.locator("form [role=status]")).toContainText("Количество записей — 0");
  await button(page, "В штуках").click();
  await nutrient(page, "Вес одной штуки").fill("60");
  await saveCard(page);
  await expect(nutrient(page, "Вес порции Гречка")).toHaveValue("150");
  await button(page, "Настроить продукт Яйцо").first().click();
  await nutrient(page, "Название").fill("Яйцо отборное");
  await nutrient(page, "Вес одной штуки").fill("55");
  await saveCard(page);
  await expect(input).toHaveValue("Яйцо отборное 3, Гречка 150 г, Яйцо отборное 100 г");
  await expect(nutrient(page, "Количество Яйцо отборное")).toHaveValue("3");
  await expect(page.locator(".portion-weight")).toHaveText("3 × 55 г = 165 г");
  await expect(nutrient(page, "Вес порции Яйцо отборное")).toHaveValue("100");
  expect((await book(page)).days[day(20)]).toBeUndefined();
});

test("Правка продукта из копии меняет КБЖУ всех порций и итоги, сохраняя количества", async ({ page }, info) => {
  await add(page, 19, "2 яйца, Яйцо 150 г, Гречка 100 г");
  await add(page, 20, "3 яйца");
  await repeat(page);
  await checks(page).first().check();
  await button(page, "Добавить 1 позицию").click();
  const before = await book(page);
  const id = before.days[day(19)].food[0].productId;
  expect(id).toBeTruthy();
  expect(before.days[day(20)].food[1].productId).toBe(id);
  await entry(page, 1).click();
  await button(page, "Увеличить количество").click();
  await editCard(page);
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("Количество записей — 4");
  const v = [200, 15, 14, 2];
  for (const [i, field] of ["Белки", "Жиры", "Углеводы"].entries())
    await nutrient(page, field).fill(String(v[i + 1]));
  await nutrient(page, "ккал").fill(String(v[0]));
  await nutrient(page, "Вес одной штуки").fill("65");
  await page.getByRole("dialog").screenshot({ path: info.outputPath("edit-product.png") });
  expect(await book(page)).toEqual(before);
  await saveCard(page);
  await expect(nutrient(page, "Количество Яйцо")).toHaveValue("3");
  await expect(page.locator(".portion-weight")).toHaveText("3 × 50 г = 150 г");
  await expect(page.getByRole("dialog")).toContainText("≈ 300 ккал");
  await button(page, "Закрыть без сохранения").click();
  await expect(page.getByText("≈ 500 ккал")).toBeVisible();
  await expect(page.locator(".macros b")).toHaveText(["38 г", "35 г", "5 г"]);
  await page.reload();
  const expected = structuredClone(before);
  expected.products = [{ id, name: "Яйцо", v, unit: "pieces", pieceWeight: 65 }];
  for (const d of Object.values(expected.days))
    for (const item of d.food) if (item.productId === id) item.v = v;
  expect(await book(page)).toEqual(expected);
  await destination(page).fill(day(19));
  await expect(page.getByText("≈ 610 ккал")).toBeVisible();
  await entry(page, 0).click();
  await editCard(page);
  await button(page, "В граммах").click();
  await saveCard(page);
  await page.keyboard.press("Escape");
  expect((await book(page)).days).toEqual(expected.days);
  await button(page, "Добавить").click();
  await page.getByRole("combobox").fill("Яйцо 100 г");
  await expect(page.locator("form b")).toHaveText("≈ 200 ккал");
});

test("Правка продукта из старой записи отличает виды салата и сохраняет черновик веса", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const before = await book(page);
  const name = "Салат с сыром";
  const v = [100, 4, 8, 3];
  before.products = [{ name, v }, { name: "Салат с сыром и курицей", v }];
  before.days[day(20)] = { ...before.days[day(15)], food: [
    { name, g: 100, v, original: "Салат с сыром, Салат", id: "row" },
    { name: "200 г САЛАТ   с сыром", g: 200, v },
    { name: "Салат с сыром и курицей", g: 150, v },
    { name: "Салат", g: 180, v },
    { name: "Салат с сыром 2", g: 100, v },
    { name, g: 100, v, productId: "another" },
    { name: "Салат с сыром, Салат", g: 100, v },
    { name: "Творог 5%", g: 900, v },
  ] };
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), before);
  await page.reload();
  await entry(page, 0).click();
  const weight = nutrient(page, "Вес порции " + name);
  await weight.fill("125");
  await editCard(page);
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("Количество записей — 2");
  await nutrient(page, "ккал").fill("220");
  await button(page, "Отмена").click();
  await expect(weight).toHaveValue("125");
  expect(await book(page)).toEqual(before);
  await editCard(page);
  await expect(nutrient(page, "ккал")).toHaveValue("100");
  await nutrient(page, "ккал").fill("160");
  await saveCard(page);
  await expect(weight).toHaveValue("125");
  await expect(page.getByRole("dialog")).toContainText("≈ 200 ккал");
  const after = await book(page);
  const corrected = [160, 4, 8, 3];
  const expected = structuredClone(before.days);
  expected[day(20)].food[0].v = expected[day(20)].food[1].v = corrected;
  expect(after.days).toEqual(expected);
  expect(after.products[1]).toEqual(before.products[1]);
  await button(page, "Сохранить изменения").click();
  await page.reload();
  await expect(entry(page, 0)).toContainText("200 ккал");
  await expect(entry(page, 1)).toContainText("320 ккал");
  await expect(entry(page, 7)).toContainText("900 г");
});

test("Переименование встроенного салата, копии и старой порции, затем правка белка", async ({ page }) => {
  await add(page, 19, "Салат 150 г, Рис 100 г");
  await destination(page).fill(day(20));
  await repeat(page);
  await checks(page).first().check();
  await button(page, "Добавить 1 позицию").click();
  const before = await book(page);
  const old = { name: "100 г САЛАТ", g: 100, v: [75, 4, 5, 6] };
  const similar = { name: "Салат с сыром", g: 100, v: [135, 9, 8, 6] };
  before.products = [{ name: similar.name, v: similar.v }];
  before.days[day(20)].food.push(old, similar);
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), before);
  await page.reload();
  await entry(page, 0).click();
  await nutrient(page, "Вес порции Салат").fill("175");
  await editCard(page);
  const field = nutrient(page, "Название");
  await nutrient(page, "Белки").fill("14");
  for (const invalid of ["  ", "  рИс ", " САЛАТ   с   сыром "]) {
    await field.fill(invalid);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(button(page, "Сохранить продукт")).toBeDisabled();
    await field.press("Enter");
    expect(await book(page)).toEqual(before);
  }
  await field.fill("сАЛАТ");
  await expect(button(page, "Сохранить продукт")).toBeEnabled();
  await button(page, "Отмена").click();
  expect(await book(page)).toEqual(before);
  await editCard(page);
  const name = "Салат домашний";
  await field.fill("  " + name + "  ");
  await saveCard(page);
  await expect(nutrient(page, "Вес порции " + name)).toHaveValue("175");
  await button(page, "Закрыть без сохранения").click();
  const renamed = await book(page);
  const expected = structuredClone(before.days);
  for (const row of [expected[day(19)].food[0], ...expected[day(20)].food.slice(0, 2)])
    row.name = name;
  expect(renamed.days).toEqual(expected);
  expect(renamed.products[1].id).toBe(before.days[day(19)].food[0].productId);
  await page.reload();
  await button(page, "Добавить").click();
  await page.getByRole("combobox").fill("Сала");
  await expect(page.getByRole("option", { name, exact: true })).toHaveCount(1);
  await expect(page.getByRole("option", { name: "Салат", exact: true })).toHaveCount(0);
  await page.reload();
  await entry(page, 1).click();
  await editCard(page);
  await field.fill(name.toUpperCase());
  await nutrient(page, "Белки").fill("10");
  await saveCard(page);
  await button(page, "Сохранить изменения").click();
  await page.reload();
  await expect(page.locator(".macros b").first()).toHaveText("34 г");
  const after = await book(page);
  expect(after.products[1].id).toBe(renamed.products[1].id);
  for (const row of [expected[day(19)].food[0], ...expected[day(20)].food.slice(0, 2)]) {
    row.name = name.toUpperCase();
    row.v = [104, 10, 4, 7];
  }
  expect(after.days).toEqual(expected);
  await destination(page).fill(day(19));
  await expect(page.locator(".macros b").first()).toHaveText("18 г");
});

test("Правка продукта различает карточки с одинаковым названием и пропускает неоднозначную историю", async ({ page }) => {
  const data = await book(page);
  const name = "Салат летний";
  const v = [130, 5, 6, 14];
  data.products = [{ id: "A", name, v }, { id: "B", name, v }];
  const row = { name, g: 100, v };
  data.days[day(20)] = { ...data.days[day(15)], food: [
    { ...row, productId: "A" }, { ...row, productId: "B" }, row,
    { ...row, productId: "A", name: "Старое название" },
  ] };
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  await entry(page, 2).click();
  await editCard(page);
  await expect(page.getByRole("alert")).toContainText("Не удалось однозначно определить карточку");
  await expect(button(page, "Сохранить продукт")).toBeDisabled();
  await button(page, "Отмена").click();
  await button(page, "Закрыть без сохранения").click();
  await entry(page, 0).click();
  await editCard(page);
  await nutrient(page, "ккал").fill("145");
  await expect(button(page, "Сохранить продукт")).toBeDisabled();
  await nutrient(page, "Название").fill("Салат летний с томатами");
  await saveCard(page);
  const updated = await book(page);
  expect(updated.products.map((p) => p.v[0])).toEqual([145, 130]);
  expect(updated.days[day(20)].food.map((p) => p.v[0])).toEqual([145, 130, 130, 145]);
  expect(updated.days[day(20)].food[2]).toEqual(row);
});

test("Правка продукта восстанавливает отсутствующую карточку по полному названию", async ({ page }) => {
  const data = await book(page);
  const name = "Салат по рецепту бабушки";
  const row = { name, g: 120, v: [130, 5, 6, 14] };
  data.days[day(20)] = { ...data.days[day(15)], food: [row, { ...row, name: name + " с луком" }] };
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  await entry(page, 0).click();
  await editCard(page);
  await nutrient(page, "ккал").fill("");
  await nutrient(page, "Белки").fill("6");
  await saveCard(page);
  const updated = await book(page);
  expect(updated.products).toMatchObject([{ name, v: [134, 6, 6, 14] }]);
  expect(updated.days[day(20)].food.map((p) => p.v[0])).toEqual([134, 130]);
});

test("Правка продукта не оставляет частичных изменений при ошибке хранилища", async ({ page }) => {
  await add(page, 19, "Творог 5%");
  await add(page, 20, "Творог 5% 100 г");
  const before = await book(page);
  await entry(page, 0).click();
  await editCard(page);
  await nutrient(page, "ккал").fill("140");
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = write;
      throw new DOMException("Недостаточно места", "QuotaExceededError");
    };
  });
  await saveCard(page);
  await expect(page.getByRole("alert")).toContainText("Не удалось сохранить");
  expect(await book(page)).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toContainText("≈ 121 ккал");
  await editCard(page);
  await expect(nutrient(page, "ккал")).toHaveValue("121");
});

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
