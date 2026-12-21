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

const repeatMenu = (page) => page.getByRole("dialog", { name: "Повторить в…" });

async function openRepeat(page, handle = grip(page)) {
  await handle.click();
  await button(menu(page), "Повторить в…").click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(repeatMenu(page)).toBeVisible();
}

test("Повтор порции в конец ужина, итоги, подсветка, независимая правка и перезагрузка", async ({ page }, info) => {
  await add(page, "Творог 180 г, Рис 100 г, Яблоко 100 г");
  await choose(page, grip(page), "Завтрак");
  await choose(page, grip(meal(page, "Без группы")), "Ужин");
  await page.getByRole("button", { name: /^Белки / }).click();
  const before = await book(page);
  const [source, rice, apple] = before.days[today].food;
  expect(source.productId).toBeTruthy();
  expect((await totals(page))[0]).toBe("≈ 400 ккал");
  await openRepeat(page);
  const dialog = repeatMenu(page);
  await expect(dialog.locator("#move-description")).toHaveText("Творог · 180 г · 218 ккал");
  await expect(dialog.locator("input")).toHaveCount(0);
  await expect(dialog.locator(".move-actions button")).toHaveText(["Завтрак", "Обед", "Ужин", "Без группы"]);
  await dialog.screenshot({ path: info.outputPath("repeat-meal.png") });
  await button(dialog, "Ужин").dblclick();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const dinner = meal(page, "Ужин");
  await expect(names(meal(page, "Завтрак"))).toHaveText(["Творог"]);
  await expect(names(dinner)).toHaveText(["Рис", "Творог"]);
  await expect(dinner.locator(".meal-row").last()).toBeFocused();
  await expect(page.locator(".meals [role=status]")).toHaveText("Добавлено в „Ужин“");
  await expect(names(page.locator(".macro-source"))).toHaveText(["Творог", "Творог"]);
  expect((await totals(page))[0]).toBe("≈ 618 ккал");
  await page.locator(".nutrition").screenshot({ path: info.outputPath("repeat-meal-result.png") });
  const saved = await book(page);
  const copy = saved.days[today].food[2];
  expect(copy).toEqual({ ...source, id: expect.any(String), meal: "dinner" });
  expect(copy.id).not.toBe(source.id);
  before.days[today].food = [source, rice, copy, apple];
  expect(saved).toEqual(before);
  await page.reload();
  await expect(names(dinner)).toHaveText(["Рис", "Творог"]);
  await dinner.locator(".food-entry").last().click();
  await page.getByLabel("Вес порции Творог").fill("90");
  await button(page, "Сохранить изменения").click();
  expect((await book(page)).days[today].food).toEqual([source, rice, { ...copy, g: 90 }, apple]);
});

test("Повтор порции на прошлой дате сохраняет исторические КБЖУ и штуки, клавиатура и повтор Enter", async ({ page }) => {
  await add(page, "Гречка");
  await date(page, 19);
  await add(page, "2 яйца");
  await choose(page, grip(page), "Завтрак");
  const original = await book(page);
  const source = original.days[yesterday].food[0];
  Object.assign(source, { v: [160, 12, 12, 1], g: 120, pieceWeight: 60 });
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), original);
  await page.reload();
  await date(page, 19);
  await grip(page).press("Enter");
  await button(menu(page), "Повторить в…").press("Space");
  await expect(repeatMenu(page)).toContainText("Яйцо · 2 шт. · 120 г · 192 ккал");
  await expect(button(repeatMenu(page), "Завтрак")).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(page.locator(".meal-row")).toHaveCount(2);
  await expect(page.locator(".meal-row").last()).toBeFocused();
  await openRepeat(page);
  await button(repeatMenu(page), "Обед").click();
  await openRepeat(page);
  await button(repeatMenu(page), "Без группы").click();
  await expect(meals(page)).toHaveText(["Завтрак", "Обед", "Без группы"]);
  const saved = await book(page);
  const food = saved.days[yesterday].food;
  const { meal: group, ...plain } = source;
  expect(food).toEqual([source, { ...source, id: expect.any(String) },
    { ...source, id: expect.any(String), meal: "lunch" }, { ...plain, id: expect.any(String) }]);
  expect(new Set(food.map((item) => item.id)).size).toBe(4);
  expect(saved.days[today]).toEqual(original.days[today]);
  expect((await totals(page))[0]).toBe("≈ 768 ккал");
  await page.reload();
  await date(page, 19);
  await expect(page.locator(".food-entry .end")).toHaveText(Array(4).fill("192 ккал"));
});

test("Повтор порции без ID не меняет старые строки с одинаковыми названиями", async ({ page }) => {
  const data = await book(page);
  const first = { name: "Творог", g: 100, v: [120, 16, 5, 2] };
  const second = { ...first, v: [100, 14, 4, 2] };
  data.days[today] = { ...data.days[yesterday], food: [first, second] };
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  await openRepeat(page, grip(page, 1));
  await button(repeatMenu(page), "Завтрак").click();
  await expect(meal(page, "Завтрак").locator(".end")).toHaveText("100 ккал");
  expect((await book(page)).days[today].food).toEqual([
    { ...second, id: expect.any(String), meal: "breakfast" }, first, second,
  ]);
});

