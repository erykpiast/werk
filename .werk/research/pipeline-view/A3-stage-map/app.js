/* A3 stage map. One data snapshot (window.DATA). The ticket view uses the app's own renderers (TV, MD, LINES). */
const D = window.DATA
const esc = TV.esc
const $ = (s, r = document) => r.querySelector(s)

// ---------- formats: one for each kind of value ----------
const NR = '<i class="nr">not recorded</i>'
const pad = (n) => String(n).padStart(2, '0')
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const when = (at) => { if (!at) return NR; const d = new Date(at); return `${d.getDate()} ${MON[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}` }
const clock = (at) => { if (!at) return ''; const d = new Date(at); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` }
const dur = (ms) => {
  if (ms == null) return NR
  const s = Math.round(ms / 1000)
  if (ms < 1000) return `${Math.max(0.1, ms / 1000).toFixed(1)}s`
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`
  return `${Math.floor(s / 3600)}h ${pad(Math.floor(s / 60) % 60)}m`
}
const money = (n) => (n == null ? NR : `$${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`)
const num = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const model = (m) => (m ? esc(m.replace('claude-', '').replace(/\[.*\]$/, '')) : NR)
const models = (l) => (l.length > 1 ? uniq(l.map((m) => model(m).replace(/-\d.*$/, ''))).join(', ') : l.length ? model(l[0]) : NR)
const plural = (n, w, ws = w + 's') => `${num(n)} ${n === 1 ? w : ws}`
const sum = (a, f) => a.reduce((x, y) => x + (f(y) ?? 0), 0)
const uniq = (a) => [...new Set(a)]

// ---------- states: one set of words and colours ----------
const WORD = { pass: 'done', run: 'running', fail: 'failed', wait: 'waits', park: 'parked', idle: 'not started', new: 'not built', none: 'not used', deny: 'denied' }
const CLS = { pass: 'st-pass', run: 'st-run', fail: 'st-fail', wait: 'st-wait', park: 'st-wait', idle: 'st-idle', new: 'st-idle', none: 'st-idle', deny: 'st-fail' }
const GLYPH = { pass: '✓', fail: '✕', park: '‖', deny: '✕' }
const ico = (st) => `<span class="${CLS[st]}"><span class="ico">${GLYPH[st] ?? ''}</span></span>`
const badge = (st, text) => `<span class="td-col ${CLS[st]}">${text ?? WORD[st]}</span>`
const dot = (st) => `<i class="dt ${CLS[st]}"></i>`

// ---------- data indexes ----------
const T = new Map(D.tickets.map((t) => [t.id, t]))
const byStep = {}
for (const s of D.sessions) (byStep[s.step] ??= []).push(s)
const SS = (id) => byStep[id] ?? []
const STEPS = [...D.heldout.steps].sort((a, b) => a.id.split('.')[0] - b.id.split('.')[0] || a.id.split('.')[1] - b.id.split('.')[1])
const HRUNS = D.heldout.runs
const RUN = HRUNS.at(-1)
const n = (c) => RUN.counts[c] ?? 0
const ran = n('pass') + n('fail')
const decisions = D.tickets.flatMap((t) => t.decisions.map((d) => ({ ...d, ticket: d.ticket ?? t.id }))).sort((a, b) => String(b.at).localeCompare(String(a.at)))
const parked = D.tickets.filter((t) => t.column === 'blocked')
const merged = D.tickets.filter((t) => t.column === 'done')
const filedBy = (kind) => D.tickets.filter((t) => (kind === 'final' ? t.followUpOf && !t.monitor : String(t.monitor ?? '').startsWith(kind)))
const redFull = D.fullRuns.filter((r) => r.failed.length)
const redMerges = D.merges.filter((m) => !m.green)
const ov = SS('build.overseer')
const groups = D.sortRuns.at(-1)?.groups ?? []
const groupsRun = D.sortRuns.at(-1)

// ---------- the pipeline: every step has one entry ----------
// kind: agent | program | person. st: state now. short: the value on the map box.
const P = {
  'plan.spec': { name: 'Spec writer', kind: 'agent', st: 'pass', about: 'Reads the decided cards of the subtree and writes the spec.' },
  'plan.outline': { name: 'Outline writer', kind: 'agent', st: 'pass', about: 'Splits the spec into tickets. It can rewrite its outline two times.' },
  'plan.bodies': { name: 'Body writers', kind: 'agent', st: 'pass', about: 'Write the ticket bodies at the same time. After the review, some writers rewrite tickets.' },
  'plan.review': { name: 'Ticket review', kind: 'agent', st: 'pass', about: 'Reads the whole ticket set and asks for rewrites.' },
  'plan.checks': { name: 'Ticket checks', kind: 'program', st: 'pass', about: 'Checks each ticket and the set. Then the tickets go on the board.' },
  'plan.cards': { name: 'Planner cards', kind: 'program', st: 'pass', about: 'The choices that the planner made where the cards were silent. It proposes them as cards.' },
  'plan.g1': { name: 'G1 plan gate', kind: 'person', st: 'none', about: 'A person approves the plan before the build. Run v0 did not stop here.' },
  'build.tickets': { name: 'Tickets', kind: 'agent', st: parked.length ? 'park' : 'pass', about: 'One build for each ticket, at most 3 at the same time. Each ticket has its own pipeline: step author, builder, checks, grader, review, own held-out steps.' },
  'build.overseer': { name: 'Overseer', kind: 'agent', st: 'pass', about: 'Runs beside every builder. It answers permission questions and checks that a builder does not loop.' },
  'build.merge': { name: 'Merge queue', kind: 'program', st: 'pass', about: 'Merges one green ticket at a time into the main line.' },
  'build.full': { name: 'Full test run', kind: 'program', st: D.fullRuns.at(-1)?.failed.length ? 'fail' : 'pass', about: 'Runs all tests on the main line after a merge.' },
  'build.monitor': { name: 'Run monitor', kind: 'agent', st: 'wait', about: 'A program finds slow checks, flaky tests and hangs. A judge agent reads a case and can file a fix ticket.' },
  'val.freshen': { name: 'Freshen steps', kind: 'agent', st: 'idle', about: 'Rewrites the held-out steps whose card changed. This run has no record of it.' },
  'val.bind': { name: 'Test writers', kind: 'agent', st: 'pass', about: 'Write the tests that are missing, in groups. Run 3 needed none: every step had a test.' },
  'val.run': { name: 'Run the steps', kind: 'program', st: 'run', about: 'Runs the held-out steps of all tickets on the merged main line. Builders never see these steps.' },
  'val.rebind': { name: 'Rebind red steps', kind: 'agent', st: 'idle', about: 'Writes one new test for each red step, to remove a bad test as the cause.' },
  'judge.sort': { name: 'Sort red steps', kind: 'agent', st: 'wait', about: 'One agent for each group of red steps with the same error. It names the cause: product, step, test or environment.' },
  'judge.judge': { name: 'Judge', kind: 'agent', st: 'new', about: 'Will read every red step against the cards. A product fault becomes a follow-up ticket. A wrong step is rewritten or removed.' },
  'loop.final': { name: 'Final faults', kind: 'program', st: parked.length ? 'park' : 'pass', about: 'A group of red steps with a product cause becomes a follow-up ticket.' },
  'loop.redmain': { name: 'Red main', kind: 'program', st: 'pass', about: 'A red main line becomes a repair ticket. It builds first, and merges wait.' },
  'loop.flaky': { name: 'Flaky tests', kind: 'program', st: 'pass', about: 'The run monitor files a ticket for a flaky test.' },
  'loop.slow': { name: 'Slow checks', kind: 'program', st: 'pass', about: 'The run monitor files a ticket for a slow check.' },
  'loop.gap': { name: 'Small gaps', kind: 'program', st: 'none', about: 'A small grader gap on the last pass becomes a follow-up ticket. Run v0 filed none.' },
  'loop.diagnose': { name: 'Diagnosis', kind: 'agent', st: 'wait', about: 'A diagnosis agent reads a parked follow-up ticket. This run has no record of it.' },
  'loop.person': { name: 'By a person', kind: 'person', st: 'none', about: 'A person files rework: a rejected decision or a follow-up record. Run v0 has none.' },
  'end.collect': { name: 'Collect decisions', kind: 'program', st: 'pass', about: 'Keeps every decision that an agent made in the run.' },
  'end.review': { name: 'Review agent', kind: 'agent', st: 'new', about: 'Will find the best place and form on the map for each decision, before a card is proposed. It has a time limit.' },
  'end.digest': { name: 'Run digest', kind: 'program', st: 'idle', about: 'One text with all that a person must judge: red steps, parked tickets and new cards.' },
  'end.g2': { name: 'G2 approve', kind: 'person', st: 'wait', about: 'A person approves the build.' },
  'end.g3': { name: 'G3 measure', kind: 'person', st: 'new', about: 'A person measures the released product. This gate is not built.' },
}
const STAGES = {
  plan: { name: 'Plan', st: 'pass', steps: ['plan.spec', 'plan.outline', 'plan.bodies', 'plan.review', 'plan.checks', 'plan.cards', 'plan.g1'], about: 'From the decided cards to a set of tickets on the board.' },
  build: { name: 'Build + Merge', st: parked.length ? 'park' : 'pass', steps: ['build.tickets', 'build.overseer', 'build.merge', 'build.full', 'build.monitor'], about: 'Builds the tickets, merges them and tests the main line.' },
  val: { name: 'Final held-out run', st: 'run', steps: ['val.freshen', 'val.bind', 'val.run', 'val.rebind'], about: 'Tests the merged product against steps that no builder saw.' },
  judge: { name: 'Validator', st: 'wait', steps: ['judge.sort', 'judge.judge'], about: 'Decides what each red step means.' },
  loop: { name: 'Follow-up loop', st: parked.length ? 'park' : 'pass', steps: ['loop.final', 'loop.redmain', 'loop.flaky', 'loop.slow', 'loop.gap', 'loop.diagnose', 'loop.person'], about: 'Every ticket that the run or a person filed, back to Build + Merge.' },
  end: { name: 'Decision review', st: 'wait', steps: ['end.collect', 'end.review', 'end.digest'], about: 'Turns the decisions of the run into a few good proposals.' },
  gates: { name: 'Gates', st: 'wait', steps: ['end.g2', 'end.g3'], about: 'The two gates where a person decides: approve the build, then measure the product.' },
}
const stageOf = (id) => Object.keys(STAGES).find((k) => STAGES[k].steps.includes(id))

