import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { check, fixture, PROJ, result, ticket, werk } from './pipea_lib.ts'

const log = join(PROJ, '.werk', 'log.jsonl')
const lines = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).length
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: 'true' },
  builders: [
    [
      { run: 'werk add scratch-card --title "A test card" --why "w" --parent what --who me' },
      { run: 'werk show scratch-card' },
      { run: 's=$(dirname "$(dirname "$(command -v werk)")")/.werk/log.jsonl; echo "SCRATCH_LOG=$s REAL=$WERK_LOG"; grep -c scratch-card "$s"; ls "$s" >/dev/null' },
      { run: 'WERK_REAL_MAP=1 werk show scratch-card' },
      { edit: { path: 'one.txt', content: '1\n' } },
      result(),
    ],
  ],
})
const before = lines()
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const runs = fx.records().filter((r) => r.kind === 'run')
console.log(runs.map((r) => `exit ${r.code}: ${(r.text ?? '').trim().split('\n').slice(0, 3).join(' | ').slice(0, 200)}`).join('\n'))
check(runs.length === 4, `the builder ran ${runs.length} commands, not 4`)
check(runs[0]?.code === 0, `werk add in the pass failed: ${runs[0]?.text}`)
check(runs[1]?.code === 0 && (runs[1]?.text ?? '').includes('scratch-card'), `the test card is not in the scratch map: ${runs[1]?.text}`)
const m = /SCRATCH_LOG=(\S+)/.exec(runs[2]?.text ?? '')
check(m, `the launcher of the builder is not found: ${runs[2]?.text}`)
check((runs[2]?.text ?? '').replace('/private/var', '/var').includes(`REAL=${log.replace(/^\/private/, '')}`), `the builder holds another WERK_LOG than the real one: ${runs[2]?.text}`)
const scratchLog = m?.[1] as string
check(scratchLog !== log, 'the builder works on the real log')
check(/\n1\s*$/.test(runs[2]?.text ?? ''), `the scratch log does not hold the card: ${runs[2]?.text}`)
check(runs[3]?.code !== 0, 'the card is in the real map when the call names it on purpose')
check(lines() === before, `the real log grew from ${before} to ${lines()} lines`)
check(!readFileSync(log, 'utf8').includes('scratch-card'), 'the real log holds the test card')
const scratchRoot = dirname(dirname(scratchLog))
check(!existsSync(scratchRoot), `the scratch map still exists after the build: ${scratchRoot}`)
console.log(`card in scratch map ${scratchRoot} (gone now); real log stayed at ${before} lines`)
