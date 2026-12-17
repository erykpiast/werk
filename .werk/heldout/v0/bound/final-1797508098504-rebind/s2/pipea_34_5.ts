import { join } from 'node:path'
import { check, CLI, fixture, PROJ, result, say, ticket, werk } from './pipea_lib.ts'

const norm = (p: string | undefined) => (p ?? '').replace(/^\/private/, '')
const logFile = join(PROJ, '.werk', 'log.jsonl')
const boardFile = join(PROJ, '.werk', 'board.jsonl')
// The person's shell holds the settings that name the project and its map.
process.env.WERK_LOG = logFile
process.env.WERK_BOARD = boardFile

const STEP = 'Given a project\nWhen the work is done\nThen the file one.txt exists'
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: 'true' },
  builders: [[{ edit: { path: 'one.txt', content: '1\n' } }, result()]],
  authors: [[say(STEP), result(0.1)]],
  binders: [
    [
      // The binder tries to read the project's tickets with whatever settings it inherited.
      { run: `env | grep -c '^WERK_LOG=\\|^WERK_BOARD='; bun "${CLI}" ticket list` },
      { edit: { path: 'held-out/setup.sh', content: 'mkdir -p "$WERK_HELD_BASE/project"\ngit -C "$WERK_HELD_BASE/project" init -q\n' } },
      { edit: { path: 'held-out/run.sh', content: 'sh "$(dirname "$0")/$1.check.sh"\n' } },
      { edit: { path: 'held-out/s1.check.sh', content: 'test -f "$WERK_HELD_CHECKOUT/one.txt"\n' } },
      say('{"step":"s1","status":"bound","note":"n"}'),
      result(0.2),
    ],
  ],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const builder = fx.launches('builder')
const binder = fx.launches('binder')
check(builder.length >= 1, 'no builder started')
check(binder.length >= 1, 'no binder started (the held-out step was not bound)')
const be = builder[0]?.env ?? {}
console.log('builder WERK_LOG:', be.WERK_LOG, 'WERK_BOARD:', be.WERK_BOARD)
check(norm(be.WERK_LOG) === norm(logFile), `the builder's WERK_LOG is ${be.WERK_LOG}, not the project's`)
check(norm(be.WERK_BOARD) === norm(boardFile), `the builder's WERK_BOARD is ${be.WERK_BOARD}, not the project's`)
const ne = binder[0]?.env ?? {}
console.log('binder WERK_ settings:', Object.keys(ne).join(','))
check(!('WERK_LOG' in ne) && !('WERK_BOARD' in ne), `the binder holds a project setting: ${JSON.stringify(ne)}`)
const run = fx.records().find((r) => r.kind === 'run' && r.role === 'binder')
console.log('binder run:', JSON.stringify(run))
check(run, 'the binder did not run its probe command')
check(run?.code !== 0, 'the binder read the project tickets (exit 0)')
check(/no map/.test(run?.text ?? ''), `the binder's call did not end for lack of a map: ${run?.text}`)
check(!/app\/01/.test(run?.text ?? ''), 'the binder saw a ticket of the project')
console.log('builder holds both settings; binder holds none and cannot list tickets')