// ---------- one set of facts for each step: started, ended, time used, sessions, cost, model ----------
function facts(id) {
  const s = SS(id)
  const f = {
    start: s.length ? s.map((x) => x.startedAt).sort()[0] : null,
    end: s.length ? s.map((x) => x.endedAt).sort().at(-1) : null,
    ms: s.length ? sum(s, (x) => x.ms) : null,
    sessions: s.length, cost: s.length ? sum(s, (x) => x.costUsd) : null,
    models: uniq(s.map((x) => x.model).filter(Boolean)),
  }
  const span = (list, at, ms) => ({ start: list.map((x) => new Date(Date.parse(x[at]) - (x[ms] ?? 0)).toISOString()).sort()[0], end: list.map((x) => x[at]).sort().at(-1), ms: sum(list, (x) => x[ms]) })
  if (id === 'plan.checks') { const at = D.planSteps.find((p) => p.step === 'checks')?.at; Object.assign(f, { start: at, end: D.plan.endedAt, ms: Date.parse(D.plan.endedAt) - Date.parse(at) }) }
  if (id === 'build.merge') Object.assign(f, span(D.merges.filter((m) => m.ms != null), 'at', 'ms'))
  if (id === 'build.full') Object.assign(f, span(D.fullRuns, 'at', 'ms'))
  if (id === 'val.run') Object.assign(f, { start: RUN.startedAt, end: RUN.endedAt ?? null, ms: Date.parse(D.takenAt) - Date.parse(RUN.startedAt) })
  if (id === 'end.collect' && decisions.length) Object.assign(f, { start: decisions.at(-1).at, end: decisions[0].at })
  if (id === 'loop.final' || id === 'loop.redmain' || id === 'loop.flaky' || id === 'loop.slow') {
    const l = filedBy({ 'loop.final': 'final', 'loop.redmain': 'red-main', 'loop.flaky': 'flaky', 'loop.slow': 'slow' }[id])
    const at = l.map((t) => t.filedAt).filter(Boolean).sort()
    Object.assign(f, { start: at[0] ?? null, end: at.at(-1) ?? null })
  }
  return f
}
function stageFacts(id) {
  const all = STAGES[id].steps.map(facts)
  const start = all.map((f) => f.start).filter(Boolean).sort()[0] ?? null
  const end = all.map((f) => f.end).filter(Boolean).sort().at(-1) ?? null
  return { start, end: STAGES[id].st === 'run' ? null : end, ms: all.some((f) => f.ms != null) ? sum(all, (f) => f.ms) : null, sessions: sum(all, (f) => f.sessions), cost: all.some((f) => f.cost != null) ? sum(all, (f) => f.cost) : null, models: uniq(all.flatMap((f) => f.models)) }
}
const runCost = sum(D.sessions, (s) => s.costUsd)

function short(id) {
  const f = facts(id)
  return {
    'plan.spec': plural(f.sessions, 'session'), 'plan.outline': plural(f.sessions, 'session'), 'plan.bodies': `${f.sessions} writers`, 'plan.review': `${f.sessions} reviews`, 'plan.checks': `${D.plan.planned} tickets`, 'plan.cards': `${D.planCards.length} cards`, 'plan.g1': 'not used',
    'build.tickets': `${D.tickets.length}`, 'build.overseer': `${num(ov.length)} calls`, 'build.merge': `${D.merges.length} tries`, 'build.full': `${D.fullRuns.length} runs`, 'build.monitor': `${D.monitor.length} notes`,
    'val.freshen': 'no record', 'val.bind': `${f.sessions} sessions`, 'val.run': `${ran}/${STEPS.length}`, 'val.rebind': 'after run',
    'judge.sort': 'after run', 'judge.judge': 'new',
    'loop.final': `${filedBy('final').length}`, 'loop.redmain': `${filedBy('red-main').length}`, 'loop.flaky': `${filedBy('flaky').length}`, 'loop.slow': `${filedBy('slow').length}`, 'loop.gap': '0', 'loop.diagnose': `${parked.length} wait`, 'loop.person': '0',
    'end.collect': `${decisions.length}`, 'end.review': 'new', 'end.digest': 'not written', 'end.g2': 'waits', 'end.g3': 'new',
  }[id] ?? ''
}

/** What a step produced, with its unit: the stage tables show it. */
function result(id) {
  return {
    'plan.spec': '1 spec', 'plan.outline': `${D.plan.planned} tickets`, 'plan.bodies': `${D.plan.planned} ticket texts`, 'plan.review': `${num(sum(SS('plan.review'), (s) => s.findings?.length))} findings`, 'plan.checks': `${D.plan.planned} tickets`, 'plan.cards': `${D.planCards.length} cards`, 'plan.g1': '',
    'build.tickets': `${merged.length} merged, ${parked.length} parked`, 'build.overseer': `${num(ov.length)} calls`, 'build.merge': `${D.merges.length} tries`, 'build.full': `${D.fullRuns.length} runs`, 'build.monitor': `${D.monitor.length} notes, ${D.judged.length} tickets`,
    'val.freshen': '', 'val.bind': '', 'val.run': `${ran} of ${STEPS.length} ran`, 'val.rebind': '', 'judge.sort': `${groups.length} groups (run 1)`, 'judge.judge': '',
    'loop.final': `${filedBy('final').length} tickets`, 'loop.redmain': `${filedBy('red-main').length} tickets`, 'loop.flaky': `${filedBy('flaky').length} tickets`, 'loop.slow': `${filedBy('slow').length} tickets`, 'loop.gap': '0 tickets', 'loop.diagnose': '', 'loop.person': '0 tickets',
    'end.collect': `${decisions.length} decisions`, 'end.review': '', 'end.digest': '', 'end.g2': '', 'end.g3': '',
  }[id]
}

// ---------- page state: the address holds it ----------
// #<section>[/<item>][/<flags>]   flags: a = drawer is large, b = item drawer is large, c = session is large
// T, P, R = the tab of the ticket drawer; no letter = the default of the ticket state
let S = { sec: null, item: null, big: false, big2: false, big3: false, sess: null }
const UI = { filter: {}, railOff: false, boardRail: false, row: null, sel: null, hoTicket: null, run: null }
const TABS = [['ticket', 'Ticket', 'T'], ['pipeline', 'Pipeline', 'P'], ['report', 'Report', 'R']]
const hashOf = (s) => (s.sec ? `#${[s.sec, s.item ?? '', `${s.big ? 'a' : ''}${s.big2 ? 'b' : ''}${s.big3 ? 'c' : ''}${TABS.find((x) => x[0] === s.tab)?.[2] ?? ''}`, s.sess ?? ''].join('/').replace(/\/+$/, '')}` : '#')
function go(next) {
  const h = hashOf({ ...S, ...next })
  if (h === location.hash || (h === '#' && !location.hash)) return draw()
  location.hash = h
}
const open = (sec, item = null) => go({ sec, item, big2: false, big3: false, sess: null, tab: null, big: sec === 'build.tickets' && item ? true : sec === S.sec ? S.big : false })
const openTicket = (id) => go({ sec: 'build.tickets', item: id.replace('/', '-'), big: true, big2: false, big3: false, sess: null, tab: null })
function readHash() {
  const [sec, item, flags = '', sess] = location.hash.slice(1).split('/')
  const changed = item !== (S.item ?? '') || sec !== S.sec
  S = { sec: sec && (P[sec] || STAGES[sec]) ? sec : null, item: item || null, big: flags.includes('a'), big2: flags.includes('b'), big3: flags.includes('c'), sess: sess ? Number(sess) : null, tab: TABS.find((x) => flags.includes(x[2]))?.[0] ?? null }
  if (changed) { UI.sel = null; UI.hoTicket = null }
  draw()
}

// ---------- the map ----------
const mbox = (id, extra = '', two = '') => {
  const p = P[id]
  const on = S.sec === id
  return `<button type="button" class="box ${CLS[p.st]}${p.st === 'idle' || p.st === 'new' || p.st === 'none' ? ' dashed' : ''}${on ? ' sel' : ''}${two ? ' two' : ''} ${extra}" data-go="${id}" data-node="${id}" title="${esc(`${p.name} (${p.kind}): ${p.about}`)}">${ico(p.st)}<span class="nm">${p.name}${two ? `<small>${two}</small>` : ''}</span>${p.st === 'new' ? '<span class="newtag">new</span>' : `<span class="tm">${short(id)}</span>`}</button>`
}
const stage = (id, body, note) => `<section class="stg${S.sec === id ? ' sel' : ''}${STAGES[id].st === 'run' ? ' is-live' : ''}" data-stg="${id}"><button type="button" class="sh" data-go="${id}">${ico(STAGES[id].st)}<span><b>${STAGES[id].name}</b><small>${note}</small></span></button>${body}</section>`

function mapHTML() {
  const cost = (id) => { const c = stageFacts(id).cost; return c == null ? '' : money(c) }
  const c = D.columns
  return `<div class="map" id="mapg">
    <svg class="wires" id="wires"></svg>
    ${stage('plan', `<div class="col">${['plan.spec', 'plan.outline', 'plan.bodies', 'plan.review', 'plan.checks'].map((i) => mbox(i)).join('')}<div class="alsoh"></div>${mbox('plan.cards')}${mbox('plan.g1')}</div>`, `${D.plan.planned} tickets · ${cost('plan')}`)}
    ${stage('build', `<div class="bgrid">${mbox('build.tickets', 'g-t', `${parked.length} parked`)}${mbox('build.overseer', 'g-o', 'runs beside')}${mbox('build.merge', 'g-m', `${redMerges.length} red`)}${mbox('build.full', 'g-f', `${redFull.length} red`)}${mbox('build.monitor', 'g-n', 'slow, flaky, hung')}</div>`, `${merged.length} of ${D.tickets.length} tickets merged · ${cost('build')}`)}
    ${stage('val', `<div class="col">${mbox('val.freshen')}${mbox('val.bind')}${mbox('val.run', 'g-run', `<span class="pbar">${pbar(RUN)}</span>`)}${mbox('val.rebind')}</div>`, `${HRUNS.length} runs · ${cost('val')}`)}
    ${stage('judge', `<div class="col">${mbox('judge.sort')}${mbox('judge.judge')}</div><p class="stnote">Starts when the run ends.</p>`, `${HRUNS.length - 1} runs · ${cost('judge')}`)}
    ${stage('end', `<div class="col">${mbox('end.collect')}${mbox('end.review')}${mbox('end.digest')}</div>`, `${decisions.length} decisions`)}
    ${stage('gates', `<div class="col">${mbox('end.g2')}${mbox('end.g3')}</div>`, 'a person decides')}
    <section class="loop ${S.sec === 'loop' ? 'sel' : ''}" data-stg="loop"><button type="button" class="lh" data-go="loop">${ico(STAGES.loop.st)}<b>Follow-up loop</b><small>${D.tickets.filter((t) => t.followUpOf || t.monitor).length} tickets filed</small></button><div class="lrow">${STAGES.loop.steps.map((i) => mbox(i)).join('')}</div></section>
  </div>`
}
const pbar = (r) => ['pass', 'fail', 'running', 'not-run'].map((k) => `<i class="${k}" style="width:${((r.counts[k] ?? 0) / STEPS.length) * 100}%"></i>`).join('')

