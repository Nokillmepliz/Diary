const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const button = (page, name) => page.getByRole("button", { name, exact: true });
const meal = (page, title) => page.getByRole("group", { name: title, exact: true });
const names = (scope) => scope.locator(".food-entry > span:first-child");
const grip = (scope, i = 0) => scope.locator(".meal-grip").nth(i);
const meals = (page) => page.locator(".meal h3");
const menu = (page) => page.getByRole("dialog", { name: "Переместить в…" });
const book = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));
const date = (page, day) => page.locator(".hero-date input").fill("2026-12-" + day);
const totals = (page) => page.locator(".nutrition > .row b, .nutrition .macros b").allTextContents();
const today = "2026-12-20";
const yesterday = "2026-12-19";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(today + "T10:00:00+03:00"));
  await page.goto(pathToFileURL(resolve(__dirname, "../Diary.html")).href);
  await page.getByLabel("Дата начала ведения дневника").fill(yesterday);
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await button(page, "Открыть дневник").click();
});

async function add(page, text) {
  await button(page, "Добавить").click();
  await page.getByRole("combobox").fill(text);
  await page.locator("form .submit").click();
  await expect(page.getByRole("combobox")).toHaveCount(0);
}

async function begin(page, handle) {
  await handle.hover();
  await page.mouse.down();
  const { x, y, width, height } = await handle.boundingBox();
  await page.mouse.move(x + width / 2 + 9, y + height / 2);
  await expect(meals(page)).toHaveText(["Завтрак", "Обед", "Ужин", "Без группы"]);
}

async function choose(page, handle, title) {
  await handle.click();
  await button(menu(page), title).click();
  await expect(menu(page)).toHaveCount(0);
}

test("Творог в пустой завтрак, порядок овсянки, меню, клавиатура и подсветка", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1250 });
  await expect(meals(page)).toHaveCount(0);
  await add(page, "Овсянка, Творог 5%, 3 яйца, Гречка 150");
  await expect(meals(page)).toHaveText(["Без группы"]);
  const before = await book(page);
  const summary = await totals(page);
  const original = before.days[today].food;
  const breakfast = meal(page, "Завтрак");
  const rest = meal(page, "Без группы");
  const card = page.locator(".nutrition");
  await card.screenshot({ path: info.outputPath("ungrouped.png") });
  await begin(page, grip(rest, 1));
  await breakfast.hover();
  await expect(breakfast).toHaveAttribute("data-insert-end", "true");
  await expect(page.locator(".meal-ghost")).toContainText("Творог 5%");
  expect(await book(page)).toEqual(before);
  await card.screenshot({ path: info.outputPath("drop-breakfast.png") });
  await page.mouse.up();
  await expect(names(breakfast)).toHaveText(["Творог 5%"]);
  await expect(meals(page)).toHaveText(["Завтрак", "Без группы"]);
  await expect(grip(breakfast)).toBeFocused();
  await choose(page, grip(rest), "Завтрак");
  await expect(names(breakfast)).toHaveText(["Творог 5%", "Овсянка"]);
  await begin(page, grip(breakfast, 1));
  await breakfast.locator(".meal-row").first().hover({ position: { x: 25, y: 8 } });
  await expect(breakfast.locator("[data-insert-before]")).toHaveCount(1);
  await page.mouse.up();
  await expect(names(breakfast)).toHaveText(["Овсянка", "Творог 5%"]);
  await grip(breakfast, 1).press("Enter");
  await button(menu(page), "Ужин").press("Enter");
  const dinner = meal(page, "Ужин");
  await expect(grip(dinner)).toBeFocused();
  await expect(card.getByRole("status")).toContainText("Творог 5%, Ужин, позиция 1 из 1");
  await choose(page, grip(dinner), "Завтрак");
  await grip(breakfast, 1).press("ArrowUp");
  await expect(grip(breakfast)).toBeFocused();
  await expect(names(breakfast)).toHaveText(["Творог 5%", "Овсянка"]);
  await choose(page, grip(breakfast), "Ниже");
  await expect(names(breakfast)).toHaveText(["Овсянка", "Творог 5%"]);
  await page.getByRole("button", { name: /^Белки / }).click();
  // По 6 г белка у овсянки и гречки меньше 10% от 62,1 г за день.
  await expect(names(card.locator(".macro-source"))).toHaveText(["Творог 5%", "Яйцо"]);
  await expect(names(rest)).toHaveText(["Яйцо", "Гречка"]);
  await choose(page, grip(rest), "Обед");
  await expect(meal(page, "Обед").locator(".macro-source")).toHaveCount(1);
  expect(await totals(page)).toEqual(summary);
  await card.screenshot({ path: info.outputPath("meals.png") });
  const saved = await book(page);
  expect(saved.days[today].food.map(({ meal, ...item }) => item)).toEqual(original);
  await page.reload();
  await expect(meals(page)).toHaveText(["Завтрак", "Обед", "Без группы"]);
  await expect(names(breakfast)).toHaveText(["Овсянка", "Творог 5%"]);
  expect(await book(page)).toEqual(saved);
  await breakfast.locator(".food-entry").last().click();
  await expect(page.getByRole("dialog", { name: "Изменить порцию" })).toBeVisible();
  await page.keyboard.press("Escape");
  await button(breakfast, "Убрать").first().click();
  await expect(names(breakfast)).toHaveText(["Творог 5%"]);
});

