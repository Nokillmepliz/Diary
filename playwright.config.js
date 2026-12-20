const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests",
  reporter: "list",
  use: {
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    viewport: { width: 1280, height: 900 },
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        channel: "chromium",
        // Разные языки Chromium и Chrome проверяют оба десятичных разделителя.
        locale: "en-US",
        launchOptions: { args: ["--lang=en-US"] },
      },
    },
    {
      name: "chrome",
      use: {
        browserName: "chromium",
        channel: "chrome",
        launchOptions: { args: ["--lang=ru-RU"] },
      },
    },
    { name: "firefox", use: { browserName: "firefox" } },
  ],
});