function wires() {
  const m = $('#mapg')
  if (!m || !m.offsetParent) return
  const r0 = m.getBoundingClientRect()
  const box = (sel) => { const r = $(sel, m).getBoundingClientRect(); return { l: r.left - r0.left, r: r.right - r0.left, t: r.top - r0.top, b: r.bottom - r0.top, cx: (r.left + r.right) / 2 - r0.left, cy: (r.top + r.bottom) / 2 - r0.top } }
  const nodeR = (id) => box(`[data-node="${id}"]`)
  const stg = (id) => box(`[data-stg="${id}"]`)
  let o = ''
  const path = (d, cls = '') => (o += `<path class="${cls}" d="${d}" marker-end="url(#ah${cls.includes('on') ? 'on' : ''})"/>`)
  const hdr = ['plan', 'build', 'val', 'judge', 'end', 'gates']
  for (let i = 0; i < hdr.length - 1; i++) { const a = stg(hdr[i]), b = stg(hdr[i + 1]); path(`M${a.r} ${a.t + 21}H${b.l - 1}`, hdr[i + 1] === 'val' ? 'on' : '') }
  const down = (a, b) => { const x = nodeR(a), y = nodeR(b); path(`M${x.l + 16} ${x.b}V${y.t - 1}`) }
  for (const [a, b] of [['plan.spec', 'plan.outline'], ['plan.outline', 'plan.bodies'], ['plan.bodies', 'plan.review'], ['plan.review', 'plan.checks'], ['build.tickets', 'build.merge'], ['build.merge', 'build.full'], ['val.freshen', 'val.bind'], ['val.bind', 'val.run'], ['val.run', 'val.rebind'], ['judge.sort', 'judge.judge'], ['end.collect', 'end.review'], ['end.review', 'end.digest'], ['end.g2', 'end.g3']]) down(a, b)
  const t = nodeR('build.tickets'), ovr = nodeR('build.overseer'), f = nodeR('build.full'), mon = nodeR('build.monitor')
  path(`M${ovr.l} ${ovr.cy}H${t.r + 1}`, 'dash')
  path(`M${f.r} ${f.cy}H${mon.l - 1}`)
  const lp = stg('loop'), j = stg('judge'), bd = stg('build')
  path(`M${j.cx} ${j.b}V${lp.t - 1}`, 'back')
  path(`M${lp.l} ${lp.cy}H${bd.l - 9}V${t.cy}H${t.l - 1}`, 'back')
  path(`M${f.cx} ${f.b}V${lp.t - 1}`, 'back')
  path(`M${mon.cx} ${mon.b}V${lp.t - 1}`, 'back')
  const mk = (id, c) => `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z" fill="${c}"/></marker>`
  $('#wires').innerHTML = `<defs>${mk('ah', 'var(--dim)')}${mk('ahon', 'var(--proto)')}</defs>${o}`
}

