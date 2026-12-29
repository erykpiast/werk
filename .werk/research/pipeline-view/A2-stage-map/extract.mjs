// Reads the real records of run v0 and writes extra.json: planner sessions and held-out test detail.
import fs from 'fs'
const root = '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit'
const { summarizeLogLine, logLineTime } = await import(root + '/src/board-text.ts')
const lines = (p) => fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim())
const clean = (s) => s.replace(/(token=|Bearer )[A-Za-z0-9._-]{12,}/g, '$1[removed]').replace(/sk-ant-[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]+/g, '[removed]')

const recs = lines(root + '/.werk/pipeline.jsonl').map((l) => JSON.parse(l))
const sessions = recs
  .filter((r) => r.type === 'step.ended' && r.payload.step === 'session' && /^(spec-writer|outline-writer|body-writer-\d+|ticket-reviewer(-\d+)?)$/.test(r.payload.name))
  .map((r) => {
    const p = r.payload
    const ev = lines(root + '/' + p.file).map((l) => JSON.parse(l))
    const failed = new Set()
    for (const e of ev) if (e.type === 'user') for (const c of [].concat(e.message?.content ?? [])) if (c.type === 'tool_result' && c.is_error) failed.add(c.tool_use_id)
    const wrote = new Set()
    for (const e of ev) if (e.type === 'assistant') for (const c of e.message.content)
      if (c.type === 'tool_use' && (c.name === 'Write' || c.name === 'Edit') && !failed.has(c.id)) {
        const m = /\/tickets\/v0\/(\d+)\.md$/.exec(c.input.file_path ?? '')
        if (m) wrote.add(Number(m[1]))
      }
    // A writer can also change a ticket with a script in a shell call: the script names the file as p='NN.md'.
    let scripted = false
    for (const e of ev) if (e.type === 'assistant') for (const c of e.message.content)
      if (c.type === 'tool_use' && c.name === 'Bash' && !failed.has(c.id))
        for (const m of String(c.input.command).matchAll(/p\s*=\s*['"](\d+)\.md['"]/g)) { wrote.add(Number(m[1])); scripted = true }
    const result = ev.findLast((e) => e.type === 'result')
    let findings
    if (p.name.startsWith('ticket-reviewer')) {
      const t = result?.result ?? ''
      try { findings = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1)) } catch {}
    }
    const log = []
    for (const l of lines(root + '/' + p.file)) {
      const text = l.includes('"type":"rate_limit_event"') ? '' : summarizeLogLine(l)
      if (text) log.push([logLineTime(l) ?? '', clean(text)])
    }
    return {
      name: p.name, step: p.name.startsWith('spec') ? 'plan.spec' : p.name.startsWith('outline') ? 'plan.outline' : p.name.startsWith('body') ? 'plan.bodies' : 'plan.review',
      endedAt: r.at, startedAt: new Date(Date.parse(r.at) - p.ms).toISOString(), ms: p.ms, costUsd: p.costUsd, tokens: p.tokens, turns: p.turns, result: p.result,
      model: ev.find((e) => e.type === 'system' && e.subtype === 'init')?.model, file: p.file,
      wrote: [...wrote].sort((a, b) => a - b), scripted, findings, final: clean(result?.result ?? ''), log,
    }
  })
  .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
const firstReview = sessions.find((s) => s.name === 'ticket-reviewer')
for (const s of sessions) if (s.step === 'plan.bodies') s.rewrite = s.startedAt > firstReview.startedAt

// Held-out detail: the run of the snapshot (run 2). A step that had not ended at the snapshot gets no output.
const label = 'final-1798557652071'
const ev = `${root}/.werk/heldout/v0/evidence/${label}`
const snap = JSON.parse(fs.readFileSync(import.meta.dir + '/snapshot.json', 'utf8'))
const state = new Map(snap.heldout.map((h) => [h.id, h.state]))
const index = JSON.parse(fs.readFileSync(ev + '/index.json', 'utf8'))
const tests = {}
for (const s of index.steps) {
  const st = state.get(s.id)
  const ended = st && st !== 'waiting' && st !== 'running'
  let out = null
  if (ended && s.files.includes('output.txt') && fs.existsSync(`${ev}/${s.id}/output.txt`)) {
    const all = fs.readFileSync(`${ev}/${s.id}/output.txt`, 'utf8').replace(/\x1b\[[0-9;]*m/g, '').split('\n')
    out = clean(all.length > 120 ? `… ${all.length - 120} earlier lines\n${all.slice(-120).join('\n')}` : all.join('\n'))
  }
  tests[s.id] = { text: s.text, ms: ended ? s.ms : undefined, out, files: ended ? s.files : [] }
}
fs.writeFileSync(import.meta.dir + '/extra.json', JSON.stringify({ sessions, tests, planCards: JSON.parse(fs.readFileSync(root + '/.werk/specs/v0.decisions.json', 'utf8')).map((c) => ({ id: c.id, title: c.title })), label, evidence: `../../../heldout/v0/evidence/${label}` }))
const first = new Set(sessions.filter((s) => s.step === 'plan.bodies' && !s.rewrite).flatMap((s) => s.wrote))
console.log('sessions', sessions.length, 'tickets with a first body writer', first.size, 'rewrite sessions', sessions.filter((s) => s.rewrite).map((s) => `${s.name}:${s.wrote}`).join(' '))
console.log(sessions.map((s) => `${s.name} ${s.startedAt.slice(11, 19)}-${s.endedAt.slice(11, 19)} wrote ${s.wrote.length} find ${s.findings?.length ?? '-'} log ${s.log.length}`).join('\n'))
console.log('tests', Object.keys(tests).length, 'with output', Object.values(tests).filter((t) => t.out).length)
