import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { alive, check, fixture, MARKS, reply, ticket, werk } from './pipea_lib.ts'

// The test starts a web server in the background on a port of its range and exits (green or red).
// A later check that finds the port still taken fails with "BIND=failed".
const script = join(MARKS, 'check.sh')
writeFileSync(
  script,
  `n=$(ls "${MARKS}" | grep -c '^pid\\.'); n=$((n + 1))
# A server that an earlier check started and that still runs, when this check starts.
left=""
for f in "${MARKS}"/pid.*; do [ -f "$f" ] || continue; kill -0 "$(cat "$f")" 2>/dev/null && left="$left $(cat "$f")"; done
echo "LEFTOVER=[$left]"
p=$WERK_PORT_FIRST
while [ "$p" -le "$WERK_PORT_LAST" ]; do
  python3 -I -m http.server "$p" --bind 127.0.0.1 >"${MARKS}/srv.$n.log" 2>&1 &
  echo $! > "${MARKS}/pid.$n"
  sleep 1
  if kill -0 "$(cat "${MARKS}/pid.$n")" 2>/dev/null; then echo "BIND=ok n=$n port=$p pid=$(cat "${MARKS}/pid.$n")"; break; fi
  echo "port $p taken"
  p=$((p + 1))
done
[ ! -f bad.txt ] || { echo "bad.txt is there"; exit 1; }
exit 0
`,
)
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: `sh ${script}` },
  // Pass 1 leaves bad.txt: the check is red (and the base commit is green, so the pass is red). Pass 2 removes it: green.
  builders: [reply({ 'bad.txt': 'x\n' }), [{ run: 'rm -f bad.txt' }, { edit: { path: 'good.txt', content: 'y\n' } }, { event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.1, duration_ms: 10 } }]],
})
process.on('exit', () => {
  for (const n of readdirSync(MARKS).filter((x) => x.startsWith('pid.'))) {
    try {
      process.kill(Number(readFileSync(join(MARKS, n), 'utf8').trim()))
    } catch {}
  }
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const outputs = Object.entries(fx.checkOutputs())
for (const [n, t] of outputs) console.log(n, '=>', t.trim().replace(/\n/g, ' | '))
const results = (await fx.pipeline()).steps.filter((s) => s.kind === 'check').map((s) => `${s.id}:${s.result}`)
console.log(results.join(' '))
check(results.some((r) => r.endsWith(':red')), 'no check ended red: the test does not cover a red check')
check(results.some((r) => r.endsWith(':green')), 'no check ended green')
check(outputs.length >= 3, `only ${outputs.length} check outputs`)
const left = outputs.filter(([, t]) => !t.includes('LEFTOVER=[]'))
check(left.length === 0, `a check started while a server of an earlier check still ran (its port is in use): ${left.map(([n, t]) => `${n}: ${t}`).join('; ')}`)
const nobind = outputs.filter(([, t]) => !t.includes('BIND=ok'))
check(nobind.length === 0, `a check could not start its server: ${nobind.map(([n]) => n).join(',')}`)
const first = outputs.filter(([, t]) => !t.includes('port ') || true)
const pids = readdirSync(MARKS).filter((n) => n.startsWith('pid.')).map((n) => Number(readFileSync(join(MARKS, n), 'utf8').trim()))
check(pids.length >= 3, `only ${pids.length} servers were started`)
const living = pids.filter(alive)
check(living.length === 0, `servers started by checks still run: ${living.join(',')}`)
console.log(`${pids.length} servers started by ${outputs.length} checks, none is running`)
