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
  const arrows = page.locator(".hero-date .row").first().getByRole("button");
  const back = arrows.first();
  const forward = arrows.last();
  const hero = page.locator(".hero");
  const weight = hero.getByLabel(/Старт 130 · Цель 100/);
  const bar = hero.getByRole("progressbar", { name: "Прогресс к цели по весу" });
  await expect(hero.getByRole("heading", { name: "Утренний вес" })).toBeVisible();
  await expect(page.locator(".grid input[inputmode=decimal]")).toHaveCount(0);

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
  // Сравнение с предыдущим замером добавляет одну компактную строку в шапку.
  expect((await hero.boundingBox()).height).toBeLessThanOrEqual(165);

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

async function addExercise(page, name, reps) {
  await page.getByRole("button", { name: "Упражнение", exact: true }).click();
  await page.getByPlaceholder("Например, приседания").fill(name);
  await page.getByRole("button", { name: "Сохранить" }).click();
  await page.getByLabel(name, { exact: true }).fill(reps);
}

test("Еда, шаги, упражнения и заметки сохраняются", async ({ page }) => {
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByRole("combobox").fill("100 г яблоко, 100 г банан");
  await expect(page.locator("form")).toContainText("≈ 141 ккал");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await page.getByLabel("Шаги").fill("6500");
  await addExercise(page, "Приседания", "10");
  const note = page.getByPlaceholder("Что запомнилось сегодня?");
  await note.fill("Прогулка в парке");
  await page.reload();
  await expect(page.getByText("≈ 141 ккал")).toBeVisible();
  await expect(page.getByText("Осталось 1859 ккал")).toBeVisible();
  await expect(page.getByLabel("Шаги")).toHaveValue("6500");
  await expect(page.getByLabel("Приседания", { exact: true })).toHaveValue("10");
  await expect(note).toHaveValue("Прогулка в парке");
});

test("Перетаскивание меняет порядок, сохраняя повторы и историю", async ({ page }, info) => {
  const grip = (name) => page.getByRole("button", { name: "Переместить " + name });
  const order = page.locator(".exercise-name");
  const first = "Приседания";
  const second = "Отжимания";
  const third = "Выпады";
  await addExercise(page, first, "10");
  await expect(grip(first)).toHaveCount(0);
  await addExercise(page, second, "7");
  await addExercise(page, third, "12");
  await grip(first).dragTo(grip(third));
  await expect(order).toHaveText([second, third, first]);
  await page.reload();
  await expect(order).toHaveText([second, third, first]);
  for (const [name, reps] of [[first, "10"], [second, "7"], [third, "12"]]) {
    await expect(page.getByLabel(name, { exact: true })).toHaveValue(reps);
  }
  await page.screenshot({ path: info.outputPath("exercises.png"), fullPage: true });

  await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
  await page.reload();
  await expect(order).toHaveText([second, third, first]);
  await expect(page.getByLabel(first, { exact: true })).toHaveValue("10");
  await grip(first).dragTo(grip(second));
  await expect(order).toHaveText([first, second, third]);
  await page.locator('input[type="date"]').fill("2026-12-18");
  await expect(order).toHaveText([second, third, first]);
  await grip(third).press("ArrowUp");
  await expect(order).toHaveText([third, second, first]);
  await expect(page.getByLabel(third, { exact: true })).toHaveValue("12");
  await page.getByRole("button", { name: "Сегодня" }).click();
  await expect(order).toHaveText([first, second, third]);
  await page.clock.setFixedTime(new Date("2026-12-20T09:00:00+03:00"));
  await page.reload();
  await expect(order).toHaveText([first, second, third]);
});

test("Упражнения на узком экране, отмена и управление стрелками", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const first = "Приседания с паузой";
  const second = "Отжимания";
  await addExercise(page, first, "15");
  await addExercise(page, second, "8");
  const grip = page.getByRole("button", { name: "Переместить " + first });
  const order = page.locator(".exercise-name");
  await grip.hover();
  await page.mouse.down();
  await page.getByRole("button", { name: "Переместить " + second }).hover();
  await expect(page.locator(".moving")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(order).toHaveText([first, second]);
  await grip.press("ArrowDown");
  await expect(order).toHaveText([second, first]);
  await page.reload();
  await expect(order).toHaveText([second, first]);
  await page.screenshot({ path: info.outputPath("exercises-mobile.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Убрать упражнение" }).first().click();
  await expect(order).toHaveText([first]);
  await expect(page.getByLabel(first, { exact: true })).toHaveValue("15");
});

const done = (page, name) => page.getByRole("button", { name: "Выполнено — " + name, exact: true });
const repeats = (page, name) => page.getByRole("spinbutton", { name, exact: true });
const readBook = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));

