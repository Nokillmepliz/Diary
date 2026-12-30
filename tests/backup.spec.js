const { test, expect } = require("@playwright/test");
const { readFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const url = process.env.QUIET_DAY_URL || pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const key = "quiet-day-v1";
const recovery = "quiet-day-before-import";
const fixed = new Date("2026-12-20T13:00:00+03:00");
const start = "2026-12-10";
const firstDate = "2026-12-19";
const secondDate = "2026-12-20";
const portion = { name: "Творог 5%", g: 180, meal: "breakfast", productId: "catalog:творог 5%", v: [121, 17, 5, 2] };
const day = () => ({
  food: [{ ...portion, id: "p1" }, { ...portion, id: "p2" }, { name: "Неизвестный", g: 90, v: [] }],
  weight: "127,5", steps: "6500", note: "Проверка экспорта",
  names: ["Приседания"], reps: { "Приседания": "12" }, completed: ["Приседания"],
});
const sample = () => ({
  start, initial: "130", target: "100", kcal: "2000", goal: "7000",
  names: ["Приседания"], plannedReps: { "Приседания": "13" },
  days: { [firstDate]: day() },
  products: [{ name: "Творог 5%", id: "catalog:творог 5%", v: [121, 17, 5, 2], unit: "pieces", pieceWeight: 180 }],
});
const envelope = (book, version = 1) => ({ format: "quiet-day-backup", version, book });
const raw = (page, k = key) => page.evaluate((k) => localStorage.getItem(k), k);
const saved = async (page, k) => JSON.parse(await raw(page, k));
const btn = (page, name) => page.getByRole("button", { name, exact: true });

async function open(page, book) {
  await page.clock.setFixedTime(fixed);
  await page.goto(url);
  if (book) {
    await page.evaluate(([k, value]) => localStorage.setItem(k, JSON.stringify(value)), [key, book]);
    await page.reload();
    await btn(page, "Настройки").click();
  }
  await btn(page, "Резервная копия").click();
  await expect(page.getByRole("dialog", { name: "Резервная копия" })).toBeVisible();
}

async function choose(page, value) {
  await page.getByLabel("Выбрать файл для восстановления").setInputFiles({
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(typeof value === "string" ? value : JSON.stringify(value)),
  });
}

test("экспорт и перенос полного дневника в чистый профиль", async ({ page, browser }) => {
  const book = sample();
  await open(page, book);
  const original = await raw(page);
  const download = page.waitForEvent("download");
  await btn(page, "Скачать дневник (JSON)").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^quiet-day-.*\.json$/);
  const data = await readFile(await file.path(), "utf8");
  expect(JSON.parse(data)).toMatchObject(envelope(book));
  expect(await raw(page)).toBe(original);

  const clean = await browser.newContext();
  try {
    const target = await clean.newPage();
    await open(target);
    await choose(target, data);
    await expect(target.getByText("Дней: 1 · Порций: 3 · Карточек продуктов: 1")).toBeVisible();
    expect(await raw(target)).toBeNull();
    await btn(target, "Восстановить дневник").click();
    expect(await saved(target)).toEqual(book);
    await target.reload();
    expect(await saved(target)).toEqual(book);
    await target.locator(".hero-date input").fill(firstDate);
    await expect(target.getByText("Творог 5%", { exact: true })).toHaveCount(2);
    await expect(target.getByPlaceholder("Что запомнилось сегодня?")).toHaveValue("Проверка экспорта");
  } finally { await clean.close(); }
});

test("старый JSON без плановых повторов, отмена и неподдерживаемый файл", async ({ page }) => {
  await open(page);
  const legacy = sample();
  delete legacy.plannedReps;
  delete legacy.days[firstDate].completed;
  delete legacy.days[firstDate].food[0].id;
  delete legacy.days[firstDate].food[0].meal;
  await choose(page, "{");
  await expect(page.getByRole("alert")).toContainText("Не удалось прочитать JSON");
  await choose(page, envelope(legacy, 99));
  await expect(page.getByRole("alert")).toContainText("версия файла не поддерживается");
  await choose(page, { ...legacy, days: { "2026-02-31": day() } });
  await expect(page.getByRole("alert")).toContainText("повреждены");
  await choose(page, legacy);
  await expect(btn(page, "Восстановить дневник")).toBeVisible();
  await btn(page, "Отменить импорт").click();
  expect(await raw(page)).toBeNull();
  await choose(page, legacy);
  await btn(page, "Восстановить дневник").click();
  expect(await saved(page)).toEqual(legacy);
  await page.reload();
  await expect(btn(page, "Открыть дневник")).toHaveCount(0);
});

