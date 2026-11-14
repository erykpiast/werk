import { chromium } from '/Users/eryk.napierala/.npm/_npx/705bc6b22212b352/node_modules/playwright/index.mjs'
const dir = process.argv[2]
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1400, height: 900 } })
p.on('pageerror', e => console.log('PAGEERROR', e.message))
await p.goto('file://' + dir + '/index.html')
await p.waitForTimeout(400)
console.log(await p.evaluate(() => ({ W: __canvas.W, H: __canvas.H })))
await p.screenshot({ path: dir + '/shot.png' })
// Zoom out until the far side of the tree reaches the viewport edge, with map-links still centred.
await p.evaluate(() => { const c = __canvas.center('map-links'); __canvas.zoomTo(680 / Math.max(c.x, __canvas.W - c.x) * 1.15, false) })
await p.waitForTimeout(300)
await p.screenshot({ path: dir + '/shot-out.png' })
await b.close()
