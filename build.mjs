import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { themeBootstrap } from "./theme.mjs";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const favicon = "data:image/svg+xml," + encodeURIComponent(readFileSync("favicon.svg", "utf8"));
const js = (
  await build({
    entryPoints: ["app.tsx"],
    bundle: true,
    loader: { ".webp": "dataurl" },
    minify: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  })
).outputFiles[0].text;
writeFileSync(
  "Diary.html",
  '<!doctype html><html lang="ru"><meta charset=utf-8><meta name="viewport" content="width=device-width, initial-scale=1"><title>Тихий день · Дневник</title><link rel="icon" type="image/svg+xml" href="' + favicon + '"><script>' +
    themeBootstrap +
    '</script><style>' +
    readFileSync("style.css") +
    '</style><div id="root"></div><script>' +
    js.replaceAll("</script", "<\\/script") +
    "</script></html>",
);
writeFileSync("sw.js", readFileSync("service-worker.source.js", "utf8").replace("__QUIET_DAY_VERSION__", version));
