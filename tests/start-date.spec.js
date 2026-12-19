const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const start = (page) => page.getByLabel("Дата начала ведения дневника");
const date = (page) => page.locator('.hero-date input[type="date"]');
const weight = (page) => page.getByLabel(/Старт 130 · Цель 100/);
const book = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));
const heading = (page, text) => expect(page.locator("h1")).toHaveText(text);

test.beforeEach(async ({ page }) => {
  // В Москве уже 20 декабря, а по UTC ещё 19-е.
  await page.clock.setFixedTime(new Date("2026-12-20T00:15:00+03:00"));
  await page.goto(diary);
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
});

async function changeStart(page, value) {
  await button(page, "Настройки").click();
  await start(page).fill(value);
  await button(page, "Сохранить").click();
  await expect(start(page)).toHaveCount(0);
}

test("Первая настройка с 15 декабря, заполнение прошлых дней и прогресс", async ({ page }, info) => {
  await expect(start(page)).toHaveValue("2026-12-20");
  await start(page).fill("2026-12-15");
  await page.locator("form").screenshot({ path: info.outputPath("start-date.png") });
  await button(page, "Открыть дневник").click();
  await heading(page, "День 6");
  await expect(date(page)).toHaveValue("2026-12-20");
  await expect(weight(page)).toHaveValue("");
  await expect(button(page, "Следующий день")).toBeDisabled();
  await weight(page).fill("127,5");
  await date(page).fill("2026-12-15");
  await heading(page, "День 1");
  await expect(button(page, "Предыдущий день")).toBeDisabled();
  await expect(weight(page)).toHaveValue("130");
  await button(page, "Следующий день").click();
  await heading(page, "День 2");
  await expect(date(page)).toHaveValue("2026-12-16");
  await weight(page).fill("129");
  await button(page, "Добавить").click();
  await page.getByRole("combobox").fill("Яйцо 2, Гречка 150");
  await button(page, "Добавить в дневник").click();
  await page.getByLabel("Шаги").fill("7200");
  await button(page, "Упражнение").click();
  await page.getByPlaceholder("Например, приседания").fill("Выпады");
  await button(page, "Сохранить").click();
  await page.getByLabel("Выпады", { exact: true }).fill("15");
  await page.locator("textarea").fill("Прогулка в парке");
  await page.reload();
  await heading(page, "День 6");
  await expect(page.getByText("На 2,5 кг меньше, чем на старте")).toBeVisible();
  await expect(page.getByText("До цели 27,5 кг")).toBeVisible();
  await expect(page.locator(".exercise")).toHaveCount(0);
  await expect(page.locator("textarea")).toHaveValue("");
  await date(page).fill("2026-12-16");
  await expect(page.getByText("≈ 320 ккал")).toBeVisible();
  await expect(weight(page)).toHaveValue("129");
  await expect(page.getByLabel("Шаги")).toHaveValue("7200");
  await expect(page.getByLabel("Выпады", { exact: true })).toHaveValue("15");
  await expect(page.locator("textarea")).toHaveValue("Прогулка в парке");
  await page.screenshot({ path: info.outputPath("past-day.png"), fullPage: true });
  const saved = await book(page);
  expect(saved.start).toBe("2026-12-15");
  expect(Object.keys(saved.days).sort()).toEqual(["2026-12-15", "2026-12-16", "2026-12-20"]);
  await changeStart(page, "2026-12-19");
  await heading(page, "До старта");
  expect((await book(page)).days).toEqual(saved.days);
  await page.locator("textarea").fill("Вечерняя прогулка");
  await button(page, "Предыдущий день").click();
  await expect(date(page)).toHaveValue("2026-12-15");
  await expect(weight(page)).toHaveValue("130");
  await button(page, "Сегодня").click();
  await heading(page, "День 2");
  await expect(page.getByText("До цели 27,5 кг")).toBeVisible();
  await page.reload();
  await date(page).fill("2026-12-16");
  await expect(page.locator("textarea")).toHaveValue("Вечерняя прогулка");
  await expect(page.getByText("≈ 320 ккал")).toBeVisible();
});

