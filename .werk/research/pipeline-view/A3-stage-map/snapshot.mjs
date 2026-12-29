// Builds data.js from one frozen copy of the records of run v0. Run:
//   bun snapshot.mjs <folder with the frozen copy>
// The frozen folder holds board.json (the board API), pipeline.jsonl, board.jsonl, run-v0.log,
// the three held-out index files, tp/<n>.json (ticket pipelines) and taken-at.txt.
import fs from 'fs'
const root = '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit'
const S = process.argv[2] ?? '/tmp/pipeline-view-data/snap-a3'
const { summarizeLogLine, logLineTime } = await import(root + '/src/board-text.ts')

const takenAt = fs.readFileSync(`${S}/taken-at.txt`, 'utf8').trim()
const read = (p) => fs.readFileSync(p, 'utf8')
const lines = (p) => (fs.existsSync(p) ? read(p).split('\n').filter((l) => l.trim()) : [])
const jsonl = (p) => lines(p).flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } })
const abs = (p) => (p.startsWith('/') ? p : `${root}/${p}`)
const tail = (path, n) => {
  if (!path || !fs.existsSync(abs(path))) return null
  const all = read(abs(path)).replace(/\x1b\[[0-9;]*m/g, '').trimEnd().split('\n')
  return { text: all.slice(-n).join('\n').slice(-6000), cut: Math.max(0, all.length - n) }
}

const rows = jsonl(`${S}/pipeline.jsonl`).filter((r) => r.at <= takenAt)
const events = jsonl(`${S}/board.jsonl`).filter((r) => r.at <= takenAt)
const B = JSON.parse(read(`${S}/board.json`))

// ---------- sessions ----------
const KINDS = [
  [/^spec-writer$/, 'plan.spec', 'Spec writer'],
  [/^outline-writer$/, 'plan.outline', 'Outline writer'],
  [/^body-writer-\d+$/, 'plan.bodies', 'Body writer'],
  [/^ticket-reviewer(-\d+)?$/, 'plan.review', 'Ticket reviewer'],
  [/^overseer-\d+$/, 'build.overseer', 'Overseer'],
  [/^pass-\d+$/, 'build.tickets', 'Builder'],
  [/^grade-\d+$/, 'build.tickets', 'Grader'],
  [/^review-\d+$/, 'build.tickets', 'Code review'],
  [/^visual-\d+$/, 'build.tickets', 'Visual judge'],
  [/^resolve-/, 'build.tickets', 'Conflict resolver'],
  [/^arbiter-/, 'build.tickets', 'Arbiter'],
  [/^heldout-author-\d+$/, 'build.tickets', 'Step author'],
  [/^heldout-binder-(own|gate)-/, 'build.tickets', 'Test writer (ticket)'],
  [/^heldout-binder-final-\d+-rebind$/, 'val.rebind', 'Test writer (rebind)'],
  [/^heldout-binder-final-/, 'val.bind', 'Test writer'],
  [/^heldout-sort-final-/, 'judge.sort', 'Red-step sorter'],
  [/^monitor-judge-\d+$/, 'build.monitor', 'Monitor judge'],
]
const started = new Map()
for (const r of rows) if (r.type === 'step.started') {
  const p = r.payload
  started.set(`${p.build}|${p.name}|${p.pass ?? ''}`, r.at)
}
const jsonIn = (t) => { try { return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)) } catch { return null } }
const sessions = []
for (const r of rows) {
  const p = r.payload
  if (r.type !== 'step.ended' || p.step !== 'session') continue
  const kind = KINDS.find(([re]) => re.test(p.name))
  if (!kind) continue
  const [, step, role] = kind
  const file = p.file ? abs(p.file) : null
  const raw = file ? lines(file) : []
  const s = {
    id: sessions.length, name: p.name, step, role, ticket: p.ticket, pass: p.pass, build: p.build,
    startedAt: started.get(`${p.build}|${p.name}|${p.pass ?? ''}`) ?? new Date(Date.parse(r.at) - (p.ms ?? 0)).toISOString(),
    endedAt: r.at, ms: p.ms, costUsd: p.costUsd, turns: p.turns, tokens: p.tokens, result: p.result, error: p.error, file: p.file,
  }
  if (s.startedAt > s.endedAt) s.startedAt = new Date(Date.parse(r.at) - (p.ms ?? 0)).toISOString()
  const init = raw.slice(0, 40).find((l) => l.includes('"subtype":"init"'))
  if (init) try { s.model = JSON.parse(init).model } catch {}
  const last = raw.findLast((l) => l.includes('"type":"result"'))
  let final = ''
  if (last) try { final = JSON.parse(last).result ?? '' } catch {}
  if (step === 'build.overseer') {
    const v = jsonIn(final) ?? {}
    s.check = p.file?.includes('/ask-') ? 'permission' : 'progress'
    s.verdict = 'allow' in v ? (v.allow ? 'allowed' : 'denied') : 'looping' in v ? (v.looping ? 'looping' : 'moving') : 'no verdict'
    s.reason = String(v.comment ?? v.reason ?? '').slice(0, 320)
  } else {
    const long = !step.startsWith('build.tickets')
    const log = []
    for (const l of long ? raw : raw.slice(-160)) {
      if (/"type":"(rate_limit_event|control_request|control_response|keep_alive|tool_progress)"/.test(l)) continue
      const text = summarizeLogLine(l)
      if (text) log.push([logLineTime(l) ?? '', text.slice(0, long ? 260 : 180)])
    }
    const keep = long ? 160 : 12
    s.logCut = long ? Math.max(0, log.length - keep) : undefined
    s.log = log.slice(-keep)
    s.final = final.slice(0, long ? 4000 : 500)
    if (step === 'judge.sort') s.sorted = jsonIn(final)
    if (step === 'build.monitor') s.judged = jsonIn(final)
  }
  if (step === 'plan.review') try { s.findings = JSON.parse(final.slice(final.indexOf('['), final.lastIndexOf(']') + 1)) } catch {}
  if (step === 'plan.bodies' || step === 'plan.review') {
    const ev = raw.flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } })
    const failed = new Set()
    for (const e of ev) if (e.type === 'user') for (const c of [].concat(e.message?.content ?? [])) if (c.type === 'tool_result' && c.is_error) failed.add(c.tool_use_id)
    const wrote = new Set()
    for (const e of ev) if (e.type === 'assistant') for (const c of e.message.content) {
      if (c.type !== 'tool_use' || failed.has(c.id)) continue
      const m = (c.name === 'Write' || c.name === 'Edit') && /\/tickets\/v0\/(\d+)\.md$/.exec(c.input.file_path ?? '')
      if (m) wrote.add(m[1])
      // A writer can also change a ticket with a script in a shell call: the script names the file as p='NN.md'.
      if (c.name === 'Bash') for (const x of String(c.input.command).matchAll(/p\s*=\s*['"](\d+)\.md['"]/g)) { wrote.add(x[1]); s.scripted = true }
    }
    s.wrote = [...wrote].sort((a, b) => a - b).map((n) => `v0/${n}`)
  }
  sessions.push(s)
}
sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt)).forEach((s, i) => (s.id = i))
const firstReview = sessions.find((s) => s.name === 'ticket-reviewer')
for (const s of sessions) if (s.step === 'plan.bodies') s.rewrite = s.startedAt > firstReview.startedAt

