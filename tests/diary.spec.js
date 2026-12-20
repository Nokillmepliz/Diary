const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const diary = pathToFileURL(resolve(__dirname, "../Diary.html")).href;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-18T09:00:00+03:00"));
  await page.goto(diary);
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await page.getByRole("button", { name: "Открыть дневник" }).click();
  await expect(page.getByText("Сохранено на устройстве")).toBeVisible();
});

test("Утренний вес по датам и после перезагрузки", async ({ page }, info) => {
  const date = page.locator('input[type="date"]');
  const arrows = page.locator(".hero .row").first().getByRole("button");
  const back = arrows.first();
  const forward = arrows.last();
  const weight = page.getByLabel(/Старт 130 · Цель 100/);
  const bar = page.getByRole("progressbar", { name: "Прогресс к цели по весу" });

  async function checkStart() {
    await expect(date).toHaveValue("2026-12-18");
    await expect(back).toBeDisabled();
    await expect(weight).toHaveValue("130");
    await expect(page.getByText("Стартовый вес")).toBeVisible();
    await expect(page.getByText("До цели 30 кг")).toBeVisible();
    await expect(bar).toHaveJSProperty("position", 0);
  }

  async function checkToday() {
    await expect(date).toHaveValue("2026-12-20");
    await expect(forward).toBeDisabled();
    await expect(weight).toHaveValue("127,5");
    await expect(page.getByText("На 2,5 кг меньше, чем на старте")).toBeVisible();
    await expect(page.getByText("До цели 27,5 кг")).toBeVisible();
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((el) => el.position)).toBeCloseTo(2.5 / 30, 6);
  }

  await checkStart();
  await page.clock.setFixedTime(new Date("2026-12-20T09:00:00+03:00"));
  await page.reload();
  await expect(weight).toHaveValue("");
  await expect(bar).toHaveCount(0);
  await weight.pressSequentially("127,5");
  await weight.blur();
  await checkToday();

  await back.click();
  await expect(date).toHaveValue("2026-12-19");
  await expect(weight).toHaveValue("");
  await expect(bar).toHaveCount(0);
  await weight.fill("129");
  await back.click();
  await checkStart();
  await page.screenshot({ path: info.outputPath("start.png"), fullPage: true });
  await forward.click();
  await expect(weight).toHaveValue("129");
  await expect(page.getByText("До цели 29 кг")).toBeVisible();
  await page.getByRole("button", { name: "Сегодня" }).click();
  await checkToday();
  await page.reload();
  await checkToday();
  await page.screenshot({ path: info.outputPath("today.png"), fullPage: true });

  await date.fill("2026-12-18");
  await checkStart();
  await date.fill("2026-12-19");
  await expect(weight).toHaveValue("129");
  await forward.click();
  await checkToday();
  await back.click();
  await page.reload();
  await checkToday();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath("mobile.png"), fullPage: true });
  await expect(page.locator(".weight-progress")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("Оба разделителя работают в целях и утреннем весе", async ({ page }) => {
  await page.getByRole("button", { name: "Настройки" }).click();
  const initial = page.getByLabel("Начальный вес, кг");
  const target = page.getByLabel("Желаемый вес, кг");
  const save = page.getByRole("button", { name: "Сохранить" });
  await initial.fill("130,5");
  await target.fill("0");
  await save.click();
  await expect(target).toHaveAttribute("aria-invalid", "true");
  await target.fill("100.5");
  await save.click();

  const weight = page.getByLabel(/Старт 130,5 · Цель 100,5/);
  for (const raw of ["127.5", "127,5"]) {
    await weight.fill("");
    await weight.pressSequentially(raw);
    await weight.blur();
    await page.reload();
    await expect(weight).toHaveValue("127,5");
    await expect(page.getByText("На 3 кг меньше, чем на старте")).toBeVisible();
    await expect(page.getByText("До цели 27 кг")).toBeVisible();
  }
  for (const raw of ["127,,5", "-1", "127.51", "1e2"]) {
    await weight.fill(raw);
    await expect(page.getByRole("alert")).toBeVisible();
  }
  await page.reload();
  await expect(weight).toHaveValue("127,5");
  await weight.fill("");
  await page.reload();
  await expect(weight).toHaveValue("");
});

test("Еда, шаги, упражнения и заметки сохраняются", async ({ page }) => {
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByRole("combobox").fill("100 г яблоко, 100 г банан");
  await expect(page.locator("form")).toContainText("≈ 141 ккал");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await page.getByLabel("Шаги").fill("6500");
  await page.getByRole("button", { name: "Упражнение" }).click();
  await page.getByPlaceholder("Например, приседания").fill("Приседания");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await page.getByLabel("Приседания").fill("10");
  const note = page.getByPlaceholder("Что запомнилось сегодня?");
  await note.fill("Прогулка в парке");
  await page.reload();
  await expect(page.getByText("≈ 141 ккал")).toBeVisible();
  await expect(page.getByText("Осталось 1859 ккал")).toBeVisible();
  await expect(page.getByLabel("Шаги")).toHaveValue("6500");
  await expect(page.getByLabel("Приседания")).toHaveValue("10");
  await expect(note).toHaveValue("Прогулка в парке");
});
