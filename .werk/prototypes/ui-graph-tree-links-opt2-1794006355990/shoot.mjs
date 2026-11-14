import { chromium } from '/Users/eryk.napierala/.npm/_npx/705bc6b22212b352/node_modules/playwright/index.mjs'
const D = process.argv[2]
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1400, height: 900 } })
const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && errs.push(m.text()))
await p.goto('file://' + D + '/index.html'); await p.waitForTimeout(500)
await p.screenshot({ path: D + '/shot.png' })
await p.evaluate(() => go('map-links')); await p.waitForTimeout(600)
await p.screenshot({ path: D + '/shot2.png' })
const b2 = await p.$('.badge'); if (b2) { await b2.click(); await p.waitForTimeout(200); await p.screenshot({ path: D + '/shot3-badge.png' }) }
console.log('errors:', errs)
await b.close()
