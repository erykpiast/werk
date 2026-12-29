// Renders every view and drawer state, saves PNGs in shots/, and reports errors and cut text.
import { chromium } from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs'
import fs from 'fs'
const here = import.meta.dir
const only = process.argv[2]
const W = Number(process.env.W ?? 1600), H = Number(process.env.H ?? 1000)
fs.mkdirSync(`${here}/shots`, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: W, height: H } })
const errors = []
page.on('pageerror', (e) => errors.push(`${page.url().split('#')[1]}: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await page.goto(`file://${here}/index.html`)
const views = await page.evaluate(() => {
  const s = (id) => SS(id)[0]?.id
  const ovd = ov.find((x) => x.verdict === 'denied').id
  const red = STEPS.find((x) => x.state === 'fail').id
  const t116 = ticketSessions('v0/116').find((x) => x.step === 'build.tickets' && x.role === 'Builder').id
  const list = [['home', '']]
  for (const g of ['plan', 'build', 'val', 'judge', 'loop', 'end', 'gates']) list.push([`stage-${g}`, g])
  for (const id of Object.keys(P)) list.push([id, id])
  list.push(['plan.bodies-item', `plan.bodies/${s('plan.bodies')}`], ['plan.bodies-big', `plan.bodies/${s('plan.bodies')}//`], ['plan.bodies-item-big', `plan.bodies/${s('plan.bodies')}/b`], ['plan.bodies-item-allbig', `plan.bodies/${s('plan.bodies')}/ab`],
    ['plan.review-item', `plan.review/${s('plan.review')}`], ['plan.cards-item', 'plan.cards/0'], ['overseer-item', `build.overseer/${ovd}`], ['overseer-item-big', `build.overseer/${ovd}/b`], ['merge-item', 'build.merge/' + (redMerges.length ? D.merges.indexOf(redMerges.at(-1)) : 0)], ['full-item', 'build.full/' + D.fullRuns.indexOf(redFull.at(-1))], ['monitor-item', 'build.monitor/0'], ['monitor-judge', 'build.monitor/1'],
    ['bind-item', `val.bind/${s('val.bind')}`], ['run-item', `val.run/${red}`], ['run-item-big', `val.run/${red}/b`], ['run-big', 'val.run//a'], ['sort-item', 'judge.sort/3'], ['collect-item', 'end.collect/0'],
    ['ticket-116', 'build.tickets/v0-116/a'], ['ticket-116-big', 'build.tickets/v0-116/ab'], ['ticket-116-sess', `build.tickets/v0-116/aP/${t116}`], ['ticket-116-sess-big', `build.tickets/v0-116/abP/${t116}`], ['ticket-55', 'build.tickets/v0-55/a'], ['ticket-141', 'build.tickets/v0-141/a'], ['ticket-116-ticket', 'build.tickets/v0-116/abT'], ['ticket-116-pipeline', 'build.tickets/v0-116/aP'], ['ticket-116-pipeline-big', 'build.tickets/v0-116/abP'], ['ticket-116-report', 'build.tickets/v0-116/aR'], ['ticket-141-pipeline', 'build.tickets/v0-141/aP'], ['ticket-141-report', 'build.tickets/v0-141/aR'], ['ticket-116-small', 'build.tickets/v0-116'])
  return list
})
const report = []
for (const [name, hash] of views) {
  if (only && !name.startsWith(only)) continue
  await page.evaluate((h) => { location.hash = h }, hash)
  await page.waitForTimeout(120)
  await page.screenshot({ path: `${here}/shots/${name}.png` })
  const bad = await page.evaluate(() => {
    const out = []
    if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways')
    const cut = [...document.querySelectorAll('.map .nm, .sh b, .sh small, .stats b, .map .nm small')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 40))
    if (cut.length) out.push('cut: ' + [...new Set(cut)].join(' | '))
    for (const e of document.querySelectorAll('.split>.left, .rbody, #drawer, .boardwrap')) if (e.offsetParent && e.scrollWidth > e.clientWidth + 2) out.push(`sideways in ${e.className || e.id} ${e.scrollWidth}>${e.clientWidth}`)
    const d = document.getElementById('drawer')
    const m = d.hidden ? null : d.getBoundingClientRect().height
    const txt = document.body.innerText
    for (const w of ['undefined', 'NaN', '[object', 'Invalid Date']) if (txt.includes(w)) { const i = txt.indexOf(w); out.push(`${w}: …${txt.slice(Math.max(0, i - 60), i + 20).replace(/\n/g, ' ')}…`) }
    return { out, drawer: m }
  })
  report.push(`${name} drawer=${bad.drawer ?? '-'} ${bad.out.join('; ')}`)
}
console.log(report.join('\n'))
console.log('errors', errors.length, errors.slice(0, 10))
await browser.close()
