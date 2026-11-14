import { chromium } from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs';
const dir = new URL('.', import.meta.url).pathname;
const url = 'file://' + dir + 'index.html';
const b = await chromium.launch();
for (const theme of ['light', 'dark']) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await p.goto(`${url}?theme=${theme}`);
  await p.screenshot({ path: `${dir}${theme}.png` });
  const p2 = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await p2.goto(`${url}?theme=${theme}`);
  const t = await p2.locator('.toolbar').boundingBox();
  await p2.screenshot({ path: `${dir}bar-${theme}.png`, clip: { x: 1040, y: t.y, width: 400, height: 900 - t.y } });
  const o = await p2.evaluate(() => { const e = document.querySelector('.toolbar'); return [e.scrollWidth, e.clientWidth]; });
  console.log(theme, 'toolbar scroll/client', o);
}
await b.close();
