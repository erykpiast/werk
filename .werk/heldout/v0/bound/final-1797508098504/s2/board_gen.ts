// Prints JSON log lines. usage: bun board_gen.ts decided <id> <parent> | planned <id> <title> [blockedBy,..] | done <id>
const at = '2026-01-01T00:00:00Z'
const [kind, id, a, b] = process.argv.slice(2)
const out: Record<string, unknown>[] = []
if (kind === 'decided') {
  out.push(
    { type: 'map:node-added', at, actor: 't', id, kind: 'card', title: id, why: 'w', body: '', status: 'open', who: 'me', parent: a, whyNot: '', url: '', finding: '', noBasis: '', unchallenged: '', obligation: '' },
    { type: 'map:accepted', at, actor: 't', id },
    { type: 'map:kill-added', at, actor: 't', id, form: 'revisit', source: '', metric: '', threshold: '', window: '', minSample: 0, text: '', reason: '', reviewDate: '', fallback: '' },
    { type: 'map:status-set', at, actor: 't', id, status: 'decided' },
  )
} else if (kind === 'planned') {
  out.push({ type: 'board:planned', at, actor: 'plan', id, title: a, blockedBy: b ? b.split(',') : [] })
} else if (kind === 'done') {
  for (const [to, maker] of [['building', 'trigger'], ['merging', 'builder-loop'], ['done', 'merge-loop']])
    out.push({ type: 'board:moved', at, actor: 'x', id, to, maker, reason: '' })
}
for (const e of out) console.log(JSON.stringify(e))