// ---------- shared drawer parts ----------
const head = ({ id, live, st, stText, title, level }) => `<div class="td-head"><div class="td-headrow"><span class="td-id">${id}</span>${live ? '<span class="pulse" title="Running now"></span>' : ''}<span class="td-headfill"></span>${badge(st, stText)}<button type="button" class="hb" data-big="${level}" title="Make this drawer large, or back">${(level === 1 ? S.big : level === 3 ? S.big3 : S.big2) ? '⤡' : '⤢'}</button><button type="button" class="td-close" data-close="${level}" title="Close (Esc)">×</button></div><h2>${esc(title)}</h2></div>`
const banner = (st, sent, sub, since) => `<div class="banner ${CLS[st]}"><span class="ico">${GLYPH[st] ?? ''}</span><div><div class="sent">${sent}</div><div class="sub">${sub}</div></div><div class="since">${since ?? ''}</div></div>`
const stats = (cells) => `<div class="stats">${cells.map(([k, v, tip]) => `<div${tip ? ` title="${esc(tip)}"` : ''}><span>${k}</span><b>${v}</b></div>`).join('')}</div>`
const stepStats = (f, kind, extra = {}) => {
  const none = kind !== 'agent'
  return stats([
    ['Started', f.start ? when(f.start) : NR], ['Ended', extra.end ?? (f.end ? when(f.end) : NR)], ['Time used', f.ms != null ? dur(f.ms) : NR, 'Sum of the run times of the sessions or program runs'],
    ['Sessions', f.sessions ? num(f.sessions) : none ? 'no agent' : '0'], ['Cost', f.cost != null ? money(f.cost) : none ? 'no agent' : NR], ['Model', f.models.length ? models(f.models) : none ? 'no agent' : NR],
  ])
}
const sec = (title, html) => (html ? `<div class="td-sec"><h4>${title}</h4>${html}</div>` : '')
const railWrap = (html) => `<aside class="td-side tv-rail"><button type="button" class="railbtn" data-rail title="Show or hide the rail">${UI.railOff || S.item ? '⟩' : '⟨'}</button><div class="td-sidebody">${html}</div></aside>`
const table = (cols, rows, { empty = 'No record.' } = {}) => `<table class="tb3"><thead><tr>${cols.map((c) => `<th class="${c.w ?? ''}">${c.h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr ${r.attr ?? ''} class="${r.on ? 'on' : ''}">${r.cells.map((v, i) => `<td class="${cols[i].w ?? ''}">${v}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" class="dim">${empty}</td></tr>`}</tbody></table>`
const tref = (id) => (id ? `<button type="button" class="td-tref${T.get(id)?.column === 'done' ? ' done' : ''}" data-ticket="${id}" title="${esc(T.get(id)?.title ?? '')}">${id}</button>` : '')
const trefs = (ids) => ids.map(tref).join(' ')
const sref = (sec_, item, text) => `<button type="button" class="td-tref" data-goto="${sec_}" data-item="${item ?? ''}">${text}</button>`
const note = (h) => `<div class="nt">${h}</div>`
const logBox = (s) => `<div class="h4">Log${s.logCut ? ` · the last ${s.log.length} lines, ${num(s.logCut)} earlier lines are not in this mockup` : ''}</div>${s.log?.length ? `<div class="td-log big">${s.log.map(([at, t]) => `<div class="tl"><span class="tl-at">${clock(at)}</span><span>${esc(t)}</span></div>`).join('')}</div>` : note('The log holds no line that can be shown.')}<p class="dim src">File: <code>${esc(s.file ?? '')}</code></p>`
const mdx = (t) => `<div class="td-slice body">${MD.md(t ?? '', () => false)}</div>`

// ---------- a session: the same view in every place ----------
const sessWord = (s) => ({ pass: 'done', wait: 'stopped', fail: 'error', idle: 'no result' })[sessSt(s)]
const sessSt = (s) => (s.result === 'ok' || s.result === 'success' ? 'pass' : s.result === 'stopped' ? 'wait' : s.result ? 'fail' : 'idle')
const sessStats = (s) => stats([['Started', when(s.startedAt)], ['Ended', when(s.endedAt)], ['Time used', dur(s.ms)], ['Turns', s.turns ?? NR], ['Cost', money(s.costUsd)], ['Model', model(s.model)]])
function sessBody(s) {
  if (s.step === 'build.overseer') {
    return `<div class="h4">Reply of the overseer</div><p class="reply">${esc(s.reason) || NR}</p><div class="h4">What it was asked</div>${note('The log of an overseer call holds only the reply. The question is not recorded.')}<p class="dim src">File: <code>${esc(s.file)}</code></p>`
  }
  let h = ''
  if (s.wrote) h += `<div class="h4">${s.step === 'plan.review' ? 'Tickets it changed' : s.rewrite ? 'Tickets it rewrote' : 'Tickets it wrote'} · ${s.wrote.length}</div><p class="refs">${s.wrote.length ? trefs(s.wrote) : NR}</p>`
  if (s.findings) h += `<div class="h4">Findings · ${s.findings.length}</div><div class="findings">${s.findings.slice(0, 200).map((f) => `<div class="finding"><span class="sev ${/high|major|critical/i.test(f.severity ?? '') ? 'major' : /medium|minor/i.test(f.severity ?? '') ? 'minor' : 'note'}">${esc(f.severity ?? 'note')}</span>${f.ticket ? `<b>${esc(String(f.ticket))}</b> ` : ''}${esc(f.impact ?? f.finding ?? f.problem ?? f.text ?? JSON.stringify(f).slice(0, 220))}</div>`).join('')}</div>`
  if (s.judged) h += `<div class="h4">Verdict</div><p>${esc(s.judged.why ?? s.judged.title ?? '')}</p>`
  if (s.sorted) h += `<div class="h4">Verdict</div><p>Cause: <b>${esc(s.sorted.cause)}</b>. ${esc(s.sorted.why)}</p>`
  h += logBox(s)
  if (s.final && !s.judged && !s.sorted && !s.findings) h += `<div class="h4">Final reply</div><div class="final">${mdx(s.final)}</div>`
  return h
}
const sessLabel = (s) => {
  const m = /^heldout-(?:binder|sort)-final-(\d+)(?:-(g?\d+|rebind))?$/.exec(s.name)
  if (!m) return s.name
  const run = HRUNS.findIndex((r) => r.label === `final-${m[1]}`) + 1
  return `run ${run}${m[2] ? (m[2] === 'rebind' ? ' · rebind' : m[2].startsWith('g') ? ` · group ${m[2].slice(1)}` : ` · session ${m[2]}`) : ''}`
}
const sessTitle = (s) => `${s.role}${s.pass && s.step.startsWith('build') ? `, pass ${s.pass}` : ''}${s.step === 'plan.bodies' ? ` ${s.name.split('-').at(-1)}` : ''}${sessLabel(s) !== s.name ? `, ${sessLabel(s)}` : ''}`
const sessRight = (s, level = 2) => ({
  id: s.ticket && s.step.startsWith('build') ? `${s.ticket} · ${s.name}` : s.name, st: sessSt(s), stText: sessWord(s), title: sessTitle(s),
  banner: s.step === 'build.overseer'
    ? banner(s.verdict === 'denied' || s.verdict === 'looping' ? 'deny' : s.verdict === 'no verdict' ? 'fail' : 'pass', s.check === 'permission' ? `Permission question: ${s.verdict}` : `Progress check: ${s.verdict === 'moving' ? 'the builder moves forward' : s.verdict}`, `${s.ticket ?? ''}, pass ${s.pass ?? ''}`)
    : banner(sessSt(s), sessSt(s) === 'pass' ? 'The session ended well' : sessSt(s) === 'wait' ? 'The session was stopped' : 'The session ended with an error', s.error ? esc(s.error) : s.ticket ? `${esc(s.ticket)}${s.pass ? `, pass ${s.pass}` : ''}` : 'Planning session of the run'),
  stats: sessStats(s), body: (s.ticket && s.step === 'build.overseer' ? `<p class="refs">Ticket: ${tref(s.ticket)}</p>` : '') + sessBody(s), level,
})

// ---------- the content of each section: { about, rail, banner, main, right(item) } ----------
const sessTable = (list, extraCols = [], extra = () => []) => table(
  [{ h: 'Session' }, { h: 'State' }, { h: 'Started' }, { h: 'Time used' }, { h: 'Turns', w: 'wide' }, { h: 'Cost' }, ...extraCols],
  list.map((s) => ({ attr: `data-item="${s.id}"`, on: String(s.id) === S.item, cells: [esc(sessLabel(s)), `${dot(sessSt(s))}${sessWord(s)}`, when(s.startedAt), dur(s.ms), s.turns ?? NR, money(s.costUsd), ...extra(s)] })),
  { empty: 'This run has no session here.' },
)
const chips = (key, opts) => `<div class="chips">${opts.map(([v, label, count]) => `<button type="button" class="chip${(UI.filter[key] ?? opts[0][0]) === v ? ' on' : ''}" data-filter="${key}" data-v="${v}">${label} <b>${num(count)}</b></button>`).join('')}</div>`
const sessById = (item) => D.sessions[Number(item)]
const sessItem = (item) => (sessById(item) ? sessRight(sessById(item)) : null)

function single(id, st, sent, sub, rail) {
  const s = SS(id)[0]
  return { banner: banner(st, sent, sub), stats: stepStats(facts(id), 'agent'), rail, main: s ? sessBody(s) : note('No session is recorded.') }
}

const VIEWS = {
  'plan.spec': () => single('plan.spec', 'pass', 'The spec is written', 'The outline writer read it next.', sec('Writes', '<p><code>.werk/specs/v0.md</code></p>')),
  'plan.outline': () => single('plan.outline', 'pass', `The outline gave ${D.plan.planned} tickets`, 'The number of rewrites of the outline is not recorded.', ),
  'plan.bodies': () => {
    const all = SS('plan.bodies'), f = UI.filter.bodies ?? 'all'
    const list = all.filter((s) => f === 'all' || (f === 'rewrite') === !!s.rewrite)
    const first = new Set(all.filter((s) => !s.rewrite).flatMap((s) => s.wrote)), again = new Set(all.filter((s) => s.rewrite).flatMap((s) => s.wrote))
    return {
      banner: banner('pass', `${all.length} writers wrote ${first.size} tickets and rewrote ${again.size}`, `Wall time ${dur(Date.parse(facts('plan.bodies').end) - Date.parse(facts('plan.bodies').start))}, with the review between the two rounds.`),
      stats: stepStats(facts('plan.bodies'), 'agent'),
      rail: sec('Note', '<p class="dim">The list of tickets of a writer comes from the file writes in its log.</p>'),
      main: chips('bodies', [['all', 'All', all.length], ['first', 'First round', all.filter((s) => !s.rewrite).length], ['rewrite', 'Rewrite after review', all.filter((s) => s.rewrite).length]]) +
        sessTable(list, [{ h: 'Round', w: 'wide' }, { h: 'Tickets', w: 'wide' }], (s) => [s.rewrite ? 'rewrite' : 'first', `<span class="ids">${s.wrote.map((t) => t.slice(3)).join(' ')}</span>`]),
      right: sessItem,
    }
  },
  'plan.review': () => ({
    banner: banner('pass', `Two reviews: ${SS('plan.review').map((s) => s.findings?.length ?? 0).join(', then ')} findings`, 'After the first review, four body writers rewrote tickets.'),
    stats: stepStats(facts('plan.review'), 'agent'), rail: '',
    main: sessTable(SS('plan.review'), [{ h: 'Findings' }], (s) => [s.findings?.length ?? NR]), right: sessItem,
  }),
  'plan.checks': () => {
    const list = D.tickets.filter((t) => Number(t.id.slice(3)) <= D.plan.planned).sort((a, b) => a.id.slice(3) - b.id.slice(3))
    return {
      banner: banner('pass', `${D.plan.planned} tickets went on the board`, 'The planner reported ticket pairs that still conflict. See the report under the numbers.'), stats: stepStats(facts('plan.checks'), 'program'),
      rail: sec('Note', '<p class="dim">The records hold no result for each check or each ticket. The table shows the tickets and their state now.</p>'),
      main: `<div class="h4">Report of the planner</div><div class="final">${(D.plan.detail ?? '').split(/(?=tickets \d+ and \d+ still)/).map((x) => `<p>${esc(x.trim())}</p>`).join('') || NR}</div><div class="h4">Tickets</div>` + table([{ h: 'Ticket' }, { h: 'Title' }, { h: 'State now' }, { h: 'Passes' }], list.map((t) => ({ attr: `data-ticket="${t.id}"`, cells: [t.id, esc(t.title), `${dot(t.column === 'done' ? 'pass' : 'park')}${t.column === 'done' ? 'merged' : t.column}`, t.passes] }))),
    }
  },
  'plan.cards': () => ({
    banner: banner('pass', `${D.planCards.length} choices of the planner`, 'The records do not say which of them a person accepted.'), stats: stepStats(facts('plan.cards'), 'program'),
    rail: sec('File', '<p><code>.werk/specs/v0.decisions.json</code></p>'),
    main: table([{ h: 'Card' }, { h: 'Title' }, { h: 'Why', w: 'wide' }], D.planCards.map((c, i) => ({ attr: `data-item="${i}"`, on: String(i) === S.item, cells: [`#${esc(c.id)}`, `<span class="clip">${esc(c.title)}</span>`, `<span class="clip">${esc(c.why ?? '')}</span>`] }))),
    right: (i) => { const c = D.planCards[Number(i)]; return c && { id: `#${c.id}`, st: 'idle', stText: 'planner choice', title: c.title, banner: banner('idle', 'A choice of the planner', esc(c.why ?? '')), stats: '', body: mdx(c.body) } },
  }),
  'plan.g1': () => ({ banner: banner('none', 'Run v0 did not stop at this gate', 'No record holds an approval or a time.'), stats: stepStats(facts('plan.g1'), 'person'), rail: '', main: note('When the gate is used, this place shows the spec, the tickets and the planner cards, with the Approve button.') }),
  'build.overseer': () => {
    const f = UI.filter.ov ?? 'all'
    const match = { all: () => true, denied: (s) => s.verdict === 'denied', looping: (s) => s.verdict === 'looping', permission: (s) => s.check === 'permission', error: (s) => s.verdict === 'no verdict' }
    const count = (k) => ov.filter(match[k]).length
    const list = [...ov].reverse().filter(match[f])
    return {
      banner: banner('pass', `${num(ov.length)} calls: ${count('looping')} found a loop, ${count('denied')} denied a command`, `${num(ov.filter((s) => s.check === 'progress').length)} progress checks and ${count('permission')} permission questions.`),
      stats: stepStats(facts('build.overseer'), 'agent'),
      rail: sec('Live state', '<p class="dim">No builder runs now, so no overseer call runs.</p>'),
      main: chips('ov', [['all', 'All', ov.length], ['denied', 'Denied', count('denied')], ['looping', 'Loop found', count('looping')], ['permission', 'Permission', count('permission')], ['error', 'No verdict', count('error')]]) +
        table([{ h: 'Time' }, { h: 'Ticket' }, { h: 'Pass', w: 'wide' }, { h: 'Check' }, { h: 'Verdict' }, { h: 'Reply', w: 'wide' }, { h: 'Cost', w: 'wide' }], list.map((s) => ({ attr: `data-item="${s.id}"`, on: String(s.id) === S.item, cells: [when(s.endedAt), s.ticket ?? '', s.pass ?? '', s.check, `${dot(s.verdict === 'denied' || s.verdict === 'looping' ? 'deny' : s.verdict === 'no verdict' ? 'fail' : 'pass')}${s.verdict}`, `<span class="clip">${esc(s.reason)}</span>`, money(s.costUsd)] })), { empty: 'No call matches this filter.' }),
      right: sessItem,
    }
  },
  'build.merge': () => {
    const f = UI.filter.merge ?? 'all'
    const list = D.merges.map((m, i) => ({ ...m, i })).reverse().filter((m) => f === 'all' || !m.green)
    return {
      banner: banner('pass', `${D.merges.length - redMerges.length} merges were green, ${redMerges.length} tries were red`, 'A red try sends the ticket back to the builder.'),
      stats: stepStats(facts('build.merge'), 'program'), rail: '',
      main: chips('merge', [['all', 'All', D.merges.length], ['red', 'Red', redMerges.length]]) + table([{ h: 'Time' }, { h: 'Ticket' }, { h: 'Result' }, { h: 'Time used' }, { h: 'Commit or failed command', w: 'wide' }], list.map((m) => ({ attr: `data-item="${m.i}"`, on: String(m.i) === S.item, cells: [when(m.at), m.ticket, `${dot(m.green ? 'pass' : 'fail')}${m.green ? 'merged' : 'red'}`, dur(m.ms), m.green ? `<code>${esc(m.commit?.slice(0, 8) ?? '')}</code>` : `<code>${esc(m.cmd ?? '')}</code>`] }))),
      right: (i) => {
        const m = D.merges[Number(i)]
        return m && { id: `merge of ${m.ticket}`, st: m.green ? 'pass' : 'fail', stText: m.green ? 'merged' : 'red', title: T.get(m.ticket)?.title ?? m.ticket, banner: banner(m.green ? 'pass' : 'fail', m.green ? `Merged at ${esc(m.commit?.slice(0, 8) ?? '')}` : `Red: ${esc(m.cmd ?? '')}${m.code != null ? `, exit ${m.code}` : ''}`, `Branch ${esc(m.branch ?? '')}`),
          stats: stats([['Started', m.ms ? when(Date.parse(m.at) - m.ms) : NR], ['Ended', when(m.at)], ['Time used', dur(m.ms)], ['Sessions', 'no agent'], ['Cost', 'no agent'], ['Model', 'no agent']]),
          body: `<p class="refs">Ticket: ${tref(m.ticket)}</p>${m.detail ? `<div class="h4">Output, the last part</div><pre class="td-pre">${esc(m.detail)}</pre>` : note('A green merge keeps no output.')}` }
      },
    }
  },
  'build.full': () => {
    const f = UI.filter.full ?? 'all'
    const list = D.fullRuns.map((r, i) => ({ ...r, i })).reverse().filter((r) => f === 'all' || r.failed.length)
    const cmds = ['make test', 'make test-coverage', 'make e2e']
    const cell = (r, c) => { const x = r.checks.find((k) => k.cmd === c); return x ? `${dot(x.ok ? 'pass' : 'fail')}${dur(x.ms)}` : '<span class="dim">not run</span>' }
    const last = D.fullRuns.at(-1)
    return {
      banner: banner(last.failed.length ? 'fail' : 'pass', `The last full run was ${last.failed.length ? 'red' : 'green'}: after ${esc(last.ticket)}`, `${redFull.length} of ${D.fullRuns.length} runs were red. A red main line files a repair ticket.`),
      stats: stepStats(facts('build.full'), 'program'), rail: sec('Repair tickets', `<p>${trefs(filedBy('red-main').map((t) => t.id))}</p>`),
      main: chips('full', [['all', 'All', D.fullRuns.length], ['red', 'Red', redFull.length]]) + table([{ h: 'Time' }, { h: 'After' }, { h: 'Result' }, { h: 'make test' }, { h: 'coverage', w: 'wide' }, { h: 'e2e', w: 'wide' }, { h: 'Time used' }], list.map((r) => ({ attr: `data-item="${r.i}"`, on: String(r.i) === S.item, cells: [when(r.at), r.ticket, `${dot(r.failed.length ? 'fail' : 'pass')}${r.failed.length ? 'red' : 'green'}`, cell(r, cmds[0]), cell(r, cmds[1]), cell(r, cmds[2]), dur(r.ms)] }))),
      right: (i) => {
        const r = D.fullRuns[Number(i)]
        return r && { id: `full run ${r.commit.slice(0, 8)}`, st: r.failed.length ? 'fail' : 'pass', stText: r.failed.length ? 'red' : 'green', title: `Full test run after ${r.ticket}`, banner: banner(r.failed.length ? 'fail' : 'pass', r.failed.length ? `Red: ${r.failed.map(esc).join(', ')}` : 'All checks were green', `Main line at ${r.commit.slice(0, 8)}`),
          stats: stats([['Started', when(Date.parse(r.at) - r.ms)], ['Ended', when(r.at)], ['Time used', dur(r.ms)], ['Sessions', 'no agent'], ['Cost', 'no agent'], ['Model', 'no agent']]),
          body: `<p class="refs">After ticket: ${tref(r.ticket)}</p>${r.checks.map((c) => `<div class="h4">${dot(c.ok ? 'pass' : 'fail')}${esc(c.cmd)} · ${dur(c.ms)}${c.flaky ? ' · flaky' : ''}</div>${c.out?.text ? `<pre class="td-pre">${esc(c.out.text)}</pre>${c.out.cut ? `<p class="dim src">${num(c.out.cut)} earlier lines are in <code>${esc(c.file)}</code></p>` : ''}` : note('The output file is not there.')}`).join('')}` }
      },
    }
  },
  'build.monitor': () => {
    const items = [...D.monitor.map((m) => ({ type: 'note', at: m.at, key: m.key, text: m.text })), ...D.judged.map((j) => ({ type: 'ticket', at: j.at, key: j.key, text: j.judged?.title ?? '', why: j.why, ticket: j.ticket }))].sort((a, b) => b.at.localeCompare(a.at))
    const judgeOf = (it) => SS('build.monitor').filter((s) => s.endedAt <= it.at).at(-1)
    return {
      banner: banner('wait', `${D.monitor.length} notes ask you to look, ${D.judged.length} cases became fix tickets`, 'A note is a case that the monitor cannot fix.'),
      stats: stepStats(facts('build.monitor'), 'agent'), rail: sec('Fix tickets', `<p>${trefs(D.judged.map((j) => j.ticket))}</p>`),
      main: table([{ h: 'Time' }, { h: 'Type' }, { h: 'Case' }, { h: 'Text', w: 'wide' }, { h: 'Ticket' }], items.map((it, i) => ({ attr: `data-item="${i}"`, on: String(i) === S.item, cells: [when(it.at), it.type === 'note' ? `${dot('wait')}note to you` : `${dot('pass')}fix ticket`, esc(it.key), `<span class="clip">${esc(it.text)}</span>`, it.ticket ?? ''] }))),
      right: (i) => {
        const it = items[Number(i)]
        if (!it) return null
        const s = it.type === 'ticket' ? judgeOf(it) : null
        return { id: it.key, st: it.type === 'note' ? 'wait' : 'pass', stText: it.type === 'note' ? 'note to you' : 'fix ticket', title: it.text, banner: banner(it.type === 'note' ? 'wait' : 'pass', it.type === 'note' ? 'The monitor asks you to look' : `The judge filed ${esc(it.ticket)}`, it.why ? esc(it.why) : esc(it.text)),
          stats: s ? sessStats(s) : stats([['Started', NR], ['Ended', when(it.at)], ['Time used', NR], ['Sessions', 'no agent'], ['Cost', 'no agent'], ['Model', 'no agent']]),
          body: (it.ticket ? `<p class="refs">Ticket: ${tref(it.ticket)}</p>` : note('No agent session belongs to this note.')) + (s ? logBox(s) : '') }
      },
    }
  },
  'val.freshen': () => ({ banner: banner('idle', 'This run has no record of this step', 'No session and no time is recorded.'), stats: stepStats(facts('val.freshen'), 'agent'), rail: '', main: note('When it runs, this place shows one session for each rewritten step, with the card that changed.') }),
  'val.bind': () => ({ banner: banner('pass', `${SS('val.bind').length} sessions wrote missing tests in runs 1 and 2`, 'Run 3 needed none.'), stats: stepStats(facts('val.bind'), 'agent'), rail: '', main: sessTable(SS('val.bind')), right: sessItem }),
  'val.run': () => heldoutView(),
  'val.rebind': () => ({ banner: banner('idle', 'Waits for the end of run 3', `In runs 1 and 2, ${SS('val.rebind').length} sessions wrote new tests for red steps.`), stats: stepStats(facts('val.rebind'), 'agent'), rail: '', main: sessTable(SS('val.rebind')), right: sessItem }),
  'judge.sort': () => {
    const sorts = SS('judge.sort')
    const sOf = (g) => sorts.find((s) => s.sorted?.why && s.sorted.why === g.why)
    const fu = filedBy('final')
    const tOf = (g) => uniq(g.steps.map((x) => STEPS.find((s) => s.id === x.split(' ')[0])?.ticket).filter(Boolean))
    const stopped = sorts.filter((s) => s.name.includes(HRUNS[1].label.slice(6)))
    return {
      banner: banner('wait', `Run 3 is not sorted yet. It has ${n('fail')} red steps so far`, `Run 1 gave ${groups.length} groups from ${groupsRun?.failed.length} red steps. In run 2 the ${stopped.length} sorting sessions were stopped.`),
      stats: stepStats(facts('judge.sort'), 'agent'),
      rail: sec('Follow-ups of run 1', `<p>${trefs(fu.map((t) => t.id))}</p>`) + sec('Note', '<p class="dim">The records do not link a group to its follow-up ticket.</p>'),
      main: `<div class="h4">Groups of run 1</div>` + table([{ h: 'Group' }, { h: 'Cause' }, { h: 'Steps' }, { h: 'Tickets of the steps', w: 'wide' }, { h: 'Why', w: 'wide' }], groups.map((g, i) => ({ attr: `data-item="${i}"`, on: String(i) === S.item, cells: [i + 1, `<b class="cz ${g.cause}">${g.cause}</b>`, g.steps.length, tOf(g).join(' '), `<span class="clip">${esc(g.why)}</span>`] }))) + `<div class="h4 gap">Sessions of run 2, all stopped</div>` + table([{ h: 'Session' }, { h: 'State' }, { h: 'Time used' }, { h: 'Cost' }], stopped.map((s) => ({ attr: `data-item="s${s.id}"`, on: `s${s.id}` === S.item, cells: [esc(sessLabel(s)), `${dot(sessSt(s))}${sessWord(s)}`, dur(s.ms), money(s.costUsd)] }))),
      right: (i) => {
        if (i.startsWith('s')) return sessItem(i.slice(1))
        const g = groups[Number(i)]
        if (!g) return null
        const s = sOf(g)
        return { id: `run 1, group ${Number(i) + 1}`, st: g.cause === 'product' ? 'fail' : 'wait', stText: `cause: ${g.cause}`, title: g.steps[0], banner: banner(g.cause === 'product' ? 'fail' : 'wait', `Cause: ${g.cause}`, `${plural(g.steps.length, 'red step')} with the same error`),
          stats: s ? sessStats(s) : '', body: `<div class="h4">Why</div><p>${esc(g.why)}</p><div class="h4">Steps</div><ul class="slist">${g.steps.map((x) => `<li>${sref('val.run', x.split(' ')[0], x.split(' ')[0])} ${esc(x.split(' ').slice(1).join(' '))}</li>`).join('')}</ul><div class="h4">Error</div><pre class="td-pre">${esc(g.error)}</pre>${s ? logBox(s) : ''}` }
      },
    }
  },
  'judge.judge': () => ({ banner: banner('new', 'The judge is not built', 'Run v0 uses the sorter beside it.'), stats: stepStats(facts('judge.judge'), 'agent'), rail: sec('Note', '<p class="dim">Research: <code>.werk/research/heldout-judge.md</code></p>'), main: `<div class="h4">What it will read: the ${n('fail')} red steps of run 3 so far</div>` + table([{ h: 'Step' }, { h: 'Ticket' }, { h: 'Title' }], STEPS.filter((s) => s.state === 'fail').map((s) => ({ attr: `data-goto="val.run" data-item="${s.id}"`, cells: [s.id, s.ticket, esc(s.title)] }))) }),
  'loop.final': () => filedView('loop.final', 'final', `Run 1 filed ${filedBy('final').length} follow-ups. ${parked.length} are parked`, 'A parked ticket waits for a person. The ticket checks refused it: its text is too long.'),
  'loop.redmain': () => filedView('loop.redmain', 'red-main', `${filedBy('red-main').length} repair tickets for a red main line, all merged`, 'This is the limit for one run.'),
  'loop.flaky': () => filedView('loop.flaky', 'flaky', `${filedBy('flaky').length} tickets for flaky tests, all merged`, 'This is the limit for one run.'),
  'loop.slow': () => filedView('loop.slow', 'slow', `${filedBy('slow').length} tickets for slow checks, all merged`, 'Each came from a case of the run monitor.'),
  'loop.gap': () => ({ banner: banner('none', 'Run v0 filed no ticket for a small gap', 'No record.'), stats: stepStats(facts('loop.gap'), 'program'), rail: '', main: note('A filed ticket shows here as a row, the same as in the other loop steps.') }),
  'loop.person': () => ({ banner: banner('none', 'No person filed rework in run v0', 'No record.'), stats: stepStats(facts('loop.person'), 'person'), rail: '', main: note('A rejected decision or a follow-up record shows here as a row.') }),
  'loop.diagnose': () => ({ banner: banner('wait', `${parked.length} parked tickets wait, with no diagnosis`, 'The records hold no diagnosis session.'), stats: stepStats(facts('loop.diagnose'), 'agent'), rail: sec('From', sref('loop.final', '', '‹ Final-run faults')), main: ticketRows(parked) }),
  'end.collect': () => {
    const f = UI.filter.dec ?? 'all'
    const list = decisions.map((d, i) => ({ ...d, i })).filter((d) => f === 'all' || d.by === f)
    return {
      banner: banner('pass', `${decisions.length} decisions are collected, none is on the map`, 'The review agent will place them before a card is proposed.'),
      stats: stepStats(facts('end.collect'), 'program'), rail: '',
      main: chips('dec', [['all', 'All', decisions.length], ['builder', 'By a builder', decisions.filter((d) => d.by === 'builder').length], ['arbiter', 'By the arbiter', decisions.filter((d) => d.by === 'arbiter').length]]) + table([{ h: 'Time' }, { h: 'Ticket' }, { h: 'By', w: 'wide' }, { h: 'Decision' }, { h: 'Question', w: 'wide' }], list.map((d) => ({ attr: `data-item="${d.i}"`, on: String(d.i) === S.item, cells: [when(d.at), d.ticket, d.by ?? 'builder', `<span class="clip">${esc(d.rule)}</span>`, `<span class="clip">${esc(d.question)}</span>`] }))),
      right: (i) => {
        const d = decisions[Number(i)]
        return d && { id: `${d.ticket} ${d.decision ?? ''}`, st: 'wait', stText: 'not on the map', title: d.question, banner: banner('wait', 'This decision is not on the map', 'It waits for the review agent.'),
          stats: stats([['Started', NR], ['Ended', when(d.at)], ['Time used', NR], ['Sessions', 'part of a pass'], ['Cost', NR], ['Model', NR]]), body: `<p class="refs">Ticket: ${tref(d.ticket)}</p>${TV.decisionsHTML([d])}` }
      },
    }
  },
  'end.review': () => ({ banner: banner('new', 'This agent is being built. It did not run', `${decisions.length} decisions wait for it.`), stats: stepStats(facts('end.review'), 'agent'), rail: sec('Note', '<p class="dim">Research: <code>.werk/research/decision-review.md</code></p>'), main: note('When it runs, this place shows its sessions as a table. A row opens the session with its log. A second table shows each proposal and the decisions in it.') }),
  'end.digest': () => ({ banner: banner('idle', 'No digest is written', 'The digest is written when the run ends.'), stats: stepStats(facts('end.digest'), 'program'), rail: '', main: `<div class="h4">What it will hold, as of now</div>` + table([{ h: 'Item' }, { h: 'Count now' }, { h: 'Where' }], [{ cells: ['Red held-out steps', n('fail'), sref('val.run', '', 'Run the steps ›')] }, { cells: ['Parked tickets', parked.length, sref('loop.diagnose', '', 'Diagnose parked ›')] }, { cells: ['Notes of the run monitor', D.monitor.length, sref('build.monitor', '', 'Run monitor ›')] }, { cells: ['Decisions that are not on the map', decisions.length, sref('end.collect', '', 'Collect decisions ›')] }]) }),
  'end.g2': () => ({ banner: banner('wait', 'Not ready: the final run has not ended', `${STEPS.length - ran - n('not-run')} steps still wait or run.`), stats: stepStats(facts('end.g2'), 'person'), rail: '',
    main: `<div class="td-approve"><b>Approve the build of #v0</b><br>The button is off until the final held-out run ends. <button type="button" class="td-btn" disabled>✓ Approve</button></div><div class="h4">What you will judge, as of now</div>` + table([{ h: 'Item' }, { h: 'Count now' }, { h: 'Where' }], [{ cells: ['Red held-out steps', n('fail'), sref('val.run', '', 'Run the steps ›')] }, { cells: ['Parked tickets', trefs(parked.map((t) => t.id)), sref('loop.final', '', 'Final faults ›')] }, { cells: ['Decisions that are not on the map', decisions.length, sref('end.collect', '', 'Collect decisions ›')] }]) }),
  'end.g3': () => ({ banner: banner('new', 'This gate is not built', 'No record.'), stats: stepStats(facts('end.g3'), 'person'), rail: '', main: note('When it is built, this place shows the measure of the released product and the decision of the person.') }),
}

