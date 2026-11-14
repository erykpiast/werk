import { chromium } from '/Users/eryk.napierala/.npm/_npx/705bc6b22212b352/node_modules/playwright/index.mjs'
const dir = process.argv[2]
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1400, height: 900 } })
p.on('pageerror', e => console.log('PAGEERROR', e.message))
p.on('console', m => console.log('console', m.text()))
await p.goto('file://' + dir + '/index.html')
await p.waitForTimeout(400)
console.log('world', JSON.stringify(await p.evaluate(() => window.__world())))
await p.screenshot({ path: dir + '/shot.png' })
await p.evaluate(() => window.__fit(window.__fitScale() * 1.5))
await p.waitForTimeout(300)
await p.screenshot({ path: dir + '/shot-out.png' })
for (const id of process.argv.slice(3)) {
  await p.evaluate(i => { window.__fit(0.85); location.hash = '#' + i }, id); await p.waitForTimeout(800)
  await p.screenshot({ path: dir + '/x-' + id.replace(/[^a-z0-9-]/gi, '_') + '.png' })
}
await b.close()