// ---------- run events ----------
const ev = (t) => events.filter((r) => r.type === t).map((r) => ({ at: r.at, ...r.payload }))
const planned = Object.fromEntries(ev('ticket.planned').map((p) => [p.id, p]))
const fullRuns = ev('run.full-suite').map((r) => ({
  at: r.at, ticket: r.ticket, commit: r.commit, ms: r.ms, failed: r.failed ?? [],
  checks: r.checks.map((c) => ({ cmd: c.cmd, ms: c.ms, ok: c.ok, flaky: c.flaky, file: c.file, out: tail(c.file, c.ok ? 3 : 45) })),
}))
const merges = ev('ticket.merge').map((m) => ({ at: m.at, ticket: m.id, green: m.green, commit: m.commit, branch: m.branch, cmd: m.cmd, code: m.code, detail: m.detail?.slice(-2500) }))
const mergeMs = new Map()
for (const r of rows) if (r.type === 'step.ended' && r.payload.step === 'merge') {
  const l = mergeMs.get(r.payload.ticket) ?? []
  l.push({ at: r.at, ms: r.payload.ms }); mergeMs.set(r.payload.ticket, l)
}
for (const m of merges) m.ms = mergeMs.get(m.ticket)?.findLast((x) => x.at <= m.at)?.ms

// ---------- run summaries in the run log ----------
const L = read(`${S}/run-v0.log`).split('\n')
const summaries = []
for (let i = 0; i < L.length; i++) if (L[i] === '{') {
  let j = i
  while (j < L.length && L[j] !== '}') j++
  try { summaries.push(JSON.parse(L.slice(i, j + 1).join('\n'))) } catch {}
  i = j
}
const sortRuns = summaries.flatMap((s) => s.heldout ?? [])

// ---------- held-out ----------
const LABELS = ['final-1798531372735', 'final-1798557652071', 'final-1798565546746']
const index = LABELS.map((l) => JSON.parse(read(`${S}/${l}.json`)))
const heldRuns = index.map((x, i) => ({
  n: i + 1, label: x.label, startedAt: x.startedAt, endedAt: x.endedAt,
  counts: x.steps.reduce((a, s) => ((a[s.state] = (a[s.state] ?? 0) + 1), a), {}),
}))
const cur = index.at(-1)
const past = index.slice(0, -1).map((x) => new Map(x.steps.map((s) => [s.id, s.state])))
const steps = cur.steps.map((s) => {
  const ended = s.state === 'pass' || s.state === 'fail'
  const out = ended && s.files.includes('output.txt') ? tail(`.werk/heldout/v0/evidence/${cur.label}/${s.id}/output.txt`, s.state === 'fail' ? 90 : 8) : null
  return { id: s.id, ticket: s.ticket, title: s.title, text: s.text, state: s.state, ms: ended ? s.ms : undefined, files: ended ? s.files : [], out, past: past.map((m) => m.get(s.id) ?? 'no record') }
})

