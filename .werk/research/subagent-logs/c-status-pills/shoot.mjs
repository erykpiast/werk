// First, in the repo: WERK_E2E_PORT=4753 bun e2e/serve-fixture.ts
// Then, from the repo: node <this folder>/shoot.mjs          screenshots
//                      node <this folder>/shoot.mjs --open   a browser window to click in
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const { chromium } = createRequire(join(process.cwd(), 'package.json'))('@playwright/test')
const here = dirname(fileURLToPath(import.meta.url))
const data = JSON.parse(readFileSync('/tmp/sa-probe/data/runs.json', 'utf8'))
const open = process.argv.includes('--open')
const browser = await chromium.launch({ headless: !open })
async function load(n) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.route('https://esm.sh/**', (r) => r.abort())
  await page.goto('http://localhost:4753/map/what')
  await page.locator('#tab-pinned .tab-chip.assistant').click()
  if (n === 4) {
    await page.locator('#chat-input').fill('compare two board layouts [fake:topic]')
    await page.locator('#chat-input').press('Enter')
    await page.waitForTimeout(4000)
  }
  await page.evaluate(([d, k]) => { window.__sa = d; window.__saRunning = k }, [data, n])
  await page.addStyleTag({ path: join(here, 'mockup.css') })
  await page.addScriptTag({ path: join(here, 'mockup.js') })
  await page.waitForTimeout(300)
  return page
}
const page = await load(4)
if (open) await new Promise((r) => browser.on('disconnected', r))
else {
  const shot = (p, n) => p.screenshot({ path: join(here, n) })
  await shot(page, 'pills.png')
  await page.locator('.sa-pill', { hasText: 'simulate' }).click()
  await page.waitForTimeout(400)
  await shot(page, 'log.png')
  await page.locator('.sa-pill.all').click()
  await page.locator('.sa-find').fill('merge')
  await page.waitForTimeout(400)
  await shot(page, 'list.png')
  await page.locator('.sa-x').click()
  await page.waitForTimeout(400)
  console.log('open after close:', await page.locator('.sa-sheet.open').count())
  await shot(await load(9), 'pills-overflow.png')
  await browser.close()
}