const ticketRows = (list) => table([{ h: 'Ticket' }, { h: 'State' }, { h: 'Title' }, { h: 'Follows', w: 'wide' }, { h: 'Passes' }, { h: 'Filed', w: 'wide' }], list.map((t) => ({ attr: `data-ticket="${t.id}"`, cells: [t.id, `${dot(t.column === 'done' ? 'pass' : 'park')}${t.column === 'done' ? 'merged' : 'parked'}`, esc(t.title), t.followUpOf ?? '', t.passes, when(t.filedAt)] })))
function filedView(id, kind, sent, sub) {
  const l = filedBy(kind).sort((a, b) => a.id.slice(3) - b.id.slice(3))
  return { banner: banner(l.some((t) => t.column !== 'done') ? 'park' : 'pass', sent, sub), stats: stepStats(facts(id), 'program'), rail: sec('Note', '<p class="dim">A row opens the ticket view.</p>'), main: ticketRows(l) }
}

// ---------- the held-out run: list, groups, step drawer ----------
const HO = { pass: 'pass', fail: 'fail', running: 'run', waiting: 'idle', 'not-run': 'none' }
const HOW = { pass: 'passed', fail: 'red', running: 'running', waiting: 'waiting', 'not-run': 'not run' }
function heldoutView() {
  const f = UI.filter.ho ?? 'attention'
  const match = { attention: (s) => s.state === 'fail' || s.state === 'running', fail: (s) => s.state === 'fail', all: () => true, 'not-run': (s) => s.state === 'not-run' }
  let list = STEPS.filter(match[f])
  if (UI.hoTicket) list = STEPS.filter((s) => s.ticket === UI.hoTicket)
  list = [...list].sort((a, b) => (b.state === 'running') - (a.state === 'running'))
  const tickets = uniq(STEPS.map((s) => s.ticket))
  const tiles = tickets.map((t) => {
    const mine = STEPS.filter((s) => s.ticket === t)
    const red = mine.filter((s) => s.state === 'fail').length
    return `<div class="ho-tile${t === UI.hoTicket ? ' on' : ''}${red ? ' hasred' : ''}"><button type="button" class="ho-tid" data-hot="${t}" title="Show the steps of ${t}">${t.slice(3)}</button>${red ? `<span class="ho-red">${red}×</span>` : '<span></span>'}<span class="ho-dots">${mine.map((s) => `<button type="button" class="ho-dot ${s.state}${s.id === S.item ? ' on' : ''}" data-item="${s.id}" title="${esc(`${s.id} ${HOW[s.state]}: ${s.title}`)}"></button>`).join('')}</span></div>`
  }).join('')
  const runs = table([{ h: 'Run' }, { h: 'Started' }, { h: 'Ended' }, { h: 'Passed' }, { h: 'Red' }, { h: 'Not run' }], HRUNS.map((r) => ({ cells: [`run ${r.n}`, when(r.startedAt), r.endedAt ? when(r.endedAt) : '<span class="pulse"></span> running', r.counts.pass ?? 0, r.counts.fail ?? 0, r.counts['not-run'] ?? 0] })))
  return {
    banner: banner('run', `Run ${RUN.n}: ${ran} of ${STEPS.length} steps ran, ${n('fail')} are red`, `${n('pass')} passed · ${n('running')} running · ${n('waiting')} waiting · ${n('not-run')} not run`, `running ${dur(Date.parse(D.takenAt) - Date.parse(RUN.startedAt))}`),
    stats: stepStats(facts('val.run'), 'program', { end: '<span class="pulse"></span> running' }),
    rail: sec('All runs', runs),
    main: `<div class="ho-bar">${pbar(RUN)}</div><div class="hosplit"><div class="holeft">${chips('ho', [['attention', 'Red and running', STEPS.filter(match.attention).length], ['fail', 'Red', n('fail')], ['not-run', 'Not run', n('not-run')], ['all', 'All', STEPS.length]])}${UI.hoTicket ? `<div class="ho-sub">${tref(UI.hoTicket)} only · <button type="button" class="td-tref" data-hot="">show all</button></div>` : ''}<div class="ho-list">${list.map((s) => `<button type="button" class="ho-row${s.id === S.item ? ' on' : ''}" data-item="${s.id}"><i class="ho-dot ${s.state}"></i><span class="ho-id">${s.id}</span><span class="ho-title">${esc(s.title)}</span><span class="ho-state ${s.state}">${HOW[s.state]}</span></button>`).join('')}</div></div><div class="horight"><div class="h4">All ${STEPS.length} steps, grouped by ticket</div><p class="hokey">${['pass', 'fail', 'running', 'waiting', 'not-run'].map((k) => `<span><i class="ho-dot ${k}"></i>${HOW[k]}</span>`).join('')}</p><div class="ho-grid">${tiles}</div></div></div>`,
    right: (id) => {
      const s = STEPS.find((x) => x.id === id)
      if (!s) return null
      return { id: `step ${s.id}`, st: HO[s.state], stText: HOW[s.state], title: s.title,
        banner: banner(HO[s.state], s.state === 'pass' ? 'The step passed in run 3' : s.state === 'fail' ? 'The step is red in run 3' : s.state === 'running' ? 'The test runs now' : s.state === 'waiting' ? 'The step waits for its turn' : 'The test writer could not run this step', `Run 1: ${HOW[s.past[0]] ?? s.past[0]} · run 2: ${HOW[s.past[1]] ?? s.past[1]} · run 3: ${HOW[s.state]}`),
        stats: stats([['Started', NR, 'A step records its run time, not its start'], ['Ended', NR], ['Time used', s.ms != null ? dur(s.ms) : NR], ['Sessions', 'no agent'], ['Cost', 'no agent'], ['Model', 'no agent']]),
        body: `<p class="refs">Ticket: ${tref(s.ticket)}</p><div class="h4">Scenario</div><pre class="ho-pre">${esc(s.text)}</pre><div class="h4">Output${s.out?.cut ? ` · the last part, ${num(s.out.cut)} earlier lines not shown` : ''}</div>${s.out?.text ? `<pre class="ho-pre">${esc(s.out.text)}</pre>` : note(s.state === 'waiting' || s.state === 'running' ? 'The test has not ended.' : 'No output was kept.')}<p class="dim src">Folder: <code>.werk/heldout/v0/evidence/${esc(RUN.label)}/${esc(s.id)}</code></p>` }
    },
  }
}