const historyHint = (page, name) => page.locator(".exercise")
  .filter({ has: repeats(page, name) }).locator(".previous-reps");

async function loadExerciseHistory(page, history) {
  const data = await readBook(page);
  const base = data.days[data.start];
  for (const [date, names, reps, completed] of history) {
    data.days[date] = { ...base, names, reps, completed };
  }
  data.names = data.days["2026-12-22"].names;
  data.plannedReps = data.days["2026-12-22"].reps;
  await page.clock.setFixedTime(new Date("2026-12-22T09:00:00+03:00"));
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  return data;
}

test("История разминки и своего упражнения не зависит от плана, позиции и регистра", async ({ page }, info) => {
  const warmup = "махи руками круговые";
  const custom = "Тяга резинки к поясу";
  const press = "Пресс";
  const before = await loadExerciseHistory(page, [
    ["2026-12-19", [custom, warmup], { [custom]: "5", [warmup]: "10" }, [warmup, custom]],
    ["2026-12-20", [warmup, custom], { [warmup]: "12", [custom]: "8" }, [custom]],
    ["2026-12-21", [press, warmup], { [press]: "17", [warmup]: "14" }, [press]],
    ["2026-12-22", [press, warmup], { [press]: "20", [warmup]: "30" }, [press, warmup]],
  ]);
  const date = page.locator('input[type="date"]');
  await date.fill("2026-12-21");
  const manual = custom.toUpperCase();
  await addExercise(page, manual, "6");
  await expect(historyHint(page, warmup)).toHaveText("В прошлый раз: 10");
  await expect(historyHint(page, manual)).toHaveText("В прошлый раз: 8");
  await expect(historyHint(page, press)).toHaveCount(0);
  await expect(repeats(page, warmup)).toHaveAccessibleDescription("Повторы В прошлый раз: 10");
  await expect(repeats(page, warmup)).toHaveValue("14");
  await expect(repeats(page, manual)).toHaveValue("6");
  await expect(done(page, manual)).toHaveAttribute("aria-pressed", "false");
  await expect(done(page, press)).toHaveAttribute("aria-pressed", "true");
  const saved = await readBook(page);
  expect(saved).toEqual({
    ...before,
    days: { ...before.days, "2026-12-21": {
      ...before.days["2026-12-21"], names: [press, warmup, manual],
      reps: { [press]: "17", [warmup]: "14", [manual]: "6" },
    } },
  });
  await date.fill("2026-12-20");
  await expect(historyHint(page, custom)).toHaveText("В прошлый раз: 5");
  await date.fill("2026-12-19");
  await expect(page.locator(".previous-reps")).toHaveCount(0);
  await page.reload();
  await expect(historyHint(page, press)).toHaveText("В прошлый раз: 17");
  await date.fill("2026-12-21");
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(page.locator(".exercise-name")).toHaveText([press, warmup, manual]);
  await expect(page.locator(".previous-reps")).toHaveText(["В прошлый раз: 10", "В прошлый раз: 8"]);
  const card = page.locator(".activity");
  expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await card.screenshot({ path: info.outputPath("history-all.png") });
  expect(await readBook(page)).toEqual(saved);
});

