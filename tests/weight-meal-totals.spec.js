const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const today = "2026-12-20";
const bookKey = "quiet-day-v1";
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const meal = (page, name) => page.getByRole("group", { name, exact: true });
const date = (page, value) => page.locator(".hero-date input").fill(value);
const portion = (id, name, g, v, group) => ({ id, name, g, v, ...(group ? { meal: group } : {}) });
const day = (weight, food = []) => ({ weight, food, note: "", steps: "", reps: {}, names: [] });
const opening = { start: "2026-12-18", initial: "130", target: "105", kcal: "2000", goal: "7000",
  names: [], plannedReps: {}, days: {
    [today]: day("", [
      portion("first", "Первый продукт", 100, [200, 10, 8, 22], "breakfast"),
      portion("second", "Второй продукт", 50, [80, 2, 2, 15], "breakfast"),
      portion("third", "Третий продукт", 150, [100, 4, 3, 10], "lunch"),
      portion("fourth", "Четвёртый продукт", 100, [155, 13, 11, 1], "dinner"),
      portion("water", "Вода", 250, [0, 0, 0, 0]),
    ]),
    "2026-12-18": day("130"),
    "2026-12-19": day(""),
  } };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(today + "T10:00:00+03:00"));
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
  }, { key: bookKey, data: opening });
  await page.goto(diary);
  await expect(page.locator("footer")).toHaveText("Тихий день · v" + require("../package.json").version);
});

test("Сравнение веса с ближайшим более ранним замером, пустые дни, правка истории и знак дельты", async ({ page }) => {
  const prior = page.locator(".previous-weight");
  const delta = page.locator(".weight-delta");
  const weight = page.locator(".weight-entry input");
  await expect(prior).toHaveText("Предыдущий вес (18.12.2026): 130 кг");
  await expect(delta).toHaveText("—");
  await expect(delta).toHaveAttribute("data-direction", "missing");
  await weight.fill("129,5");
  await expect(delta).toHaveText("−0,5 кг");
  await expect(delta).toHaveAttribute("data-direction", "down");
  await expect(delta).toHaveCSS("color", "rgb(37, 99, 66)");

  await date(page, "2026-12-19");
  await expect(prior).toHaveText("Вчера: 130 кг");
  await expect(delta).toHaveText("—");
  await weight.fill("128,7");
  await expect(delta).toHaveText("−1,3 кг");
  await date(page, today);
  await expect(prior).toHaveText("Вчера: 128,7 кг");
  await expect(delta).toHaveText("+0,8 кг");
  await expect(delta).toHaveAttribute("data-direction", "up");
  await expect(delta).toHaveCSS("color", "rgb(145, 75, 17)");

  await weight.fill("128.7");
  await expect(delta).toHaveText("0 кг");
  await expect(delta).toHaveAttribute("data-direction", "same");
  await expect(delta).toHaveCSS("color", "rgb(101, 119, 110)");
  await weight.fill("");
  await expect(delta).toHaveText("—");
  await expect(delta).toHaveAttribute("data-direction", "missing");

  await date(page, "2026-12-19");
  await weight.fill("0");
  await expect(delta).toHaveText("—");
  await date(page, today);
  await expect(prior).toHaveText("Предыдущий вес (18.12.2026): 130 кг");
  await weight.fill("129,5");
  await page.reload();
  await expect(delta).toHaveText("−0,5 кг");
  await expect(prior).toHaveText("Предыдущий вес (18.12.2026): 130 кг");
  await date(page, "2026-12-18");
  await expect(prior).toHaveText("Предыдущий вес: —");
  await expect(delta).toHaveText("—");
});

async function expectTotals(scope, kcal, protein, fat, carb) {
  await expect(scope.locator(".meal-kcal")).toHaveText(kcal + " ккал");
  await expect(scope.locator(".meal-protein")).toHaveText("Б " + protein);
  await expect(scope.locator(".meal-fat")).toHaveText("Ж " + fat);
  await expect(scope.locator(".meal-carb")).toHaveText("У " + carb);
  await expect(scope.getByRole("group", { name: `Калорийность ${kcal} ккал, белки ${protein} г, жиры ${fat} г, углеводы ${carb} г` })).toBeVisible();
}

