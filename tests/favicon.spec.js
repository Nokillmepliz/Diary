const { test, expect } = require("@playwright/test");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

test("Фирменный значок вкладки встроен в автономный дневник", async ({ page }) => {
  await page.goto(pathToFileURL(resolve(__dirname, "../Diary.html")).href);
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute("type", "image/svg+xml");
  const source = await icon.getAttribute("href");
  expect(source).toMatch(/^data:image\/svg\+xml,/);
  expect(await page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, source)).toEqual([32, 32]);
  await expect(page.locator("footer")).toContainText(require("../package.json").version);
});