test("Регистр названий, отметок и ключей повторов не мешает поиску истории", async ({ page }, info) => {
  const lower = ["приседания", "отжимания", "выпады"];
  const upper = ["Приседания", "Отжимания", "Выпады"];
  const before = await loadExerciseHistory(page, [
    ["2026-12-19", lower, { приседания: "6", отжимания: "40" }, ["приседания"]],
    ["2026-12-20", upper, { Приседания: "11", отжимания: "9", Выпады: "7" },
      ["Приседания", "ОТЖИМАНИЯ", "Выпады"]],
    ["2026-12-21", lower, { приседания: "15", отжимания: "8", выпады: "7" }, ["отжимания"]],
    ["2026-12-22", upper, { Приседания: "10", Отжимания: "12" }, []],
  ]);
  const date = page.locator('input[type="date"]');
  await date.fill("2026-12-21");
  await expect(page.locator(".exercise-name")).toHaveText(lower);
  await expect(historyHint(page, "приседания")).toHaveText("В прошлый раз: 11");
  await expect(historyHint(page, "отжимания")).toHaveText("В прошлый раз: 9");
  await expect(historyHint(page, "выпады")).toHaveText("В прошлый раз: 7");
  await expect(repeats(page, "приседания")).toHaveValue("15");
  await expect(done(page, "приседания")).toHaveAttribute("aria-pressed", "false");
  await expect(done(page, "отжимания")).toHaveAttribute("aria-pressed", "true");
  await page.locator(".activity").screenshot({ path: info.outputPath("history-case.png") });
  await date.fill("2026-12-20");
  await expect(historyHint(page, "Приседания")).toHaveText("В прошлый раз: 6");
  await expect(historyHint(page, "Отжимания")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".exercise-name")).toHaveText(upper);
  await expect(historyHint(page, "Приседания")).toHaveText("В прошлый раз: 11");
  await expect(historyHint(page, "Отжимания")).toHaveText("В прошлый раз: 8");
  await expect(repeats(page, "Приседания")).toHaveValue("10");
  await expect(done(page, "Отжимания")).toHaveAttribute("aria-pressed", "false");
  expect(await readBook(page)).toEqual(before);
});

test("Регистр в истории: точное совпадение важнее, неоднозначные строки не смешиваются", async ({ page }) => {
  const variants = ["приседания", "Приседания", "ПРИСЕДАНИЯ", "Отжимания"];
  const before = await loadExerciseHistory(page, [
    ["2026-12-19", ["Приседания"], { ПРИСЕДАНИЯ: "4" }, ["приседания"]],
    ["2026-12-20", variants, { приседания: "7", Приседания: "11", ПРИСЕДАНИЯ: "99" },
      ["Приседания", "приседания"]],
    ["2026-12-21", ["Отжимания", "отжимания"], { Отжимания: "", отжимания: "30" }, ["Отжимания"]],
    ["2026-12-22", variants, { приседания: "3", Приседания: "8", ПРИСЕДАНИЯ: "10" }, ["приседания"]],
  ]);
  await expect(page.locator(".previous-reps")).toHaveText([
    "В прошлый раз: 7", "В прошлый раз: 11", "В прошлый раз: 4",
  ]);
  await expect(historyHint(page, "Отжимания")).toHaveCount(0);
  await expect(done(page, "приседания")).toHaveAttribute("aria-pressed", "true");
  await expect(done(page, "Приседания")).toHaveAttribute("aria-pressed", "false");
  expect(await readBook(page)).toEqual(before);
});

test("Последнее выполнение по названию и дате, правка истории и неизменный план", async ({ page }, info) => {
  const squat = "Приседания";
  const push = "Отжимания";
  const other = "Выпады";
  const open = (day) => page.locator('input[type="date"]').fill("2026-12-" + day);
  const hint = (name) => historyHint(page, name);
  await page.clock.setFixedTime(new Date("2026-12-20T09:00:00+03:00"));
  await page.reload();
  await page.getByRole("button", { name: "Настройки" }).click();
  await page.getByLabel("Дата начала ведения дневника").fill("2026-12-16");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await addExercise(page, squat, "10");
  await addExercise(page, push, "8");
  await addExercise(page, other, "7");
  await expect(page.locator(".previous-reps")).toHaveCount(0);

  // Заполняем дни в обратном порядке, отдельно отмечая каждое упражнение.
  await open(19);
  await repeats(page, squat).fill("15");
  await repeats(page, push).fill("9");
  await done(page, push).click();
  await repeats(page, other).fill("18");
  await done(page, other).click();
  await open(17);
  await repeats(page, squat).fill("11");
  await done(page, squat).click();
  await repeats(page, push).fill("6");
  await done(page, push).click();
  await expect(page.locator(".previous-reps")).toHaveCount(0);
  await open(16);
  await repeats(page, squat).fill("5");
  await done(page, squat).click();
  await open(20);
  const before = await readBook(page);
  await page.reload();
  await expect(hint(squat)).toHaveText("В прошлый раз: 11");
  await expect(hint(push)).toHaveText("В прошлый раз: 9");
  await expect(hint(other)).toHaveText("В прошлый раз: 18");
  await expect(repeats(page, squat)).toHaveValue("10");
  await expect(repeats(page, push)).toHaveValue("8");
  await expect(done(page, squat)).toHaveAttribute("aria-pressed", "false");
  await expect(repeats(page, squat)).toHaveAccessibleDescription("Повторы В прошлый раз: 11");
  expect(await readBook(page)).toEqual(before);
  await page.locator(".activity").screenshot({ path: info.outputPath("previous-reps.png") });
  await page.getByRole("button", { name: "Переместить " + push }).press("ArrowUp");
  await expect(page.locator(".exercise-name")).toHaveText([push, squat, other]);
  await expect(hint(squat)).toHaveText("В прошлый раз: 11");
  await expect(hint(push)).toHaveText("В прошлый раз: 9");
  await done(page, squat).click();
  await expect(hint(squat)).toHaveText("В прошлый раз: 11");
  await open(19);
  await expect(hint(squat)).toHaveText("В прошлый раз: 11");
  await expect(hint(push)).toHaveText("В прошлый раз: 6");
  await open(17);
  await expect(hint(squat)).toHaveText("В прошлый раз: 5");
  await expect(hint(push)).toHaveCount(0);
  await repeats(page, squat).fill("13");
  await open(20);
  await expect(hint(squat)).toHaveText("В прошлый раз: 13");
  await open(17);
  await done(page, squat).click();
  await open(20);
  await expect(hint(squat)).toHaveText("В прошлый раз: 5");
  await expect(hint(push)).toHaveText("В прошлый раз: 9");
  await expect(repeats(page, squat)).toHaveValue("10");
  await expect(done(page, squat)).toHaveAttribute("aria-pressed", "true");
  await open(16);
  await done(page, squat).click();
  await open(20);
  await expect(hint(squat)).toHaveCount(0);
});

