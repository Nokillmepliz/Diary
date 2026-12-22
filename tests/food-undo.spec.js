const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const today = "2026-12-20", yesterday = "2026-12-19";
const btn = (scope, name) => scope.getByRole("button", { name, exact: true });
const meal = (page, name) => page.getByRole("group", { name, exact: true });
const row = (scope, name) => scope.locator(".meal-row").filter({ hasText: name });
const titles = (scope) => scope.locator(".food-entry > span:first-child");
const book = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));
const field = (page) => page.locator(".hero-date input");

const portion = (id, name, g, meal) => ({ id, name, g, v: [100, 4, 3, 10], ...(meal ? { meal } : {}) });
const breakfast = [portion("oats", "Овсянка", 180, "breakfast"), portion("coffee", "Кофе", 200, "breakfast")];
const archive = [portion("banana", "Банан", 120), portion("apple", "Яблоко", 100)];
const day = (food) => ({ food, weight:"130", note:"", steps:"", reps:{}, names:[] });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(today + "T10:00:00+03:00"));
  await page.addInitScript(({ today, yesterday, breakfast, archive }) => {
    if (!localStorage.getItem("quiet-day-v1")) localStorage.setItem("quiet-day-v1", JSON.stringify({
      start:yesterday, initial:"130", target:"100", goal:"7000", kcal:"2000", names:[],
      days:{
        [today]: { food: breakfast, weight:"130", note:"", steps:"", reps:{}, names:[] },
        [yesterday]: { food: archive, weight:"130", note:"", steps:"", reps:{}, names:[] },
      },
    }));
  }, { today, yesterday, breakfast, archive });
  await page.goto(diary);
  await expect(page.locator("footer")).toContainText("v" + require("../package.json").version);
});
async function add(page, text) {
  await btn(page, "Добавить").click();
  await page.getByRole("combobox").fill(text);
  await page.locator("form .submit").click();
  await expect(page.getByRole("combobox")).toHaveCount(0);
}
async function move(page, name, destination) {
  await row(page, name).locator(".meal-grip").click();
  await btn(page.getByRole("dialog", { name: "Переместить в…" }), destination).click();
}
const nextUndo = (page) => page.locator("#food-undo-next");
async function undo(page, action) {
  const button = btn(page, "Отменить");
  await expect(nextUndo(page)).toHaveText(action);
  await expect(button).toHaveAccessibleDescription(action);
  await button.click();
}
const headerPositions = async (page) => Promise.all(
  ["Отменить", "Повторить еду", "Добавить"].map(async (name) => {
    const { x, y, width, height } = await btn(page, name).boundingBox();
    return [x, y, width, height];
  }),
);
test("Отмена по шагам возвращает перенос и удаление в исходные места, потом отменяет добавление", async ({ page }) => {
  await expect(btn(page, "Отменить")).toBeDisabled();
  const positions = await headerPositions(page);
  await add(page, "Творог");
  expect(await headerPositions(page)).toEqual(positions);
  const breakfast = meal(page, "Завтрак");
  await btn(row(breakfast, "Овсянка"), "Убрать").click();
  await move(page, "Творог", "Завтрак");
  await expect(titles(breakfast)).toHaveText(["Кофе", "Творог"]);
  expect(await headerPositions(page)).toEqual(positions);
  await undo(page, "Отменить перенос");
  expect(await headerPositions(page)).toEqual(positions);
  await expect(titles(meal(page, "Без группы"))).toHaveText(["Творог"]);
  await undo(page, "Вернуть удалённое");
  await expect(titles(breakfast)).toHaveText(["Овсянка", "Кофе"]);
  await undo(page, "Отменить добавление");
  await expect(titles(page)).toHaveText(["Овсянка", "Кофе"]);
  await expect(btn(page, "Отменить")).toBeDisabled();
});
test("Изменение порции отменяется, заметка остаётся, история при переходе между днями отдельная", async ({ page }) => {
  await row(page, "Овсянка").locator(".food-entry").click();
  await page.getByLabel("Вес порции Овсянка").fill("250");
  await btn(page, "Сохранить изменения").click();
  await page.getByPlaceholder("Что запомнилось сегодня?").fill("Заметка остаётся");
  await field(page).fill(yesterday);
  await expect(btn(page, "Отменить")).toBeDisabled();
  await add(page, "Минтай");
  await field(page).fill(today);
  await undo(page, "Отменить изменение порции");
  expect((await book(page)).days[today]).toMatchObject({
    note: "Заметка остаётся", weight: "130", food: breakfast,
  });
  await field(page).fill(yesterday);
  await undo(page, "Отменить добавление");
  expect((await book(page)).days[yesterday].food).toEqual(archive);
});
test("Пакет через «Повторить еду» отменяется одним шагом; источник не меняется", async ({ page }) => {
  await btn(page, "Повторить еду").click();
  const dialog = page.getByRole("dialog", { name: "Повторить еду" });
  await dialog.getByRole("checkbox").nth(0).check();
  await dialog.getByRole("checkbox").nth(1).check();
  await btn(dialog, "Добавить 2 позиции").click();
  await expect(titles(page)).toHaveCount(4);
  await undo(page, "Отменить добавление");
  await expect(titles(page)).toHaveCount(2);
  await expect(btn(page, "Отменить")).toBeDisabled();
  expect((await book(page)).days[yesterday].food).toEqual(archive);
});
test("Шестой шаг вытесняет первый, а после перезагрузки история очищается", async ({ page }) => {
  for (const name of ["Творог", "Рис", "Гречка", "Минтай", "Банан", "Яблоко"]) await add(page, name);
  for (let i = 0; i < 5; i++) await undo(page, "Отменить добавление");
  await expect(btn(page, "Отменить")).toBeDisabled();
  await expect(titles(page)).toHaveText(["Овсянка", "Кофе", "Творог"]);
  await add(page, "Рис");
  await page.reload();
  await expect(btn(page, "Отменить")).toBeDisabled();
  await expect(titles(page)).toHaveText(["Овсянка", "Кофе", "Творог", "Рис"]);
});
test("Отмена не перезаписывает изменения в другой вкладке", async ({ page }) => {
  await add(page, "Творог");
  await page.evaluate((date) => {
    const k = "quiet-day-v1", b = JSON.parse(localStorage.getItem(k));
    b.days[date].note = "Записано в другой вкладке";
    localStorage.setItem(k, JSON.stringify(b));
  }, today);
  await undo(page, "Отменить добавление");
  await expect(page.locator(".food-undo-notice")).toContainText("в другой вкладке");
  expect((await book(page)).days[today].note).toBe("Записано в другой вкладке");
  await expect(titles(page)).toHaveText(["Овсянка", "Кофе", "Творог"]);
});

