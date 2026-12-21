const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { version } = require("../package.json");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const screens = [
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 3840, height: 2160 },
];

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-18T09:00:00+03:00"));
  await page.goto(diary);
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await page.getByLabel("Шаги, по желанию").fill("8000");
  await page.getByRole("button", { name: "Открыть дневник" }).click();
  await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "День 2" })).toBeVisible();
});

async function fillDay(page) {
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByRole("combobox").fill("Гречка, Куриная грудка, Яблоко");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("button", { name: "Убрать", exact: true })).toHaveCount(3);
  await page.getByLabel("Шаги").fill("7450");
  for (const [name, reps] of [["Приседания", "15"], ["Отжимания", "10"]]) {
    await page.getByRole("button", { name: "Упражнение", exact: true }).click();
    await page.getByPlaceholder("Например, приседания").fill(name);
    await page.getByRole("button", { name: "Сохранить" }).click();
    await page.getByLabel(name, { exact: true }).fill(reps);
  }
  await page.getByLabel(/Старт 130/).fill("127,5");
  await page.locator("textarea").fill(
    "Утром прошёл через парк. За ночь выпал снег, и на дорожках были видны следы птиц.\n\nПосле обеда сделал разминку. Вечером хочу ещё немного пройтись.",
  );
  await page.reload();
  await expect(page.locator(".exercise")).toHaveCount(2);
  await expect(page.getByText("До цели 27,5 кг")).toBeVisible();
}

async function checkLayout(page, width) {
  const footer = page.locator("footer");
  await expect(footer).toBeVisible();
  await expect(footer).toHaveText("Тихий день · v" + version);
  expect(await footer.evaluate((el) =>
    el.getBoundingClientRect().top >= document.querySelector(".grid").getBoundingClientRect().bottom
  )).toBe(true);
  const sizes = await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    const px = (selector, property) => parseFloat(getComputedStyle(document.querySelector(selector))[property]);
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      width: box("main").width,
      font: px("body", "fontSize"),
      icon: box("h2 svg").width,
      padding: px("section:not(.hero)", "paddingLeft"),
      button: px("h2 button", "paddingTop"),
      grid: box(".grid").toJSON(),
      gap: px(".grid", "rowGap"),
      hero: box(".hero").toJSON(),
      date: box(".hero-date").toJSON(),
      weight: box(".hero-weight").toJSON(),
      food: box(".nutrition").toJSON(),
      activity: box(".activity").toJSON(),
      notes: box(".notes").toJSON(),
      clipped: [...document.querySelectorAll(".grid > section, .hero")].some(
        (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
      ),
    };
  });
  expect(sizes.overflow).toBeLessThanOrEqual(0);
  expect(sizes.clipped).toBe(false);
  const { grid, gap, hero, date, weight, food, activity, notes } = sizes;
  expect(weight.bottom).toBeLessThanOrEqual(hero.bottom);
  expect(food.top).toBeGreaterThanOrEqual(hero.bottom);
  expect(Math.abs(food.width - activity.width)).toBeLessThan(1);
  expect(notes.width).toBeCloseTo(grid.width, 0);
  expect(notes.left).toBeCloseTo(grid.left, 0);
  expect(notes.top - Math.max(food.bottom, activity.bottom)).toBeCloseTo(gap, 0);
  if (width <= 850) {
    expect(weight.top).toBeGreaterThanOrEqual(date.bottom);
    expect(activity.top - food.bottom).toBeCloseTo(gap, 0);
    expect(food.width).toBeCloseTo(grid.width, 0);
  } else {
    expect(weight.left).toBeGreaterThanOrEqual(date.right);
    expect(food.top).toBeCloseTo(activity.top, 0);
    expect(activity.left - food.right).toBeCloseTo(gap, 0);
  }
  if (width < 1440) return;
  const scale = sizes.width / (width >= 1536 ? 1280 : 1180);
  expect(scale).toBeGreaterThanOrEqual(1.15);
  expect(scale).toBeLessThanOrEqual(1.201);
  expect(sizes.font / 15).toBeCloseTo(scale, 2);
  expect(sizes.icon / 20).toBeCloseTo(scale, 2);
  expect(sizes.padding / 24).toBeCloseTo(scale, 2);
  expect(sizes.button / 9).toBeCloseTo(scale, 2);
}

async function checkNotes(page) {
  const field = page.locator(".notes textarea");
  await expect(field).toHaveCSS("resize", "none");
  await expect(field).toHaveCSS("overflow-y", "hidden");
  await expect(field).toHaveCSS("background-image", /repeating-linear-gradient/);
  const layout = await field.evaluate((el) => {
    const notes = el.closest(".notes").getBoundingClientRect();
    return {
      height: notes.height,
      rows: el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
      clipped: el.scrollHeight - el.clientHeight,
      scroll: el.scrollTop,
    };
  });
  expect(layout.clipped).toBeLessThanOrEqual(1);
  expect(layout.scroll).toBe(0);
  return layout;
}