test("Старые записи без отметок, пустые повторы, ноль и узкая карточка", async ({ page }, info) => {
  const data = await readBook(page);
  const squat = "Приседания";
  const push = "Отжимания";
  const other = "Приседания с паузой";
  data.names = [squat, push, other];
  data.start = "2026-12-15";
  const base = { ...data.days["2026-12-18"], names: data.names, reps: { [squat]: "10", [push]: "8" } };
  data.days = {
    "2026-12-15": { ...base, completed: data.names, reps: { [squat]: "11", [push]: "0", [other]: "25" } },
    "2026-12-16": { ...base, completed: [squat, push], reps: { [squat]: "" } },
    "2026-12-17": { ...base, reps: { [squat]: "90", [push]: "40" } },
    "2026-12-18": base,
  };
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  await expect(historyHint(page, squat)).toHaveText("В прошлый раз: 11");
  await expect(historyHint(page, push)).toHaveText("В прошлый раз: 0");
  await expect(historyHint(page, other)).toHaveText("В прошлый раз: 25");
  const card = page.locator(".activity");
  for (const width of [851, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await card.screenshot({ path: info.outputPath("previous-reps-" + width + ".png") });
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const name of [squat, push, other]) {
      const titleField = card.getByText(name, { exact: true });
      if (name !== other) expect(await titleField.evaluate((el) => el.getClientRects().length)).toBe(1);
      const title = await titleField.boundingBox();
      const hint = await historyHint(page, name).boundingBox();
      const toggle = await done(page, name).boundingBox();
      expect(hint.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
      expect(hint.x + hint.width).toBeLessThanOrEqual(toggle.x);
    }
  }
});

test("Выполнение независимо от числа повторов, мышь и клавиатура", async ({ page }, info) => {
  const name = "Приседания";
  await addExercise(page, name, "12");
  await addExercise(page, "Отжимания", "8");
  const activity = page.locator(".activity");
  const toggle = done(page, name);
  const input = repeats(page, name);
  await expect(activity.getByText("Повторы", { exact: true })).toHaveCount(1);
  await expect(input).toHaveAccessibleDescription("Повторы");
  await expect(activity).not.toContainText(/(^|[^а-яё])раз(?![а-яё])/i);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle.locator("svg")).toBeHidden();
  await toggle.click();
  await expect(input).toHaveValue("12");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle.locator("svg")).toBeVisible();
  await expect(activity.getByRole("button", { pressed: true })).toHaveAccessibleName("Выполнено — " + name);
  await input.fill("15");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(done(page, "Отжимания")).toHaveAttribute("aria-pressed", "false");
  await expect(input).toHaveValue("15");
  await activity.screenshot({ path: info.outputPath("completion.png") });
  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(input).toHaveValue("15");
  await input.fill("20");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(input).toHaveValue("20");
});

