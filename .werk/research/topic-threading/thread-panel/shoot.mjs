import { chromium } from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs'
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' })
p.on('pageerror', (e) => console.log('ERR', e.message))
for (const f of ['entry', 'thread']) {
  await p.goto(new URL(f + '.html', import.meta.url).href)
  await p.screenshot({ path: new URL(f + '.png', import.meta.url).pathname })
}
await b.close()