test("Старые одинаковые порции без ID, отмена, сброс снаружи и возврат в пустую группу", async ({ page }) => {
  const data = await book(page);
  const row = { name: "Яйцо", g: 100, pieces: 2, pieceWeight: 50, v: [155, 13, 11, 1] };
  data.days[today] = { ...data.days[yesterday], food: [
    { ...row, original: "2 яйца" }, { ...row, original: "Яйцо 2" },
  ] };
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  await expect(names(page)).toHaveText(["Яйцо", "Яйцо"]);
  await expect(meals(page)).toHaveText(["Без группы"]);
  expect(await book(page)).toEqual(data);
  for (const escape of [true, false]) {
    await begin(page, grip(page, 1));
    await meal(page, "Обед").hover();
    if (escape) await page.keyboard.press("Escape");
    else await page.mouse.move(2, 2);
    await page.mouse.up();
    await expect(meals(page)).toHaveText(["Без группы"]);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await book(page)).toEqual(data);
  }
  await choose(page, grip(page, 1), "Обед");
  await choose(page, grip(meal(page, "Без группы")), "Обед");
  const lunch = meal(page, "Обед");
  await expect(meals(page)).toHaveText(["Обед"]);
  const moved = (await book(page)).days[today].food;
  expect(moved.map((x) => x.original)).toEqual(["Яйцо 2", "2 яйца"]);
  expect(moved[0].id).toBeTruthy();
  expect(moved[1].id).toBeTruthy();
  expect(moved[0].id).not.toBe(moved[1].id);
  await page.reload();
  await begin(page, grip(lunch));
  await meal(page, "Без группы").hover();
  await page.mouse.up();
  await expect(meals(page)).toHaveText(["Обед", "Без группы"]);
  const result = await book(page);
  expect(result.days[today].food.map((x) => x.id)).toEqual([moved[1].id, moved[0].id]);
  expect(result.days[yesterday]).toEqual(data.days[yesterday]);
});

test("Перенос внутри «Без группы» при появлении пустых целей", async ({ page }) => {
  await add(page, "Творог, Овсянка, 2 яйца");
  await grip(page, 0).dragTo(grip(page, 2), { targetPosition: { x: 15, y: 35 } });
  await expect(meals(page)).toHaveText(["Без группы"]);
  await expect(names(page)).toHaveText(["Овсянка", "Яйцо", "Творог"]);
  await page.reload();
  await expect(names(page)).toHaveText(["Овсянка", "Яйцо", "Творог"]);
});

test("Точное место между двумя порциями другой группы и отмена меню", async ({ page }) => {
  await add(page, "Овсянка, Яблоко, Творог");
  const breakfast = meal(page, "Завтрак");
  const rest = meal(page, "Без группы");
  await choose(page, grip(rest), "Завтрак");
  await choose(page, grip(rest), "Завтрак");
  const before = await book(page);
  await grip(rest).press("Space");
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(grip(rest)).toBeFocused();
  await begin(page, grip(rest));
  await breakfast.locator(".meal-row").last().hover({ position: { x: 45, y: 7 } });
  await expect(breakfast.locator("[data-insert-before] .food-entry")).toContainText("Яблоко");
  await expect(page.locator(".meal-ghost")).toContainText("позиция 2");
  expect(await book(page)).toEqual(before);
  await page.mouse.up();
  await expect(meals(page)).toHaveText(["Завтрак"]);
  await expect(names(breakfast)).toHaveText(["Овсянка", "Творог", "Яблоко"]);
  await expect(grip(breakfast, 1)).toBeFocused();
});

