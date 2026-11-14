import { chromium } from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const url = pathToFileURL(join(dir, 'index.html')).href;
const browser = await chromium.launch();

for (const theme of ['light', 'dark']) {
  const p1 = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await p1.goto(`${url}?theme=${theme}`);
  await p1.screenshot({ path: join(dir, `${theme}.png`) });
  await p1.close();

  const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await p2.goto(`${url}?theme=${theme}`);
  const bar = await p2.locator('.cbar').boundingBox();
  const chat = await p2.locator('.chat').boundingBox();
  await p2.screenshot({
    path: join(dir, `bar-${theme}.png`),
    clip: { x: chat.x, y: bar.y, width: chat.width, height: chat.y + chat.height - bar.y },
  });
  await p2.close();
}
await browser.close();
