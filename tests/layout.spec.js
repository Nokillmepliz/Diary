const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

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
      stacked: box(".right").top >= box(".grid > div").bottom,
    };
  });
  expect(sizes.overflow).toBeLessThanOrEqual(0);
  expect(sizes.stacked).toBe(width <= 850);
  if (width < 1440) return;
  const scale = sizes.width / 1180;
  expect(scale).toBeGreaterThanOrEqual(1.15);
  expect(scale).toBeLessThanOrEqual(1.201);
  expect(sizes.font / 15).toBeCloseTo(scale, 2);
  expect(sizes.icon / 20).toBeCloseTo(scale, 2);
  expect(sizes.padding / 24).toBeCloseTo(scale, 2);
  expect(sizes.button / 9).toBeCloseTo(scale, 2);
}

for (const screen of screens) {
  test(`Пустой и заполненный день при ${screen.width}×${screen.height}`, async ({ page }, info) => {
    await page.setViewportSize(screen);
    for (const state of ["empty", "filled"]) {
      if (state === "filled") await fillDay(page);
      await checkLayout(page, screen.width);
      await page.screenshot({ path: info.outputPath(state + "-" + screen.width + ".png"), fullPage: true });
    }
  });
}

test("Перестроение колонок на узких экранах", async ({ page }) => {
  await fillDay(page);
  for (const width of [1280, 851, 850, 390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await checkLayout(page, width);
  }
});
