const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const button = (page, name) => page.getByRole("button", { name, exact: true });
const rows = (page) => page.locator(".food-entry");
const sources = (page) => page.locator(".macro-source .food-entry > span:first-child");
const amounts = (page) => page.locator(".macro-amount");
const book = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("quiet-day-v1")));
const fat = (page) => page.getByRole("button", { name: /^Жиры / });

async function rowStyles(page) {
  return rows(page).evaluateAll((entries) => entries.map((entry) => {
    const kcal = getComputedStyle(entry.querySelector(".end"));
    const grams = entry.querySelector(".macro-amount");
    return {
      kcalColor: kcal.color,
      kcalWeight: Number(kcal.fontWeight),
      gramsColor: grams && getComputedStyle(grams).color,
      portionColor: getComputedStyle(entry.querySelector("small")).color,
    };
  }));
}

async function seed(page, food) {
  const data = await book(page);
  data.days["2026-12-20"] = { ...data.days[data.start], food };
  data.products = [{ name: "Яйцо", unit: "pieces", pieceWeight: 70, v: [170, 15, 25, 1] }];
  await page.evaluate((b) => localStorage.setItem("quiet-day-v1", JSON.stringify(b)), data);
  await page.reload();
  return data;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-20T10:00:00+03:00"));
  await page.goto(pathToFileURL(resolve(__dirname, "../Diary.html")).href);
  await page.getByLabel("Дата начала ведения дневника").fill("2026-12-19");
  await page.getByLabel("Начальный вес, кг").fill("130");
  await page.getByLabel("Желаемый вес, кг").fill("100");
  await page.getByLabel("Цель в день, ккал").fill("2000");
  await button(page, "Открыть дневник").click();
});

test("Источники БЖУ за порцию, клавиатура, смена дня, узкий экран", async ({ page }, info) => {
  const names = ["Яйцо", "Творог", "Орехи", "Кефир", "Лосось", "Салат с авокадо", "Яблоко"];
  const food = [
    { name: names[0], pieces: 2, pieceWeight: 50, g: 100, v: [155, 13, 11, 1] },
    { name: names[1], g: 200, v: [150, 15, 8.5, 2] },
    { name: names[2], g: 50, v: [620, 17, 58, 14] },
    { name: names[3], g: 150, v: [50, 3, 2, 4] },
    { name: names[4], g: 100, v: [200, 22, 13, 0] },
    { name: names[5], g: 200, v: [115, 2, 7, 11] },
    { name: names[6], g: 100, v: [52, 0.3, 0, 14] },
  ];
  const before = await seed(page, food);
  const selected = page.locator(".macros [aria-pressed=true]");
  await expect(selected).toHaveCount(0);
  await expect(amounts(page)).toHaveCount(0);
  const normal = await rowStyles(page);
  const checkHighlight = async (indices) => {
    const ink = await selected.evaluate((el) => getComputedStyle(el).color);
    const styles = await rowStyles(page);
    for (const [i, style] of styles.entries()) {
      expect(style.portionColor).toBe(normal[i].portionColor);
      if (indices.includes(i)) {
        expect(style.gramsColor).toBe(ink);
        expect(style.kcalColor).toBe(style.gramsColor);
        expect(style.kcalWeight).toBe(700);
      } else {
        expect(style.gramsColor).toBe(normal[i].kcalColor);
        expect(style.kcalColor).toBe("rgb(96, 115, 103)");
        expect(style.kcalWeight).toBe(normal[i].kcalWeight);
      }
    }
    await expect(page.locator(".macro-source .food-entry .end")).toHaveText(indices.map(
      (i) => Math.round(food[i].g * food[i].v[0] / 100) + " ккал"));
  };
  await expect(fat(page)).toHaveAccessibleName("Жиры 87 г");
  await fat(page).press("Space");
  await expect(selected).toHaveCount(1);
  await expect(fat(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".food-entry > span:first-child")).toHaveText(names);
  await expect(sources(page)).toHaveText(["Творог", "Орехи", "Салат с авокадо"]);
  await checkHighlight([1, 2, 5]);
  await expect(amounts(page)).toHaveText([11, 17, 29, 3, 13, 14, 0].map((n) => new RegExp(n + " г$")));
  const card = page.locator(".nutrition");
  await card.screenshot({ path: info.outputPath("fats.png") });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await checkHighlight([1, 2, 5]);
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await card.screenshot({ path: info.outputPath("fats-" + width + ".png") });
  }
  await page.getByRole("button", { name: /^Белки / }).press("Enter");
  await expect(selected).toHaveCount(1);
  await expect(sources(page)).toHaveText(["Яйцо", "Творог", "Лосось"]);
  await checkHighlight([0, 1, 4]);
  const carbs = page.getByRole("button", { name: /^Углеводы / });
  await carbs.click();
  await expect(sources(page)).toHaveText(["Орехи", "Салат с авокадо", "Яблоко"]);
  await checkHighlight([2, 5, 6]);
  await carbs.click();
  await expect(amounts(page)).toHaveCount(0);
  expect(await rowStyles(page)).toEqual(normal);
  await fat(page).click();
  await button(page, "Предыдущий день").click();
  await expect(selected).toHaveCount(0);
  await button(page, "Сегодня").click();
  await expect(selected).toHaveCount(0);
  expect(await rowStyles(page)).toEqual(normal);
  await fat(page).click();
  await page.reload();
  await expect(selected).toHaveCount(0);
  expect(await book(page)).toEqual(before);
});