test("безопасное объединение сохраняет одинаковые порции и локальные настройки", async ({ page }) => {
  const book = sample();
  await open(page, book);
  const incoming = sample();
  incoming.kcal = "2300";
  incoming.days[secondDate] = day();
  incoming.products.push({ name: "Своя котлета", v: [200, 15, 10, 4] });
  await choose(page, envelope(incoming));
  await btn(page, "Безопасно объединить").click();
  const result = await saved(page);
  expect(result.kcal).toBe("2000");
  expect(result.days).toEqual(incoming.days);
  expect(result.products).toEqual(incoming.products);
  expect((await saved(page, recovery)).book).toEqual(book);
  await btn(page, "Настройки").click();
  await btn(page, "Резервная копия").click();
  await choose(page, envelope(incoming));
  await expect(btn(page, "Безопасно объединить")).toBeDisabled();
});

test("расхождения не объединяются, замена явно подтверждается и оставляет копию", async ({ page }) => {
  const book = sample();
  await open(page, book);
  const incoming = sample();
  incoming.days[firstDate].note = "Другая запись";
  incoming.products[0].v[0] = 125;
  await choose(page, envelope(incoming));
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("Есть расхождения");
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(firstDate);
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("Творог 5%");
  await expect(btn(page, "Безопасно объединить")).toBeDisabled();
  await btn(page, "Заменить дневник…").click();
  await btn(page, "Назад").click();
  expect(await saved(page)).toEqual(book);
  expect(await raw(page, recovery)).toBeNull();
  await btn(page, "Заменить дневник…").click();
  await btn(page, "Подтвердить замену").click();
  expect(await saved(page)).toEqual(incoming);
  expect((await saved(page, recovery)).book).toEqual(book);
});

for (const failingKey of [key, recovery]) {
  test("ошибка записи " + failingKey + " не меняет исходный дневник", async ({ page }) => {
    const book = sample();
    await open(page, book);
    await page.evaluate((failingKey) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === failingKey) throw new DOMException("Test quota", "QuotaExceededError");
        return set.call(this, k, v);
      };
    }, failingKey);
    await choose(page, envelope({ ...sample(), days: {} }));
    await btn(page, "Заменить дневник…").click();
    await btn(page, "Подтвердить замену").click();
    await expect(page.getByRole("alert")).toContainText("Исходный дневник не изменён");
    expect(await saved(page)).toEqual(book);
    await page.reload();
    expect(await saved(page)).toEqual(book);
  });
}

test("устаревший предпросмотр не затирает изменения другой вкладки", async ({ page }) => {
  const book = sample();
  await open(page, book);
  await choose(page, envelope({ ...sample(), days: {} }));
  await btn(page, "Заменить дневник…").click();
  const updated = { ...book, goal: "7100" };
  await page.evaluate(([k, value]) => localStorage.setItem(k, JSON.stringify(value)), [key, updated]);
  await btn(page, "Подтвердить замену").click();
  await expect(page.getByRole("alert")).toContainText("изменился в другой вкладке");
  expect(await saved(page)).toEqual(updated);
});


test("предпросмотр умещается на телефоне и закрывается с клавиатуры", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, sample());
  const incoming = sample();
  incoming.products.push({ name: "Длинное название нового продукта ".repeat(8), v: [1, 0, 0, 0] });
  await choose(page, envelope(incoming));
  const dialog = page.getByRole("dialog", { name: "Резервная копия" });
  await expect(btn(page, "Безопасно объединить")).toBeEnabled();
  expect(await dialog.locator("form").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await saved(page)).toEqual(sample());
});

test("Резервная копия сохраняет подходы и отклоняет некорректную разбивку", async ({ page }) => {
  const b = sample();
  b.days[firstDate].exerciseSets = {"Приседания":[5,7]};
  await open(page);
  const broken = JSON.parse(JSON.stringify(b));
  broken.days[firstDate].exerciseSets["Приседания"]=[5,-7];
  await choose(page,envelope(broken));
  await expect(page.getByRole("alert")).toContainText("повреждены");
  await choose(page,envelope(b));
  await btn(page,"Восстановить дневник").click();
  expect(await saved(page)).toEqual(b);
  await page.reload();
  await page.locator(".hero-date input").fill(firstDate);
  await expect(page.getByLabel("Приседания",{exact:true})).toHaveValue("12");
  await expect(btn(page,"Подходы — Приседания")).toHaveText("2 подх.");
});
