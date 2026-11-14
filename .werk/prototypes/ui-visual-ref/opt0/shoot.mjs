import { chromium } from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const dir = path.dirname(fileURLToPath(import.meta.url))
const url = pathToFileURL(path.join(dir, 'index.html')).href
const browser = await chromium.launch()
for (const theme of ['light', 'dark']) {
  const p1 = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await p1.goto(`${url}?theme=${theme}`)
  await p1.screenshot({ path: path.join(dir, `${theme}.png`) })
  await p1.close()
  const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  await p2.goto(`${url}?theme=${theme}`)
  const bar = await p2.locator('.chatbar').boundingBox()
  await p2.screenshot({ path: path.join(dir, `bar-${theme}.png`), clip: { x: 1040, y: bar.y, width: 400, height: 900 - bar.y } })
  await p2.close()
}
await browser.close()