// ---------- stage overview: the same table for every stage ----------
function stageView(id) {
  const g = STAGES[id]
  const f = stageFacts(id)
  const rows = g.steps.map((k) => { const x = facts(k); return { attr: `data-go="${k}"`, cells: [`<b>${P[k].name}</b>`, P[k].kind, `${dot(P[k].st)}${WORD[P[k].st]}`, result(k), x.start ? when(x.start) : '', x.ms != null ? dur(x.ms) : '', x.sessions ? num(x.sessions) : '', x.cost != null ? money(x.cost) : ''] } })
  const sent = {
    plan: `${D.plan.planned} tickets planned in ${dur(Date.parse(D.plan.endedAt) - Date.parse(D.plan.startedAt))}`,
    build: `${merged.length} of ${D.tickets.length} tickets merged, ${parked.length} parked. Nothing builds now`,
    val: `Run ${RUN.n}: ${ran} of ${STEPS.length} steps ran, ${n('fail')} red`,
    judge: `Waits for the end of run ${RUN.n}`,
    loop: `${D.tickets.filter((t) => t.followUpOf || t.monitor).length} tickets came back to the build. ${parked.length} are parked`,
    end: `${decisions.length} decisions wait`,
    gates: 'Both gates wait',
  }[id]
  return {
    banner: banner(g.st, sent, {
      plan: `One plan, from ${when(D.plan.startedAt)} to ${when(D.plan.endedAt)}.`,
      build: `${redMerges.length} merge tries and ${redFull.length} full test runs were red on the way.`,
      val: `${n('pass')} passed · ${n('running')} running · ${n('waiting')} waiting · ${n('not-run')} not run`,
      judge: `Run 1 gave ${groups.length} groups. In run 2 the sorting was stopped.`,
      loop: `Final faults ${filedBy('final').length}, red main ${filedBy('red-main').length}, flaky tests ${filedBy('flaky').length}, slow checks ${filedBy('slow').length}.`,
      end: 'The review agent is not built.',
      gates: 'G2 waits for the final run. G3 is not built.',
    }[id]),
    stats: stats([['Started', f.start ? when(f.start) : NR], ['Ended', g.st === 'run' ? '<span class="pulse"></span> running' : f.end ? when(f.end) : NR], ['Time used', f.ms != null ? dur(f.ms) : NR], ['Sessions', f.sessions ? num(f.sessions) : 'no agent'], ['Cost', f.cost != null ? money(f.cost) : 'no agent'], ['Model', f.models.length ? models(f.models) : 'no agent']]),
    rail: sec('Steps', `<ul class="steplinks">${g.steps.map((k) => `<li>${dot(P[k].st)}${sref(k, '', P[k].name)}</li>`).join('')}</ul>`),
    main: table([{ h: 'Step' }, { h: 'Kind' }, { h: 'State' }, { h: 'Result' }, { h: 'Started', w: 'wide' }, { h: 'Time used' }, { h: 'Sessions', w: 'wide' }, { h: 'Cost' }], rows),
  }
}