test("Группы и порядок принадлежат дате, копии и новые порции идут в конец без группы", async ({ page }) => {
  await date(page, 19);
  await add(page, "Творог, Овсянка, 2 яйца");
  await choose(page, grip(page), "Завтрак");
  await choose(page, grip(meal(page, "Без группы")), "Завтрак");
  await choose(page, grip(page, 1), "Выше");
  const source = (await book(page)).days[yesterday];
  await date(page, 20);
  await add(page, "Гречка, Яблоко");
  await choose(page, grip(page), "Ужин");
  await button(page, "Повторить еду").click();
  await page.getByRole("checkbox").first().check();
  await button(page, "Добавить 1 позицию").click();
  await add(page, "Банан");
  const rest = meal(page, "Без группы");
  await expect(names(rest)).toHaveText(["Яблоко", "Овсянка", "Банан"]);
  const saved = await book(page);
  expect(saved.days[yesterday]).toEqual(source);
  expect(saved.days[today].food[2].id).not.toBe(source.food[0].id);
  await date(page, 19);
  await expect(names(meal(page, "Завтрак"))).toHaveText(["Овсянка", "Творог"]);
  await page.reload();
  await expect(names(meal(page, "Ужин"))).toHaveText(["Гречка"]);
  await expect(names(rest)).toHaveText(["Яблоко", "Овсянка", "Банан"]);
});

test.describe("Питание на телефоне", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("Касание ручки, выбор группы и редактирование на узком экране", async ({ page }, info) => {
    await add(page, "Творог, 3 яйца, Овсянка");
    const card = page.locator(".nutrition");
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await grip(page).tap();
      await expect(menu(page)).toBeVisible();
      await menu(page).screenshot({ path: info.outputPath("menu-" + width + ".png") });
      expect(await menu(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await button(menu(page), width === 390 ? "Завтрак" : "Ужин").tap();
      await expect(names(meal(page, width === 390 ? "Завтрак" : "Ужин"))).toHaveText(["Творог"]);
      await page.getByRole("button", { name: /^Жиры / }).tap();
      await card.screenshot({ path: info.outputPath("meals-" + width + ".png") });
      expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.locator(".food-entry").first().tap();
      await expect(page.getByRole("dialog", { name: "Изменить порцию" })).toBeVisible();
      await button(page, "Закрыть без сохранения").tap();
    }
  });

  test("Перенос пальцем и обычная прокрутка вне ручки", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Для непрерывного движения пальца используется Chromium CDP");
    await add(page, "Творог, 3 яйца, Овсянка, Гречка, Яблоко");
    const before = await book(page);
    const session = await page.context().newCDPSession(page);
    const touch = (type, x, y) => session.send("Input.dispatchTouchEvent", {
      type, touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : [{ x, y }],
    });
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.locator(".nutrition").evaluate((el) => el.scrollIntoView());
      const rect = await page.locator(".food-entry").first().boundingBox();
      const scroll = await page.evaluate(() => window.scrollY);
      await touch("touchStart", rect.x + 25, rect.y + 20);
      for (let step = 1; step <= 5; step++) await touch("touchMove", rect.x + 25, rect.y + 20 - step * 18);
      await touch("touchEnd");
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scroll);
      await expect(page.locator(".meal-ghost")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const handle = grip(page);
      await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const pos = await handle.boundingBox();
      await touch("touchStart", pos.x + 14, pos.y + 16);
      await touch("touchMove", pos.x + 14, pos.y - 12);
      await expect(meals(page)).toHaveCount(4);
      const target = meal(page, "Завтрак");
      const box = await target.boundingBox();
      await touch("touchMove", box.x + 25, box.y + 20);
      await expect(target).toHaveAttribute("data-target", "true");
      if (width === 390) {
        await touch("touchCancel");
        await expect(meals(page)).toHaveCount(1);
        expect(await book(page)).toEqual(before);
      } else {
        await touch("touchEnd");
        await expect(names(target)).toHaveText(["Творог"]);
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
    }
  });
});