const portions = (values) => values.map((n, i) => ({
  name: "Продукт " + (i + 1), g: 100, v: [500, 0, n, 0],
}));

test("Размер калорий совпадает с граммами только у главных источников БЖУ", async ({ page }) => {
  await seed(page, [
    { name: "Порция 1", g: 100, v: [231, 15, 2, 1] },
    { name: "Порция 2", g: 100, v: [210, 1, 25, 2] },
    { name: "Порция 3", g: 100, v: [160, 1, 1, 30] },
  ]);
  const sizes = () => rows(page).evaluateAll((entries) => entries.map((entry) => {
    const grams = entry.querySelector(".macro-amount");
    return {
      base: getComputedStyle(entry).fontSize,
      weight: getComputedStyle(entry.querySelector("small")).fontSize,
      kcal: getComputedStyle(entry.querySelector(".end")).fontSize,
      grams: grams && getComputedStyle(grams).fontSize,
    };
  }));
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const normal = await sizes();
    for (const [index, title] of ["Белки", "Жиры", "Углеводы"].entries()) {
      const toggle = page.getByRole("button", { name: new RegExp("^" + title + " ") });
      await toggle.click();
      await expect(sources(page)).toHaveText(["Порция " + (index + 1)]);
      for (const [i, size] of (await sizes()).entries()) {
        expect(size.weight).toBe(normal[i].weight);
        expect(size.grams).toBe(normal[i].base);
        if (i === index) expect(size.kcal).toBe(size.grams);
        else expect(parseFloat(size.kcal)).toBeCloseTo(parseFloat(size.base) * 0.9, 2);
      }
      await toggle.click();
      expect(await sizes()).toEqual(normal);
    }
  }
});

test("Порог по точным данным, равенство, неизвестный состав и нулевой итог", async ({ page }) => {
  await seed(page, [...portions([50, 5, 1, 0]), { name: "Неизвестный", g: 90, v: [] },
    { name: "Без состава", g: 100 }]);
  await fat(page).click();
  await expect(sources(page)).toHaveText(["Продукт 1"]);
  await expect(amounts(page).nth(3)).toContainText("0 г");
  await expect(amounts(page).nth(4)).toContainText("—");
  await expect(amounts(page).nth(5)).toContainText("—");
  await page.getByRole("button", { name: /^Белки / }).click();
  await expect(sources(page)).toHaveCount(0);
  await seed(page, portions([1.001, 1.002, 1.002, 1.002, 1.002]));
  await fat(page).click();
  await expect(sources(page)).toHaveText(["Продукт 2", "Продукт 3", "Продукт 4"]);
  await seed(page, portions([8.01, 1, 0.99]));
  await fat(page).click();
  await expect(sources(page)).toHaveText(["Продукт 1", "Продукт 2"]);
});

test("Пересчёт источников при правке порции, КБЖУ карточки и удалении", async ({ page }) => {
  await seed(page, portions([50, 5, 1]));
  await fat(page).click();
  await rows(page).first().click();
  await page.getByLabel("Вес порции Продукт 1").fill("4");
  await button(page, "Сохранить изменения").click();
  await expect(sources(page)).toHaveText(["Продукт 1", "Продукт 2", "Продукт 3"]);
  await expect(amounts(page).first()).toContainText("2 г");
  await rows(page).nth(1).click();
  await button(page, "Редактировать продукт").click();
  await page.getByLabel("Жиры", { exact: true }).fill("40");
  await button(page, "Сохранить продукт").click();
  await button(page, "Закрыть без сохранения").click();
  await expect(sources(page)).toHaveText(["Продукт 2"]);
  await expect(amounts(page).nth(1)).toContainText("40 г");
  await button(page, "Убрать").nth(1).click();
  await expect(sources(page)).toHaveText(["Продукт 1", "Продукт 3"]);
});