for (const screen of screens) {
  test(`Пустой и заполненный день при ${screen.width}×${screen.height}`, async ({ page }, info) => {
    await page.setViewportSize(screen);
    for (const state of ["empty", "filled"]) {
      if (state === "filled") await fillDay(page);
      await checkLayout(page, screen.width);
      const notes = await checkNotes(page);
      if (state === "empty") expect(notes.rows).toBeCloseTo(4, 1);
      await page.screenshot({ path: info.outputPath(state + "-" + screen.width + ".png"), fullPage: true });
    }
  });
}

test("Перестроение колонок на узких экранах", async ({ page }, info) => {
  await fillDay(page);
  for (const width of [1280, 1100, 960, 851, 850, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await checkLayout(page, width);
    if (width === 390 || width === 851)
      await page.screenshot({ path: info.outputPath("filled-" + width + ".png"), fullPage: true });
  }
});

test("Заметки растут, сжимаются и восстанавливаются для выбранного дня", async ({ page }) => {
  await page.setViewportSize(screens[0]);
  const field = page.locator(".notes textarea");
  const date = page.locator('input[type="date"]');
  const empty = await checkNotes(page);
  await field.fill("Первая строка");
  for (let i = 0; i < 10; i++) {
    await field.press("Enter");
    await field.pressSequentially("Строка " + i);
  }
  const typed = await checkNotes(page);
  expect(typed.height).toBeGreaterThan(empty.height);
  const original = await field.inputValue();
  await field.press("Control+a");
  await field.press("Control+c");
  await field.press("Control+End");
  for (let i = 0; i < 3; i++) {
    await field.press("Enter");
    await field.press("Control+v");
  }
  const pasted = Array(4).fill(original).join("\n");
  await expect(field).toHaveValue(pasted);
  const long = await checkNotes(page);
  await checkLayout(page, screens[0].width);
  expect(long.height).toBeGreaterThan(typed.height * 3);
  expect(long.rows).toBeCloseTo(44, 1);

  await date.fill("2026-12-18");
  await expect(field).toHaveValue("");
  expect((await checkNotes(page)).height).toBe(empty.height);
  await page.getByRole("button", { name: "Сегодня" }).click();
  await expect(field).toHaveValue(pasted);
  expect((await checkNotes(page)).height).toBe(long.height);
  await page.reload();
  await expect(field).toHaveValue(pasted);
  expect((await checkNotes(page)).height).toBe(long.height);
  await field.fill("Текст с переносами по ширине колонки. ".repeat(80) + "а".repeat(300));
  const wrapped = await checkNotes(page);
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await checkNotes(page)).height).toBeGreaterThan(wrapped.height);
  await checkLayout(page, 390);
  await field.press("Control+a");
  await field.press("Backspace");
  await expect(field).toHaveValue("");
  expect((await checkNotes(page)).rows).toBeCloseTo(4, 1);
  await page.setViewportSize(screens[0]);
  expect((await checkNotes(page)).height).toBe(empty.height);
  await page.reload();
  await expect(field).toHaveValue("");
});

test("Длинные списки растут независимо и сохраняются за выбранный день", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const food = page.locator(".nutrition");
  const activity = page.locator(".activity");
  const field = page.locator(".notes textarea");
  const height = async (card) => (await card.boundingBox()).height;
  const initialActivity = await height(activity);
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByRole("combobox").fill(Array(4).fill("Яблоко, Банан, Гречка").join(", "));
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(food.locator(".line")).toHaveCount(12);
  const foodHeight = await height(food);
  expect(foodHeight).toBeGreaterThan(initialActivity);
  expect(await height(activity)).toBe(initialActivity);
  await checkLayout(page, 1280);

  for (let i = 1; i <= 16; i++) {
    const name = "Упражнение " + i;
    await page.getByRole("button", { name: "Упражнение", exact: true }).click();
    await page.getByPlaceholder("Например, приседания").fill(name);
    await page.getByRole("button", { name: "Сохранить" }).click();
    await page.getByLabel(name, { exact: true }).fill(String(i));
  }
  expect(await height(food)).toBe(foodHeight);
  expect(await height(activity)).toBeGreaterThan(foodHeight);
  await checkLayout(page, 1280);
  const note = "Заметка о тренировке.\n".repeat(50);
  await field.fill(note);
  await page.getByLabel(/Старт 130/).fill("127,5");
  await page.locator('input[type="date"]').fill("2026-12-18");
  await expect(food.locator(".line")).toHaveCount(0);
  await expect(activity.locator(".exercise")).toHaveCount(0);
  await expect(field).toHaveValue("");
  await expect(page.getByLabel(/Старт 130/)).toHaveValue("130");
  await page.getByRole("button", { name: "Сегодня" }).click();
  await page.reload();
  await expect(food.locator(".line")).toHaveCount(12);
  await expect(activity.locator(".exercise")).toHaveCount(16);
  await expect(page.getByLabel("Упражнение 16", { exact: true })).toHaveValue("16");
  await expect(field).toHaveValue(note);
  await expect(page.getByLabel(/Старт 130/)).toHaveValue("127,5");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await checkLayout(page, width);
    await checkNotes(page);
  }
});
