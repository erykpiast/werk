import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, fail, fixture, MARKS, reply, ticket, werk, werkOk } from './pipea_lib.ts'

// A and B build (their checks sit at a barrier) while C merges (its merge check sits at the same barrier).
const script = join(MARKS, 'check.sh')
writeFileSync(
  script,
  `role=other
case "$(pwd)" in
  *werk-merge-*)
    if [ -f werk-build_app-03.txt ] && [ ! -f werk-build_app-01.txt ] && [ ! -f werk-build_app-02.txt ]; then role=mergeC; fi;;
  *)
    if [ -f werk-build_app-01.txt ]; then role=A; elif [ -f werk-build_app-02.txt ]; then role=B; fi;;
esac
echo "ROLE=$role RANGE=$WERK_PORT_FIRST-$WERK_PORT_LAST"
case $role in
  A|B|mergeC)
    touch "${MARKS}/$role.mark"
    i=0
    while [ ! -f "${MARKS}/A.mark" ] || [ ! -f "${MARKS}/B.mark" ] || [ ! -f "${MARKS}/mergeC.mark" ]; do
      i=$((i + 1)); [ $i -le 600 ] || { echo "BARRIER=timeout"; exit 0; }
      sleep 0.1
    done
    echo "BARRIER=ok";;
esac
exit 0
`,
)
const build = [{ run: 'b=$(git rev-parse --abbrev-ref HEAD | tr / _); echo x > "$b.txt"' }, { event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.1, duration_ms: 10 } }]
const fx = await fixture({
  tickets: {
    '01-a.md': ticket({ title: 'A', touches: 'alpha' }),
    '02-b.md': ticket({ title: 'B', touches: 'beta' }),
    '03-c.md': ticket({ title: 'C', touches: 'gamma' }),
  },
  targets: { test: `sh ${script}` },
  builders: [build, build, build, build, build, build],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const outputs = fx.checkOutputs()
const find = (re: RegExp) => {
  const names = Object.keys(outputs).filter((n) => re.test(n))
  check(names.length === 1, `expected one check output matching ${re}, got ${JSON.stringify(Object.keys(outputs))}`)
  return outputs[names[0] as string] as string
}
const ranges: Record<string, [number, number]> = {}
for (const [label, re] of [
  ['A', /app-01\.b1\.p1\.check-test/],
  ['B', /app-02\.b1\.p1\.check-test/],
  ['merge of C', /app-03\.m1\.check-test/],
] as const) {
  const text = find(re)
  console.log(`${label}: ${text.trim().replace(/\n/g, ' | ')}`)
  const m = /RANGE=(\d+)-(\d+)/.exec(text)
  check(m, `check output of ${label} shows no port range: ${text}`)
  check(text.includes('BARRIER=ok'), `${label} did not run at the same time as the other two checks: ${text}`)
  ranges[label] = [Number(m?.[1]), Number(m?.[2])]
}
const names = Object.keys(ranges)
for (let i = 0; i < names.length; i++)
  for (let j = i + 1; j < names.length; j++) {
    const [a, b] = [ranges[names[i] as string], ranges[names[j] as string]] as [[number, number], [number, number]]
    check(a[1] < b[0] || b[1] < a[0], `ranges of ${names[i]} (${a}) and ${names[j]} (${b}) overlap`)
  }
const promptA = fx.prompts('builder').find((t) => t.includes('Build A.'))
check(promptA, 'no builder prompt for ticket A')
const [first, last] = ranges.A as [number, number]
check(promptA?.includes(`${first} to ${last}`), `the builder prompt of A does not name its range ${first} to ${last}`)
console.log('ranges are distinct and the builder prompt of A names', first, 'to', last)