test("Сегодня по умолчанию, пустая и будущая даты отклоняются при создании и изменении", async ({ page }) => {
  await expect(start(page)).toHaveAttribute("max", "2026-12-20");
  for (const invalid of ["2026-12-21", ""]) {
    await start(page).fill(invalid);
    await button(page, "Открыть дневник").click();
    await expect(start(page)).toBeVisible();
    expect(await book(page)).toBeNull();
  }
  await start(page).fill("2026-12-20");
  await button(page, "Открыть дневник").click();
  await heading(page, "День 1");
  const before = await book(page);
  await button(page, "Настройки").click();
  await start(page).fill("2027-01-01");
  await button(page, "Сохранить").click();
  await expect(start(page)).toBeVisible();
  expect(await book(page)).toEqual(before);
  await page.reload();
  await expect(date(page)).toHaveAttribute("min", "2026-12-20");
});

test("Совместимость со старой книгой, повторный перенос старта и доступ к истории на телефоне", async ({ page }, info) => {
  const legacy = {
    start: "2026-12-15", initial: "130", target: "100", kcal: "2000", goal: "", names: [],
    days: {
      "2026-12-15": { weight: "129.5", food: [{ name: "Яйцо", g: 55, v: [155, 13, 11, 1] }],
        names: [], reps: {}, steps: "4020", note: "Из старого дневника" },
      "2026-12-20": { weight: "127.5", food: [], names: [], reps: {}, steps: "", note: "Сегодня" },
    },
  };
  await page.evaluate((data) => localStorage.setItem("quiet-day-v1", JSON.stringify(data)), legacy);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.reload();
  await heading(page, "День 6");
  await button(page, "Настройки").click();
  await expect(start(page)).toHaveValue(legacy.start);
  await start(page).fill("2026-12-18");
  await expect(page.getByText(/Более ранние записи/)).toBeVisible();
  expect(await page.locator("form").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("start-mobile.png") });
  await button(page, "Сохранить").click();
  await page.reload();
  await heading(page, "День 3");
  await expect(date(page)).toHaveAttribute("min", legacy.start);
  await date(page).fill("2026-12-18");
  await heading(page, "День 1");
  await expect(weight(page)).toHaveValue("");
  await button(page, "Предыдущий день").click();
  await heading(page, "До старта");
  await date(page).fill(legacy.start);
  await expect(button(page, "Предыдущий день")).toBeDisabled();
  await expect(page.getByText("≈ 85 ккал")).toBeVisible();
  await expect(page.locator("textarea")).toHaveValue("Из старого дневника");
  await expect(weight(page)).toHaveValue("129,5");
  await expect(page.getByText("На 0,5 кг меньше, чем на старте")).toBeVisible();
  expect(await book(page)).toEqual({ ...legacy, start: "2026-12-18" });
  await changeStart(page, "2026-12-10");
  await heading(page, "День 6");
  expect(await book(page)).toEqual({ ...legacy, start: "2026-12-10" });
  await date(page).fill("2026-12-10");
  await expect(weight(page)).toHaveValue("");
  await changeStart(page, legacy.start);
  await expect(date(page)).toHaveValue(legacy.start);
  await heading(page, "День 1");
  expect(await book(page)).toEqual(legacy);
});

test("Календарные дни на границе года и 29 февраля", async ({ page }) => {
  await start(page).fill("2023-12-31");
  await button(page, "Открыть дневник").click();
  await date(page).fill("2023-12-31");
  await button(page, "Следующий день").click();
  await expect(date(page)).toHaveValue("2024-01-01");
  await heading(page, "День 2");
  await date(page).fill("2024-03-01");
  await heading(page, "День 62");
  await button(page, "Предыдущий день").click();
  await expect(date(page)).toHaveValue("2024-02-29");
  await heading(page, "День 61");
});
