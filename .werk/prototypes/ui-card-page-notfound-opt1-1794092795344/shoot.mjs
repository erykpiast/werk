import { createRequire } from "node:module";
const require = createRequire("/Users/eryk.napierala/Projects/werk-v0/package.json");
const { chromium } = require("playwright");
const dir = process.argv[2];
const browser = await chromium.launch();
for (const [scheme, hash, name] of [["light","","light"],["dark","","dark"],["light","#unknown","light-unknown"],["dark","#unknown","dark-unknown"]]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  await page.goto(`file://${dir}/index.html${hash}`);
  await page.screenshot({ path: `${dir}/${name}.png` });
  await page.close();
}
await browser.close();
