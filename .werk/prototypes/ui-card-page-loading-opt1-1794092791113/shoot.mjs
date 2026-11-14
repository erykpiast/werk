import { createRequire } from "node:module";
const require = createRequire("/Users/eryk.napierala/Projects/werk-v0/package.json");
const { chromium } = require("playwright");
const dir = process.argv[2];
const browser = await chromium.launch();
for (const scheme of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  await page.goto(`file://${dir}/index.html`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${dir}/${scheme}.png` });
  await page.close();
}
await browser.close();