test("Переносятся только план и порядок, отметки и правки в прошлом остаются на своей дате", async ({ page }) => {
  const first = "Приседания";
  const second = "Выпады";
  const grip = (name) => page.getByRole("button", { name: "Переместить " + name });
  const order = page.locator(".exercise-name");
  await addExercise(page, first, "10");
  await addExercise(page, second, "8");
  await done(page, first).click();
  await grip(first).dragTo(grip(second));
  await page.reload();
  await expect(order).toHaveText([second, first]);
  await expect(done(page, first)).toHaveAttribute("aria-pressed", "true");
  await expect(done(page, second)).toHaveAttribute("aria-pressed", "false");

  await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
  await page.reload();
  await expect(order).toHaveText([second, first]);
  await expect(repeats(page, first)).toHaveValue("10");
  await expect(repeats(page, second)).toHaveValue("8");
  await expect(page.locator('.exercise [aria-pressed="true"]')).toHaveCount(0);
  await done(page, second).click();
  await repeats(page, second).fill("12");
  await page.getByRole("button", { name: "Предыдущий день" }).click();
  await expect(done(page, first)).toHaveAttribute("aria-pressed", "true");
  await expect(done(page, second)).toHaveAttribute("aria-pressed", "false");
  await expect(repeats(page, second)).toHaveValue("8");
  await repeats(page, second).fill("30");
  await done(page, first).click();
  await grip(first).press("ArrowUp");
  await page.getByRole("button", { name: "Сегодня" }).click();
  await expect(order).toHaveText([second, first]);
  await expect(done(page, second)).toHaveAttribute("aria-pressed", "true");
  await expect(repeats(page, second)).toHaveValue("12");
  const days = (await readBook(page)).days;
  await page.clock.setFixedTime(new Date("2026-12-21T09:00:00+03:00"));
  await page.reload();
  await expect(order).toHaveText([second, first]);
  await expect(repeats(page, second)).toHaveValue("12");
  await expect(page.locator('.exercise [aria-pressed="true"]')).toHaveCount(0);
  await done(page, first).click();
  const saved = await readBook(page);
  for (const date of Object.keys(days)) expect(saved.days[date]).toEqual(days[date]);
});

test("Старые повторы не считаются выполненными, удаление не оставляет галочку", async ({ page }) => {
  const legacy = await readBook(page);
  const name = "Планка";
  legacy.names = [name];
  legacy.days[legacy.start].names = [name];
  legacy.days[legacy.start].reps = { [name]: "5" };
  await page.evaluate((data) => localStorage.setItem("quiet-day-v1", JSON.stringify(data)), legacy);
  await page.reload();
  await expect(done(page, name)).toHaveAttribute("aria-pressed", "false");
  await expect(repeats(page, name)).toHaveValue("5");
  await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
  await page.reload();
  await expect(repeats(page, name)).toHaveValue("5");
  await done(page, name).click();
  await page.getByRole("button", { name: "Убрать упражнение" }).click();
  await expect(page.getByText("Повторы", { exact: true })).toHaveCount(0);
  await addExercise(page, name, "7");
  await expect(done(page, name)).toHaveAttribute("aria-pressed", "false");
  expect((await readBook(page)).days[legacy.start]).toEqual(legacy.days[legacy.start]);
});

test.describe("Отметки на телефоне", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 800 } });
  test("Касание, длинные названия и выравнивание колонки", async ({ page }, info) => {
    const name = "Приседания с паузой";
    await addExercise(page, name, "15");
    await addExercise(page, "Выпады", "10");
    await done(page, name).tap();
    await expect(done(page, name)).toHaveAttribute("aria-pressed", "true");
    const activity = page.locator(".activity");
    await activity.screenshot({ path: info.outputPath("completion-mobile.png") });
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      const heading = await activity.getByText("Повторы", { exact: true }).boundingBox();
      const input = await repeats(page, name).boundingBox();
      const mark = await done(page, name).boundingBox();
      expect(Math.abs((heading.x + heading.width / 2) - (input.x + input.width / 2))).toBeLessThan(1);
      expect(mark.x + mark.width).toBeLessThanOrEqual(input.x);
      expect(mark.width).toBeGreaterThanOrEqual(44);
      expect(await activity.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await done(page, name).tap();
    await expect(done(page, name)).toHaveAttribute("aria-pressed", "false");
    await expect(repeats(page, name)).toHaveValue("15");
  });
});

