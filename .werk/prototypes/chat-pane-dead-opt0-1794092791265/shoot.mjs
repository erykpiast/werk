import { createRequire } from "node:module";
const require = createRequire("/Users/eryk.napierala/Projects/werk-v0/node_modules/");
const { chromium } = require("playwright");
const dir = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
for (const [name, q] of [["light", "theme=light"], ["dark", "theme=dark"], ["light-open", "theme=light&open=1"], ["dark-open", "theme=dark&open=1"]]) {
  await page.goto(`file://${dir}/index.html?${q}`);
  await page.screenshot({ path: `${dir}/${name}.png` });
}
await browser.close();