test("Повтор порции можно отменить, при ошибке записи нет копии и ложного успеха", async ({ page }) => {
  await add(page, "Творог");
  const before = await book(page);
  await openRepeat(page);
  await page.keyboard.press("Escape");
  await expect(grip(page)).toBeFocused();
  await openRepeat(page);
  await button(repeatMenu(page), "Закрыть").click();
  await expect(grip(page)).toBeFocused();
  expect(await book(page)).toEqual(before);
  await openRepeat(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = set;
      throw new DOMException("Нет места", "QuotaExceededError");
    };
  });
  await button(repeatMenu(page), "Ужин").click();
  await expect(repeatMenu(page).getByRole("alert")).toBeVisible();
  await expect(page.locator(".meals [role=status]")).toBeEmpty();
  await expect(page.locator(".meal-row")).toHaveCount(1);
  expect(await book(page)).toEqual(before);
  await button(repeatMenu(page), "Ужин").click();
  await expect(page.locator(".meal-row")).toHaveCount(2);
  await expect(page.locator(".meals [role=status]")).toHaveText("Добавлено в „Ужин“");
});

test.describe("Питание на телефоне", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("Повтор порции касанием на 320 и 390 px прокручивает длинный список к копии", async ({ page }, info) => {
    await add(page, "Творог, 3 яйца");
    await choose(page, grip(page), "Завтрак");
    const data = await book(page);
    const food = data.days[today].food;
    for (let i = 0; i < 16; i++) food.push({ ...food[1], id: "egg-" + i });
    await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
    await page.reload();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 640 });
      await grip(page).tap();
      await button(menu(page), "Повторить в…").tap();
      await repeatMenu(page).screenshot({ path: info.outputPath("repeat-meal-" + width + ".png") });
      expect(await repeatMenu(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await button(repeatMenu(page), "Без группы").tap();
      const last = page.locator(".meal-row").last();
      await expect(last).toBeFocused();
      await expect(last).toBeInViewport({ ratio: 0.99 });
      await expect(last.locator(".food-entry")).toContainText("Творог");
      expect(await page.locator(".nutrition").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  });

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

  test("Перенос после удержания и прокрутка без удержания, в том числе с ручки", async ({ page, browserName }) => {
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
      const fast = await handle.boundingBox();
      const gripScroll = await page.evaluate(() => window.scrollY);
      await touch("touchStart", fast.x + 14, fast.y + 16);
      for (let step = 1; step <= 5; step++) await touch("touchMove", fast.x + 14, fast.y + 16 - step * 18);
      await touch("touchEnd");
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(gripScroll);
      await expect(page.locator(".meal-ghost")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await book(page)).toEqual(before);
      await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(500);
      await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const pos = await handle.boundingBox();
      await touch("touchStart", pos.x + 14, pos.y + 16);
      await expect(page.locator(".meal-ghost")).toBeVisible();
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

test("Необязательный приём пищи применяется к целому черновику только при сохранении", async ({ page }) => {
  await button(page, "Добавить").click();
  const picker = page.getByRole("group", { name: "Приём пищи" });
  const breakfast = button(picker, "Завтрак");
  const lunch = button(picker, "Обед");
  const dinner = button(picker, "Ужин");
  const input = page.getByRole("combobox");
  await expect(breakfast).toHaveAttribute("aria-pressed", "false");
  await input.fill("Гречка 150, 2 яйца");
  await lunch.click();
  await expect(lunch).toHaveAttribute("aria-pressed", "true");
  await breakfast.click();
  await expect(lunch).toHaveAttribute("aria-pressed", "false");
  await expect(breakfast).toHaveAttribute("aria-pressed", "true");
  await expect(input).toBeVisible();
  expect((await book(page)).days[today]?.food ?? []).toEqual([]);
  await page.locator("form .submit").click();
  await expect(names(meal(page, "Завтрак"))).toHaveText(["Гречка", "Яйцо"]);
  expect((await book(page)).days[today].food.map(({ meal, g }) => [meal, g]))
    .toEqual([["breakfast", 150], ["breakfast", 100]]);

  await button(page, "Добавить").click();
  await expect(breakfast).toHaveAttribute("aria-pressed", "false");
  await dinner.click();
  await dinner.click();
  await expect(dinner).toHaveAttribute("aria-pressed", "false");
  await input.fill("Овсянка 100");
  await page.locator("form .submit").click();
  await expect(names(meal(page, "Без группы"))).toHaveText(["Овсянка"]);
  await page.reload();
  await expect(names(meal(page, "Завтрак"))).toHaveText(["Гречка", "Яйцо"]);
  await expect(page.locator("footer")).toContainText(require("../package.json").version);
});