test("Подходы добавляются в компактном списке, редактируются и не переносятся как выполненные на завтра", async ({ page }) => {
  const name = "Отжимания";
  await addExercise(page,name,"20");
  const toggle = page.getByRole("button",{name:"Подходы — "+name,exact:true});
  await expect(toggle).toHaveAttribute("aria-expanded","false");
  await toggle.click();
  await expect(page.getByText("Включить прежние 20 как первый подход")).toBeVisible();
  const panel = page.locator(".approach-panel");
  const count = panel.getByRole("spinbutton");
  await expect(panel.getByRole("checkbox")).not.toBeChecked();
  await panel.getByRole("checkbox").check();
  await count.fill("20");
  await panel.getByRole("button",{name:"Добавить",exact:true}).click();
  await expect(repeats(page,name)).toHaveValue("40");
  await expect(panel.locator("li")).toHaveCount(2);
  await expect(toggle).toHaveText("2 подх.");
  await expect(done(page,name)).toHaveAttribute("aria-pressed","false");
  await done(page,name).click();
  await toggle.click();
  await expect(panel).toHaveCount(0);
  await page.reload();
  await expect(repeats(page,name)).toHaveValue("40");
  await expect(toggle).toHaveText("2 подх.");
  await toggle.click();
  await panel.getByRole("button",{name:name+", изменить подход 2",exact:true}).click();
  await count.fill("15");
  await panel.getByRole("button",{name:"Сохранить",exact:true}).click();
  await expect(repeats(page,name)).toHaveValue("35");
  await count.fill("0");
  await expect(panel.getByRole("button",{name:"Добавить",exact:true})).toBeDisabled();
  await count.fill("12");
  await count.press("Enter");
  await expect(repeats(page,name)).toHaveValue("47");
  await panel.getByRole("button",{name:name+", удалить подход 3",exact:true}).click();
  await expect(repeats(page,name)).toHaveValue("35");
  expect((await readBook(page)).days["2026-12-18"].exerciseSets[name]).toEqual([20,15]);
  for (const width of [1280,390,360,320]) {
    await page.setViewportSize({width,height:800});
    expect(await page.locator(".activity").evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
  await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
  await page.reload();
  await expect(toggle).toHaveText("Подходы");
  await expect(done(page,name)).toHaveAttribute("aria-pressed","false");
  await toggle.click();
  await expect(panel.getByRole("checkbox")).not.toBeChecked();
  await count.fill("10");
  await count.press("Enter");
  await expect(repeats(page,name)).toHaveValue("10");
  expect((await readBook(page)).days["2026-12-19"].exerciseSets[name]).toEqual([10]);
  await page.locator('input[type="date"]').fill("2026-12-18");
  await expect(repeats(page,name)).toHaveValue("35");
  await toggle.click();
  await panel.getByRole("button",{name:name+", удалить подход 1",exact:true}).click();
  await panel.getByRole("button",{name:name+", удалить подход 1",exact:true}).click();
  await expect(repeats(page,name)).toHaveValue("");
  expect((await readBook(page)).days["2026-12-18"].exerciseSets).toBeUndefined();
});

for (const saveFoodFirst of [false, true]) {
  test("Первый подход нового дня не включает вчерашний план" + (saveFoodFirst ? " после сохранения еды" : ""), async ({ page }) => {
    const name = "Отжимания";
    await addExercise(page, name, "35");
    await done(page, name).click();
    await page.clock.setFixedTime(new Date("2026-12-19T09:00:00+03:00"));
    await page.reload();
    await expect(repeats(page, name)).toHaveValue("35");
    await expect(done(page, name)).toHaveAttribute("aria-pressed", "false");
    if (saveFoodFirst) {
      await page.getByRole("button", { name: "Добавить", exact: true }).click();
      await page.getByRole("combobox").fill("100 г яблоко");
      await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    }
    const toggle = page.getByRole("button", { name: "Подходы — " + name, exact: true });
    await toggle.click();
    const panel = page.locator(".approach-panel");
    const count = panel.getByRole("spinbutton");
    await expect(panel.getByRole("checkbox")).not.toBeChecked();
    await expect(repeats(page, name)).toHaveValue("35");
    await count.fill("10");
    await count.press("Enter");
    await expect(repeats(page, name)).toHaveValue("10");
    expect((await readBook(page)).days["2026-12-19"].exerciseSets[name]).toEqual([10]);
    expect((await readBook(page)).days["2026-12-18"].reps[name]).toBe("35");
  });
}
