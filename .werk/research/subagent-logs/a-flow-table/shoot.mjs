import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
// Run from the repository root, with the fixture server on port 4751.
const { chromium } = createRequire(join(process.cwd(), 'package.json'))('playwright')
const here = dirname(fileURLToPath(import.meta.url))
const data = JSON.parse(readFileSync('/tmp/sa-probe/data/runs.json', 'utf8'))
const keep = process.argv.includes('--open')
const browser = await chromium.launch({ headless: !keep })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto('http://localhost:4751/flow')
await page.waitForSelector('.flow-tiles')
await page.evaluate((d) => { window.__RUNS = d }, data)
await page.addStyleTag({ path: join(here, 'mockup.css') })
await page.addScriptTag({ path: join(here, 'mockup.js') })
await page.waitForTimeout(500)
await page.screenshot({ path: join(here, 'list.png') })
await page.click(`[data-run="${data.logRunId}"]`)
await page.waitForTimeout(300)
await page.screenshot({ path: join(here, 'log.png') })
if (keep) await page.waitForEvent('close', { timeout: 0 })
await browser.close()
