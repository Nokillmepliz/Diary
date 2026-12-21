const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { version } = require("../package.json");

const url = process.env.QUIET_DAY_URL || pathToFileURL(resolve(__dirname, "../Diary.html")).href;
const key = "quiet-day-theme";
const bookKey = "quiet-day-v1";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const opening = { start: "2026-12-19", initial: "130", target: "105", kcal: "1900", goal: "7000",
  names: [], plannedReps: {}, days: {}, products: [] };

async function open(page) {
  await page.clock.setFixedTime(new Date("2026-12-21T12:00:00+03:00"));
  await page.goto(url);
  await page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)), [bookKey, opening]);
  await page.reload();
}

test("светлая тема по умолчанию даже при тёмной системной настройке", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(246, 245, 239)");
  await expect(page.locator(".hero .hero-night")).toBeHidden();
  await expect(page.locator(".hero .hero-day").first()).toBeVisible();
  await expect(page.locator("footer")).toContainText(version);
  await button(page, "Настройки").click();
  await expect(button(page, "Светлая")).toHaveAttribute("aria-pressed", "true");
});

test("выбор темы вступает в силу сразу и не меняет записи или черновик целей", async ({ page }) => {
  await open(page);
  const original = await page.evaluate(key => localStorage.getItem(key), bookKey);
  await button(page, "Настройки").click();
  const goal = page.getByText("Цель в день, ккал", { exact: true }).locator("input");
  await goal.fill("2100");
  await button(page, "Тёмная").click();
  await expect(page.locator(".shade form")).toBeVisible();
  await expect(goal).toHaveValue("2100");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(23, 25, 29)");
  await expect(page.locator(".shade form")).toHaveCSS("background-color", "rgb(33, 36, 42)");
  await expect(page.locator(".hero .hero-night")).toBeVisible();
  await expect(page.locator(".hero .hero-day").first()).toBeHidden();
  await expect(button(page, "Тёмная")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(key => localStorage.getItem(key), bookKey)).toBe(original);
  await button(page, "Настройки").click();
  await expect(goal).toHaveValue("1900");
  await button(page, "Светлая").click();
  await page.reload();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(246, 245, 239)");
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe("light");
});

test("поиск, новый рецепт и резервная копия используют тёмные поверхности", async ({ page }) => {
  await open(page);
  await page.evaluate(key => localStorage.setItem(key, "dark"), key);
  await page.reload();
  await button(page, "Добавить").click();
  await expect(page.locator(".shade form")).toHaveCSS("background-color", "rgb(33, 36, 42)");
  await button(page, "Новое блюдо").click();
  await expect(page.locator(".shade form")).toHaveCSS("background-color", "rgb(33, 36, 42)");
  await page.reload();
  await button(page, "Настройки").click();
  await button(page, "Резервная копия").click();
  await expect(page.getByRole("dialog", { name: "Резервная копия" }).locator("form")).toHaveCSS("background-color", "rgb(33, 36, 42)");
});
