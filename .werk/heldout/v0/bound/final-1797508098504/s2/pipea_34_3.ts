import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, fixture, MARKS, PROJ, say, result, ticket, werk, CLI } from './pipea_lib.ts'

// The person's shell holds the settings that name the project and its map.
process.env.WERK_LOG = join(PROJ, '.werk', 'log.jsonl')
process.env.WERK_BOARD = join(PROJ, '.werk', 'board.jsonl')
const logFile = process.env.WERK_LOG
const lines = () => readFileSync(logFile, 'utf8').split('\n').filter(Boolean).length

// Prints every setting of the environment of the check, tries a `werk add` from inside the check, and counts the log lines before and after.
const probe = (kind: string) => `
out="${MARKS}/${kind}.$$.env"
env | sort > "$out"
before=$(wc -l < "${logFile}" | tr -d " ")
echo "KIND=${kind} PWD=$(pwd)"
env | grep '^WERK_' | sort | sed 's/^/ENV /'
bun "${CLI}" add probe-card --title "A probe card" --why "w" --parent what --who me --actor you >"${MARKS}/${kind}.$$.add" 2>&1
echo "PROBE-ADD exit=$?"
after=$(wc -l < "${logFile}" | tr -d " ")
echo "LOGLINES before=$before after=$after"
`
const checkScript = join(MARKS, 'check.sh')
writeFileSync(
  checkScript,
  `case "$(pwd)" in *werk-merge-*) kind=merge;; *) kind=pass;; esac
${probe('$kind')}
exit 0
`.replace('KIND=$kind', 'KIND=$kind'),
)
const heldScript = join(MARKS, 'held.sh')
writeFileSync(heldScript, `${probe('held')}\ntest -f "$WERK_HELD_CHECKOUT/one.txt"\n`)

const STEP = 'Given a project\nWhen the work is done\nThen the file one.txt exists'
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: `sh ${checkScript}` },
  builders: [[{ edit: { path: 'one.txt', content: '1\n' } }, result()]],
  authors: [[say(STEP), result(0.1)]],
  binders: [
    [
      { edit: { path: 'held-out/setup.sh', content: 'mkdir -p "$WERK_HELD_BASE/project"\ngit -C "$WERK_HELD_BASE/project" init -q\n' } },
      { edit: { path: 'held-out/run.sh', content: 'sh "$(dirname "$0")/$1.check.sh"\n' } },
      { edit: { path: 'held-out/s1.check.sh', content: `sh ${heldScript}\n` } },
      say('{"step":"s1","status":"bound","note":"n"}'),
      result(0.2),
    ],
  ],
})
const before = lines()
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const steps = (await fx.pipeline()).steps
const kinds = new Set(steps.map((s) => s.kind))
console.log('step kinds:', [...kinds].join(','))
const dumps = readdirSync(MARKS).filter((n) => n.endsWith('.env'))
console.log('env dumps:', dumps.join(' '))
const count = (k: string) => dumps.filter((n) => n.startsWith(`${k}.`)).length
check(count('pass') >= 1, 'no check of the pass ran')
check(count('merge') >= 1, 'no merge check ran')
check(count('held') >= 1, 'no held-out test ran (the board shows no bound step)')
for (const n of dumps) {
  const text = readFileSync(join(MARKS, n), 'utf8')
  check(!/^WERK_LOG=/m.test(text) && !/^WERK_BOARD=/m.test(text), `the environment of ${n} holds a setting that names the project:\n${text.split('\n').filter((l) => l.startsWith('WERK_')).join('\n')}`)
  check(/^WERK_PORT_FIRST=/m.test(text), `${n} has no port range, so it is not an environment of a check`)
}
// The outputs of the checks and of the held-out tests show the same, and none of them grew the log.
const outputs = Object.entries(fx.checkOutputs())
for (const [n, t] of outputs) {
  const m = /LOGLINES before=(\d+) after=(\d+)/.exec(t)
  check(m, `no log count in ${n}: ${t}`)
  check(m?.[1] === m?.[2], `the map's log grew during ${n}: ${m?.[0]}`)
  check(!/ENV WERK_(LOG|BOARD)=/.test(t), `the output of ${n} shows a project setting`)
}
const heldDetails = steps.filter((s) => s.kind === 'held-check').length
check(heldDetails >= 1, 'no held-check step in the pipeline view')
// The probe card is in no map.
const added = readdirSync(MARKS).filter((n) => n.endsWith('.add')).map((n) => readFileSync(join(MARKS, n), 'utf8').trim())
console.log('probe add results:', JSON.stringify(added))
check(!readFileSync(logFile, 'utf8').includes('probe-card'), 'the real map holds the probe card of a check')
const after = lines()
check(after === before, `the log grew over the run: ${before} -> ${after}`)
console.log(`${dumps.length} environments show no project setting; the log stayed at ${after} lines`)