for (const viewport of [{ width: 1920, height: 1080 }, { width: 3840, height: 2160 }]) {
test(`Подсказка отмены не сдвигает кнопки при ${viewport.width}px`, async ({ page }) => {
  await page.setViewportSize(viewport);
  const positions = await headerPositions(page);
  const hint = await nextUndo(page).boundingBox();
  await row(page, "Овсянка").locator(".food-entry").click();
  await page.getByLabel("Вес порции Овсянка").fill("250");
  await btn(page, "Сохранить изменения").click();
  await expect(nextUndo(page)).toHaveText("Отменить изменение порции");
  expect(await headerPositions(page)).toEqual(positions);
  expect(await nextUndo(page).boundingBox()).toEqual(hint);
  await undo(page, "Отменить изменение порции");
  expect(await headerPositions(page)).toEqual(positions);
});

}

test("На широких и масштабированных экранах три кнопки питания одной высоты", async ({page})=>{
  const measure = () => page.evaluate(() => {
    const header = document.querySelector(".nutrition h2");
    const box = header.getBoundingClientRect();
    const main = document.querySelector("main");
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const buttons = [...header.querySelectorAll("button")].map((btn) => {
      const r = btn.getBoundingClientRect();
      return { top: r.top, right: r.right, height: r.height, icon: !!btn.querySelector("svg") };
    });
    return { main: main.getBoundingClientRect().width, rem, right:box.right, buttons };
  });
  for (const [width, height] of [[1200, 768], [1229, 768], [1366, 768], [1440, 900], [1500, 940], [1536, 960], [1920, 1080], [2048, 1280], [2560, 1440], [3072, 1920], [3840, 2160]]) {
    await page.setViewportSize({width,height});
    const { main, rem, right, buttons } = await measure();
    expect(main).toBeCloseTo(Math.min(width, 128*rem), 0);
    expect(buttons).toHaveLength(3);
    for(const button of buttons) {
      expect(button.icon).toBe(true);
      expect(button.top).toBeCloseTo(buttons[0].top, 1);
      expect(button.height).toBeCloseTo(buttons[0].height, 1);
      expect(button.right).toBeLessThanOrEqual(right + 1);
    }
  }
  await page.setViewportSize({width:1190,height:1000});
  const normal = await measure();
  expect(normal.main/normal.rem).toBeCloseTo(118, 1);
  await page.setViewportSize({width:390,height:844});
  const phone = await measure();
  expect(phone.main).toBeLessThanOrEqual(390);
  expect(phone.buttons.every((b) => b.icon && b.right <= phone.right + 1)).toBe(true);
});
