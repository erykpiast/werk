import { chromium } from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs'
const d = import.meta.dir, br = await chromium.launch()
const shots = [['plan', 'plan', true], ['plan/group/plan.bodies', 'drawer-group', false], ['plan/session/body-writer-1', 'drawer-session', false], ['plan/test/55.1', 'drawer-test', false], ['ticket/55', 'ticket', true], ['ticket/55/test/55.3', 'ticket-test', false], ['plan/session/ticket-reviewer', 'drawer-review', false], ['plan/plan', 'plan-sessions', true]]
const p = await br.newPage({ viewport: { width: 1600, height: 1000 } })
const errs = []
p.on('pageerror', (e) => errs.push(e.message))
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
for (const [h, f, full] of shots) {
  await p.goto('about:blank'); await p.goto(`file://${d}/index.html#${h}`); await p.waitForTimeout(250)
  await p.screenshot({ path: `${d}/${f}.png`, fullPage: full })
  const r = await p.evaluate(() => ({ w: document.documentElement.scrollWidth, cut: [...document.querySelectorAll('.row b,.nh')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent) }))
  console.log(h, JSON.stringify(r))
}
// Real clicks: map row, group row, session row, list row, grid dot, tile, close.
await p.goto('about:blank'); await p.goto(`file://${d}/index.html#plan`); await p.waitForTimeout(250)
const title = (s) => p.locator(s + ' h2').innerText()
const seen = async (what, s) => console.log(what, '->', await title(s))
await p.click('[data-step="plan.spec"]'); await seen('spec row', '#rd')
await p.click('[data-step="plan.outline"]', { position: { x: 20, y: 10 } }); await seen('outline row', '#rd')
await p.click('#rd [data-close]')
await p.click('[data-step="plan.bodies"]'); await p.click('#rd [data-session="body-writer-24"]'); await seen('bodies row, session', '#rd')
await p.click('#rd [data-close]')
await p.click('[data-stage="val"]'); await p.click('main .li[data-test]'); await seen('list row', '#bd')
await p.click('#bd [data-close]')
await p.click('main .ho-dot[data-test="17.4"]'); await seen('grid dot', '#bd'); console.log(await p.locator('#bd .ho-dhead').innerText())
await p.click('main [data-tk="v0/29"] .ho-tid'); console.log('tile ->', await p.locator('#bd .ho-dhead').innerText())
await p.keyboard.press('Escape'); console.log('escape hides', await p.locator('#bd').isHidden())
for (const h of ['ticket/55', 'ticket/141', 'ticket/116', 'ticket/80']) {
  await p.goto('about:blank'); await p.goto(`file://${d}/index.html#${h}`); await p.waitForTimeout(150)
  console.log(h, await p.$$eval('[data-step^="plan."],[data-step="end.collect"]', (e) => e.map((x) => x.dataset.step + '=' + x.className.split(' ')[1] + ' ' + x.querySelector('small').textContent).join('; ')))
}
await p.goto('about:blank'); await p.goto(`file://${d}/index.html#plan`); await p.waitForTimeout(150)
console.log('plan', await p.$$eval('[data-step="val.run"],[data-step^="end."]', (e) => e.map((x) => x.dataset.step + '=' + x.className.split(' ')[1] + ' ' + x.querySelector('small').textContent).join('; ')))
console.log('steps', await p.$$eval('[data-step]', (e) => new Set(e.map((x) => x.dataset.step)).size), 'errors', errs.slice(0, 3))
await br.close()