// ---------- tickets, pipelines, reports, check outputs ----------
const outputs = {}
const reports = {}
const pipes = {}
const tickets = B.tickets.map((t) => {
  const n = t.id.split('/')[1]
  const pipe = JSON.parse(read(`${S}/tp/${n}.json`))
  for (const a of pipe.attempts ?? []) for (const ps of a.passes) for (const b of ps.boxes) {
    const d = b.detail
    if (d?.kind === 'check' && d.outputFile) outputs[d.outputFile] = tail(d.outputFile, b.state === 'fail' ? 45 : 3) ?? { text: null }
    if (d?.kind === 'review') for (const f of d.findings ?? []) for (const k of ['impact', 'fix']) if (f[k]) f[k] = String(f[k]).slice(0, 320)
  }
  const rep = (pipe.attempts ?? []).flatMap((a) => a.passes).findLast((p) => p.report)?.report
  if (rep) {
    const dir = abs(rep)
    reports[rep] = fs.existsSync(`${dir}/report.md`)
      ? { text: read(`${dir}/report.md`).slice(0, 7000), files: fs.readdirSync(dir).filter((f) => f !== 'report.md') }
      : { text: null, files: [] }
  }
  pipes[t.id] = pipe
  const p = planned[t.id] ?? {}
  return {
    id: t.id, title: t.title, column: t.column, since: t.since, blockedBy: t.blockedBy, openBlockers: t.openBlockers, after: t.after, passes: t.passes, live: t.live, archived: t.archived,
    followUpOf: t.followUpOf, followUps: t.followUps, monitor: p.monitor, filedAt: p.at, steps: t.steps, reason: t.reason, stuck: t.stuck, run: t.run,
    heldOutRed: t.heldOutRed, heldOutFailed: t.heldOutFailed ?? [], heldOutNotRun: t.heldOutNotRun ?? [], lastMerge: t.lastMerge && { ...t.lastMerge, detail: t.lastMerge.detail?.slice(-600) }, lastEnd: t.lastEnd,
    decisions: t.decisions ?? [], text: t.text,
  }
})

const data = {
  takenAt, run: 'v0',
  title: "werk v0 is a smaller werk, built from scratch by werk's own pipeline",
  live: B.plans[0]?.state, tier: B.runs.v0?.tier, told: B.runs.v0?.told ?? [], columns: B.columns,
  runStarts: ev('run.started').map((r) => r.at), runEnds: ev('run.ended').map((r) => r.at),
  plan: B.plans[0] && { startedAt: B.plans[0].startedAt, endedAt: B.plans[0].endedAt, result: B.plans[0].result, detail: B.plans[0].detail, planned: B.plans[0].planned.length },
  planSteps: ev('plan.step'),
  planCards: JSON.parse(read(root + '/.werk/specs/v0.decisions.json')).map((c) => ({ id: c.id, title: c.title, why: c.why, body: c.body })),
  sessions, fullRuns, merges, monitor: ev('run.monitor'), judged: ev('run.judged'), sortRuns,
  heldout: { runs: heldRuns, steps },
  tickets, pipes, reports, outputs,
}
// No secret leaves the records: redact token shapes in every string.
const clean = (s) => s.replace(/(token=|Bearer |token: )[A-Za-z0-9._-]{12,}/gi, '$1[removed]').replace(/sk-ant-[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]+|xox[abp]-[A-Za-z0-9-]+|AKIA[0-9A-Z]{16}/g, '[removed]')
const out = JSON.stringify(data, (k, v) => (typeof v === 'string' ? clean(v) : v))
fs.writeFileSync(import.meta.dir + '/data.js', 'window.DATA=' + out.replace(/</g, '\\u003c') + '\n')
const by = sessions.reduce((a, s) => { const x = (a[s.step] ??= [0, 0]); x[0]++; x[1] += s.costUsd ?? 0; return a }, {})
console.log('taken', takenAt, 'bytes', out.length, 'sessions', sessions.length, 'tickets', tickets.length, 'full runs', fullRuns.length, 'merges', merges.length, 'decisions', tickets.reduce((a, t) => a + t.decisions.length, 0))
console.log(Object.entries(by).map(([k, [n, c]]) => `${k} ${n} $${c.toFixed(2)}`).join('\n'))
console.log('held-out', heldRuns.map((r) => JSON.stringify(r.counts)).join(' '), 'sort runs', sortRuns.length)