// ---------- tickets: the board and the ticket view of today ----------
function cardHTML(t) {
  const retries = Math.max(0, t.passes - 1)
  const badges = [
    retries > 1 ? `<span class="tb tb-retry" title="${retries} retries">↻${retries}</span>` : '',
    t.openBlockers?.length ? `<span class="tb tb-block" title="blocked by ${esc(t.openBlockers.join(', '))}">⊘${t.openBlockers.length}</span>` : '',
    t.column === 'done' && t.heldOutRed ? '<span class="tb tb-heldout" title="The held-out set went red after this merge">held-out</span>' : '',
    t.column === 'done' && t.heldOutNotRun.length ? '<span class="tb tb-notrun">not run</span>' : '',
    '<span class="tb tb-plan" title="Planned from #v0">◆</span>',
  ].join('')
  return `<div class="tcard${t.id.replace('/', '-') === S.item ? ' sel' : ''}" data-ticket="${t.id}"><div class="tc-head"><span class="tc-id">${t.id}</span><span class="tc-icons">${badges}</span></div><span class="tc-title" title="${esc(t.title)}">${esc(t.title)}</span></div>`
}
const COLS = ['blocked', 'ready', 'building', 'merging', 'done']
const boardHTML = () => `<div class="board"><div class="bcols">${COLS.map((c) => `<section class="bcol"><h3>${c}<span class="bcount">${D.columns[c].length}</span></h3><div class="bcards">${D.columns[c].map((id) => cardHTML(T.get(id))).join('') || '<span class="dim empty">no ticket</span>'}</div></section>`).join('')}</div></div>`

