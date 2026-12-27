// Usage, from the repository root: bun .context/doc-viewer-kit/shoot.mjs <design dir>
// Writes entry.png (as opened) and read.png (#read: a document open with a selection chip), 1440x900.
import { createRequire } from 'node:module'
import { join } from 'node:path'
const { chromium } = createRequire(join(process.cwd(), 'package.json'))('playwright')
const dir = process.argv[2]
const browser = await chromium.launch()
for (const [name, hash] of [['entry', ''], ['read', '#read']]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.goto('file://' + join(dir, 'mock.html') + hash)
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(dir, name + '.png') })
  await page.close()
}
await browser.close()
console.log('ok')