test("КБЖУ всех групп сразу обновляется при изменении, переносе, повторе, удалении и добавлении", async ({ page }) => {
  const breakfast = meal(page, "Завтрак"), lunch = meal(page, "Обед"), dinner = meal(page, "Ужин"), other = meal(page, "Без группы");
  const row = (scope, name) => scope.locator(".meal-row").filter({ hasText: name });
  await expectTotals(breakfast, 240, 11, 9, 30);
  await expectTotals(lunch, 150, 6, 5, 15);
  await expectTotals(dinner, 155, 13, 11, 1);
  await expectTotals(other, 0, 0, 0, 0);

  await row(breakfast, "Первый продукт").locator(".food-entry").click();
  await page.getByLabel("Вес порции Первый продукт").fill("200");
  await button(page, "Сохранить изменения").click();
  await expectTotals(breakfast, 440, 21, 17, 52);

  await row(breakfast, "Второй продукт").locator(".meal-grip").click();
  await button(page.getByRole("dialog", { name: "Переместить в…" }), "Обед").click();
  await expectTotals(breakfast, 400, 20, 16, 44);
  await expectTotals(lunch, 190, 7, 6, 23);

  await row(lunch, "Второй продукт").locator(".meal-grip").click();
  await button(page.getByRole("dialog", { name: "Переместить в…" }), "Повторить в…").click();
  await button(page.getByRole("dialog", { name: "Повторить в…" }), "Ужин").click();
  await expectTotals(dinner, 195, 14, 12, 9);
  await expectTotals(lunch, 190, 7, 6, 23);

  await button(row(lunch, "Второй продукт"), "Убрать").click();
  await expectTotals(lunch, 150, 6, 5, 15);
  await button(page, "Отменить").click();
  await expectTotals(lunch, 190, 7, 6, 23);

  await button(page, "Добавить").click();
  await page.getByRole("combobox").fill("Яблоко 100 г");
  await button(page.getByRole("group", { name: "Приём пищи" }), "Завтрак").click();
  await page.locator("form .submit").click();
  await expectTotals(breakfast, 452, 20, 16, 58);

  await date(page, "2026-12-18");
  await expect(page.locator(".meal-totals")).toHaveCount(0);
  await date(page, today);
  await expectTotals(breakfast, 452, 20, 16, 58);
  await page.reload();
  await expectTotals(breakfast, 452, 20, 16, 58);
  await expectTotals(lunch, 190, 7, 6, 23);
  await expectTotals(dinner, 195, 14, 12, 9);
});

test("Обе темы и узкие экраны: точки БЖУ, цвета и отсутствие переполнения", async ({ page }, info) => {
  await page.locator(".weight-entry input").fill("130,5");
  const breakfast = meal(page, "Завтрак");
  for (const [theme, colors] of [
    ["light", ["rgb(37, 99, 66)", "rgb(145, 75, 17)", "rgb(94, 80, 137)"]],
    ["dark", ["rgb(167, 214, 180)", "rgb(237, 180, 132)", "rgb(198, 183, 237)"]],
  ]) {
    await page.evaluate(theme => localStorage.setItem("quiet-day-theme", theme), theme);
    await page.reload();
    await expect(page.locator(".weight-delta")).toHaveCSS("color", colors[1]);
    for (const [index, klass] of ["protein", "fat", "carb"].entries()) {
      const field = breakfast.locator(".meal-" + klass);
      await expect(field).toHaveCSS("color", colors[index]);
      expect(await field.evaluate(e => getComputedStyle(e, "::before").backgroundColor)).toBe(colors[index]);
    }
    await page.locator(".weight-entry input").fill("129,5");
    await expect(page.locator(".weight-delta")).toHaveCSS("color", colors[0]);
    await page.locator(".weight-entry input").fill("130,5");
    for (const width of [320, 390, 850, 1024, 1440, 3072]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(breakfast.locator(".meal-totals")).toBeVisible();
      const clipped = await page.evaluate(() => [...document.querySelectorAll(".hero, .hero-weight, .meal-heading, .meal-totals, .nutrition")]
        .some(e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1));
      expect(clipped, theme + " " + width).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 390 || width === 1440) {
        await page.locator(".hero").screenshot({ path: info.outputPath(`weight-${theme}-${width}.png`) });
        await page.locator(".nutrition").screenshot({ path: info.outputPath(`meals-${theme}-${width}.png`) });
      }
    }
  }
});