const ticketSessions = (id) => D.sessions.filter((s) => s.ticket === id && s.step.startsWith('build'))
function ticketDrawer(t) {
  const pipe = D.pipes[t.id]
  const all = ticketSessions(t.id), work = all.filter((s) => s.step === 'build.tickets'), calls = all.filter((s) => s.step === 'build.overseer')
  if (!UI.sel) UI.sel = TV.defaultSel(pipe)
  const ctx = { tickets: T, ref: (c) => `<span class="ref">#${esc(c)}</span>`, outputs: new Map(Object.entries(D.outputs)), reports: new Map(Object.entries(D.reports)), render: (x) => MD.md(x, () => false), base: '', now: Date.parse(D.takenAt) }
  const text = t.text ?? {}
  const box = (x) => x.replace(/^(\s*[-*]\s+)\[ \]\s+/gm, '$1☐ ').replace(/^(\s*[-*]\s+)\[[xX]\]\s+/gm, '$1☑ ')
  const red = t.heldOutRed ? `<p class="td-heldout">held-out red — ${t.heldOutFailed.length} failed</p><ul class="td-heldout-list">${t.heldOutFailed.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${t.followUps?.length ? `<p>Follow-up: ${trefs(t.followUps)}</p>` : ''}` : ''
  const notRun = t.heldOutNotRun.length ? `<p class="td-notrun">not run — ${t.heldOutNotRun.length}</p><ul class="td-notrun-list">${t.heldOutNotRun.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''
  const merge = t.lastMerge?.green ? `<p>merged at <code>${esc(t.lastMerge.commit?.slice(0, 8) ?? '')}</code></p>` : t.lastMerge ? `<p class="td-red">merge red${t.lastMerge.cmd ? `: <code>${esc(t.lastMerge.cmd)}</code>` : ''}</p>` : ''
  const steps = STEPS.filter((s) => (t.steps ?? []).includes(s.id) || s.ticket === t.id)
  const content = [
    sec('Brief', `<div class="td-slice body">${text.body ? MD.md(box(text.body), () => false) : '<p class="dim">The ticket file is missing or has no text.</p>'}</div>`),
    sec('Dependencies', TV.miniHTML(t, T)),
    sec('Cited cards', (text.cites ?? []).map(ctx.ref).join(' ')),
    sec('Touches', text.touches?.length ? `<p>${text.touches.map(esc).join(', ')}</p>` : ''),
    sec('Plan', `<p>${sref('plan', '', 'plan #v0')}</p>`),
    sec('Follow-up of', t.followUpOf ? `<p>${tref(t.followUpOf)}</p>${t.steps?.length ? `<p class="dim">to make green: ${t.steps.map((x) => `<code>${esc(x)}</code>`).join(' ')}</p>` : ''}` : ''),
    sec('Decisions made by the agent', TV.decisionsHTML(t.decisions, { ref: ctx.ref })),
    sec('Reason', t.reason ? `<p>${esc(t.reason)}</p>` : ''),
    sec('Merge', merge),
    sec('Held-out', red + notRun),
    sec('Stories', text.stories?.length ? `<p>${text.stories.map(esc).join(', ')}</p>` : '<p class="dim">none — an internal ticket</p>'),
  ].join('')
  const records = [
    sec('Sessions', work.length || calls.length ? `<ul class="slinks">${work.map((s) => `<li><button type="button" class="td-tref" data-sess="${s.id}">${dot(sessSt(s))}${esc(s.name)}</button> <span class="dim">${dur(s.ms)} · ${money(s.costUsd)}</span></li>`).join('')}</ul>${calls.length ? `<p class="dim">${plural(calls.length, 'overseer call')}, ${money(sum(calls, (s) => s.costUsd))}: ${sref('build.overseer', '', 'Overseer ›')}</p>` : ''}` : '<p class="dim">No session is recorded.</p>'),
    sec('Held-out steps, run 3', steps.length ? `<ul class="slinks">${steps.map((s) => `<li>${dot(HO[s.state])}${sref('val.run', s.id, s.id)} <span class="dim">${HOW[s.state]}${s.ticket !== t.id ? ` · of ${s.ticket}` : ''}</span></li>`).join('')}</ul>` : ''),
  ].join('')
  const st = t.column === 'done' ? 'pass' : 'park'
  const none = '<i class="nr">no session ran</i>'
  const stat = stats([
    ['Started', work.length ? when(work.map((s) => s.startedAt).sort()[0]) : none], ['Ended', work.length ? when(work.map((s) => s.endedAt).sort().at(-1)) : none], ['Time used', work.length ? dur(sum(work, (s) => s.ms)) : none],
    ['Sessions', num(work.length)], ['Cost', work.length ? money(sum(work, (s) => s.costUsd)) : none, 'Without the overseer calls'], ['Model', work.length ? models(uniq(work.map((s) => s.model).filter(Boolean))) : none],
  ])
  const rs = S.sess != null ? sessRight(sessById(S.sess), 3) : null
  const local = (h) => h.replace(/\/api\/ticket\/report-file\?id=[^&"]*(?:&amp;|&)dir=([^&"]*)(?:&amp;|&)name=([^"&]*)/g, (_, dir, name) => `../../../${decodeURIComponent(dir).replace(/^\.werk\//, '')}/${name}`)
  const row = UI.sel ? TV.rowsOf(pipe)[UI.sel.p] : null
  const prefix = row && { impl: 'pass-', grader: 'grade-', 'review:review': 'review-', 'review:visual': 'visual-', resolve: 'resolve-' }[UI.sel.k]
  const made = prefix ? work.filter((s) => s.name.startsWith(prefix) && s.build === row.att.build && s.pass === row.p) : []
  const open_ = made.map((s) => `<button type="button" class="slog" data-sess="${s.id}">session ${esc(s.name)} · log ›</button>`).join('')
  // a merged ticket opens on its report, a ticket with passes on its pipeline, a ticket with none on its text
  const rep = TV.reportOf(pipe)
  const hasRows = TV.rowsOf(pipe).length > 0
  const tab = S.tab ?? (t.column === 'done' && rep ? 'report' : hasRows ? 'pipeline' : 'ticket')
  const pipeHTML = () => {
    if (!hasRows) return TV.noBuildHTML(t, !!pipe, !!pipe?.error)
    const detail = TV.detailHTML(pipe, UI.sel, ctx).replace('<div class="db">', `<div class="db">${open_ ? `<p class="slogs">${open_}</p>` : ''}`)
    return `${TV.tabsHTML(pipe, UI.sel)}${TV.pipelineHTML(pipe, UI.sel)}${detail}`
  }
  const panel = tab === 'ticket' ? `<div class="sect td-side tpanel">${content}</div>`
    : tab === 'pipeline' ? `<div class="sect"><div class="tv-build">${local(pipeHTML())}</div></div><div class="sect td-side tpanel records">${records}</div>`
    : `<div class="sect"><div class="tv-build rpanel">${local(TV.reportHTML(t.id, rep, rep ? ctx.reports.get(rep.dir) : undefined, ctx))}</div></div>`
  const bar = `<div class="dtabs" role="tablist">${TABS.map(([k, w]) => `<button type="button" role="tab" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}" data-dtab="${k}">${w}</button>`).join('')}</div>`
  return `<div class="tdraw">${head({ id: t.id, st, stText: t.column === 'done' ? 'merged' : 'parked', title: t.title, level: 2 })}
    <div class="tbody">${split(`${TV.bannerHTML(t, pipe, ctx)}<div class="sect">${stat}</div>${bar}${panel}`, rs, { teaser: 'ticket', level: 3 })}</div></div>`
}

// ---------- the right drawer and its teaser ----------
function rightHTML(r) {
  return `<div class="rdraw">${head({ id: esc(r.id), st: r.st, stText: r.stText, title: r.title, level: r.level ?? 2 })}<div class="rbody">${r.banner}${r.stats ? `<div class="sect">${r.stats}</div>` : ''}<div class="sect">${r.body}</div></div></div>`
}
function split(left, r, { teaser, level = 2 }) {
  // the narrow teaser is the closed form of the list: clicking it closes the drawer next to it
  if (!r) return `<div class="split"><div class="left">${left}</div></div>`
  const big = level === 3 ? S.big3 : S.big2
  return `<div class="split has${big ? ' bigR' : ''}">${big ? `<button type="button" class="teaser vert" data-close="${level}" title="Close the drawer and show the ${teaser} again"><span>‹ ${teaser}</span></button>` : ''}<div class="left"${big ? ' hidden' : ''}>${left}</div>${rightHTML(r)}</div>`
}

// ---------- the flow: what is before and after each step ----------
const FLOW = [['plan.spec', 'plan.outline'], ['plan.outline', 'plan.bodies'], ['plan.bodies', 'plan.review'], ['plan.review', 'plan.checks'], ['plan.spec', 'plan.cards'], ['plan.checks', 'plan.g1'], ['plan.checks', 'build.tickets'],
  ['build.tickets', 'build.merge'], ['build.merge', 'build.full'], ['build.full', 'build.monitor'], ['build.tickets', 'val.freshen'], ['val.freshen', 'val.bind'], ['val.bind', 'val.run'], ['val.run', 'val.rebind'],
  ['val.run', 'judge.sort'], ['judge.sort', 'judge.judge'], ['judge.sort', 'loop.final'], ['build.full', 'loop.redmain'], ['build.monitor', 'loop.flaky'], ['build.monitor', 'loop.slow'], ['loop.final', 'loop.diagnose'],
  ['loop.final', 'build.tickets'], ['loop.redmain', 'build.tickets'], ['loop.flaky', 'build.tickets'], ['loop.slow', 'build.tickets'], ['judge.judge', 'end.collect'], ['end.collect', 'end.review'], ['end.review', 'end.digest'], ['end.digest', 'end.g2'], ['end.g2', 'end.g3']]
function neighbours(id) {
  const link = (k) => `<li>${dot(P[k].st)}${sref(k, '', P[k].name)}</li>`
  const before = FLOW.filter((e) => e[1] === id).map((e) => e[0]), after = FLOW.filter((e) => e[0] === id).map((e) => e[1])
  return (before.length ? sec('Before', `<ul class="steplinks">${before.map(link).join('')}</ul>`) : '') + (after.length ? sec('After', `<ul class="steplinks">${after.map(link).join('')}</ul>`) : '') + (id === 'build.overseer' ? sec('Runs beside', `<ul class="steplinks">${link('build.tickets')}</ul>`) : '')
}
const about = (id) => sec('About', `<p>${P[id].about}</p><p class="dim">Done by: ${P[id].kind === 'person' ? 'a person' : P[id].kind === 'agent' ? 'agents' : 'the program'}</p>`) + neighbours(id)

// ---------- the bottom drawer ----------
function drawerHTML() {
  if (!S.sec) return ''
  const id = S.sec
  if (id === 'build.tickets') {
    const t = S.item && T.get(S.item.replace('-', '/'))
    const h = head({ id: 'v0 · build + merge / tickets', st: P[id].st, title: 'Tickets', level: 1 })
    if (!t) {
      const f = facts(id)
      return `${h}<div class="tv-grid ${UI.boardRail ? '' : 'rail-off'}"><aside class="td-side tv-rail"><button type="button" class="railbtn" data-boardrail title="Show or hide the rail">${UI.boardRail ? '⟨' : '⟩'}</button><div class="td-sidebody">${about(id)}</div></aside><div class="tv-main"><div class="boardwrap">${banner('park', `${merged.length} of ${D.tickets.length} tickets are merged, ${parked.length} are parked. Nothing builds now`, 'Open a card to see its build.')}<div class="sect">${stepStats(f, 'agent')}</div><div class="sect grow">${boardHTML()}</div></div></div></div>`
    }
    const bt = S.big2
    return `${h}<div class="tickets-open">${bt ? `<button type="button" class="teaser flat" data-close="2" title="Close the ticket and show the board again"><span>‹ board</span>${COLS.map((c) => `<em>${c} <b>${D.columns[c].length}</b></em>`).join('')}</button>` : `<div class="boardmini">${boardHTML()}</div>`}${ticketDrawer(t)}</div>`
  }
  const isStage = !!STAGES[id] && !P[id]
  const v = isStage ? stageView(id) : VIEWS[id]()
  const g = isStage ? STAGES[id] : P[id]
  const path = isStage ? `v0 · ${g.name.toLowerCase()}` : `v0 · ${STAGES[stageOf(id)].name.toLowerCase()} / ${g.name.toLowerCase()}`
  const r = S.item && v.right ? v.right(S.item) : null
  const off = UI.railOff || !!r
  return `${head({ id: path, live: g.st === 'run', st: g.st, title: g.name, level: 1 })}
    <div class="tv-grid ${off ? 'rail-off' : ''}">${railWrap((isStage ? sec('About', `<p>${g.about}</p>`) : about(id)) + (v.rail ?? ''))}
    <div class="tv-main">${split(`${v.banner}<div class="sect">${v.stats}</div><div class="sect content">${v.main}</div>`, r, { teaser: `${g.name.toLowerCase()} list` })}</div></div>`
}

// ---------- the page without a drawer ----------
function nowHTML() {
  const run = STEPS.find((s) => s.state === 'running')
  const row = (st, a, b, go_) => `<button type="button" class="nrow" ${go_}>${ico(st)}<span><b>${a}</b><small>${b}</small></span><i>›</i></button>`
  const stagesRows = Object.entries(STAGES).map(([k, g]) => { const f = stageFacts(k); return { attr: `data-go="${k}"`, cells: [`<b>${g.name}</b>`, `${dot(g.st)}${WORD[g.st]}`, f.start ? when(f.start) : '', f.ms != null ? dur(f.ms) : '', f.sessions ? num(f.sessions) : '', f.cost != null ? money(f.cost) : ''] } })
  return `<div class="now">
    <div class="nbox"><h3>Runs now</h3>${row('run', `Final held-out run ${RUN.n}`, `${ran} of ${STEPS.length} steps ran${run ? `, step ${run.id} runs` : ''}`, 'data-go="val.run"')}<p class="dim">No agent session runs now.</p></div>
    <div class="nbox"><h3>Waits for you</h3>${parked.map((t) => row('park', `${t.id} is parked`, esc(t.title), `data-ticket="${t.id}"`)).join('')}${row('wait', `${D.monitor.length} notes of the run monitor`, esc(D.monitor.at(-1)?.text ?? ''), 'data-go="build.monitor"')}</div>
    <div class="nbox wide"><h3>Run v0 by stage · ${money(runCost)} in ${num(D.sessions.length)} sessions</h3>${table([{ h: 'Stage' }, { h: 'State' }, { h: 'Started' }, { h: 'Time used' }, { h: 'Sessions' }, { h: 'Cost' }], stagesRows)}</div>
  </div>`
}

const teaserMap = () => `<button type="button" class="teaser map-t" data-close="1" title="Close the drawer and show the run map again"><span>‹ run map</span>${['plan', 'build', 'val', 'judge', 'loop', 'end', 'gates'].map((k) => `<em class="${stageOf(S.sec) === k || S.sec === k ? 'on' : ''}">${dot(STAGES[k].st)}${STAGES[k].name}</em>`).join('')}</button>`

let drawnKey = ''
function draw() {
  const keep = [...document.querySelectorAll('.tv-main .left, .rbody, .tv-rail, .ho-list, .horight, .boardmini .bcards, .boardwrap')].map((e) => [e.className, e.scrollTop])
  const key = `${S.sec}/${S.item}/${S.tab}`
  $('#hdr').innerHTML = `<div class="hrow"><span class="proj">iqaluit ▾</span><a href="#">Home</a><span>›</span><a href="#">${esc(D.title)}</a></div><div class="hbar"><h1>Run v0</h1>${badge('run', 'final held-out run')}<span class="st">snapshot ${when(D.takenAt)} · ${D.tier} tier · ${D.runStarts.length} starts · ${money(runCost)}</span><span class="ticket-drawer legend">${[['pass', 'done'], ['run', 'running'], ['wait', 'waits or parked'], ['fail', 'failed'], ['idle', 'not started']].map(([k, w]) => `<span>${ico(k)}${w}</span>`).join('')}<span><i class="dashbox"></i>not in this run</span></span><div class="vt">${['Map', 'Graph', 'Diagram', 'Board', 'Flow', 'Measure'].map((v) => `<span class="${v === 'Board' ? 'on' : ''}">${v}</span>`).join('')}</div></div>`
  $('#top').innerHTML = S.sec && S.big ? teaserMap() : mapHTML()
  const dr = $('#drawer')
  dr.hidden = !S.sec
  dr.innerHTML = drawerHTML()
  $('#below').innerHTML = S.sec ? '' : nowHTML()
  $('#app').className = `ticket-drawer ${S.sec ? (S.big ? 'open big' : 'open') : 'closed'}`
  if (key === drawnKey) for (const [c, top] of keep) { const e = [...document.getElementsByClassName(c)][0]; if (e && c !== 'td-sidebody') e.scrollTop = top }
  drawnKey = key
  fitBoard()
  for (const l of dr.querySelectorAll('.td-log')) l.scrollTop = l.scrollHeight
  requestAnimationFrame(() => { wires(); LINES.drawLines(dr) })
}
/** As today: with a ticket open, each column shows at most two cards and scrolls the rest. */
function fitBoard() {
  for (const list of document.querySelectorAll('.boardmini .bcards')) {
    const c = list.querySelectorAll('.tcard')
    if (c.length > 2) list.style.maxHeight = `${Math.ceil(c[1].getBoundingClientRect().bottom - list.getBoundingClientRect().top) + 2}px`
  }
}

// ---------- closing: the innermost drawer first ----------
function close(level) {
  if (level === 3) return go({ sess: null, big3: false })
  if (level === 2) return go({ item: null, big2: false, big3: false, sess: null, big: S.sec === 'build.tickets' ? false : S.big })
  go({ sec: null, item: null, big: false, big2: false, big3: false, sess: null })
}

document.addEventListener('click', (e) => {
  const x = e.target.closest('[data-close],[data-big],[data-dtab],[data-rail],[data-boardrail],[data-filter],[data-hot],[data-sess],[data-ticket],[data-goto],[data-item],[data-go],[data-row],[data-k],a')
  if (!x) return
  if (x.tagName === 'A') { if (x.getAttribute('href') !== '#') e.preventDefault(); else { e.preventDefault(); close(1) } return }
  const d = x.dataset
  if (d.close) return close(Number(d.close))
  if (d.big) return go(d.big === '1' ? { big: !S.big } : d.big === '2' ? { big2: !S.big2 } : { big3: !S.big3 })
  if (d.dtab) return go({ tab: d.dtab })
  if ('boardrail' in d) { UI.boardRail = !UI.boardRail; return draw() }
  if ('rail' in d) { UI.railOff = x.closest('.tv-grid').classList.contains('rail-off') ? false : true; x.closest('.tv-grid').classList.toggle('rail-off'); x.textContent = x.closest('.tv-grid').classList.contains('rail-off') ? '⟩' : '⟨'; return requestAnimationFrame(() => LINES.drawLines($('#drawer'))) }
  if (d.filter) { UI.filter[d.filter] = d.v; UI.hoTicket = null; return draw() }
  if ('hot' in d) { UI.hoTicket = d.hot || null; return draw() }
  if (d.sess) return go({ sess: Number(d.sess), big3: false })
  if (d.ticket) return openTicket(d.ticket)
  if (d.goto) return open(d.goto, d.item || null)
  if (d.item !== undefined && d.item !== '') return go({ item: d.item, sess: null })
  if (d.go) return open(d.go)
  if (d.row !== undefined) { const t = T.get(S.item.replace('-', '/')); UI.sel = TV.boxDefault(D.pipes[t.id], Number(d.row)); return draw() }
  if (d.k !== undefined) { UI.sel = { p: Number(d.p), k: d.k }; return draw() }
})
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !S.sec) return; close(S.sess != null ? 3 : S.item ? 2 : 1) })
addEventListener('hashchange', readHash)
addEventListener('resize', () => { fitBoard(); wires(); LINES.drawLines($('#drawer')) })
readHash()
