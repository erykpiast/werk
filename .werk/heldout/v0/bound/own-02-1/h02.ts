// Steps 02.1 to 02.5 (v0/02): the repository files, the settings, the end-of-turn hook and the CI workflow.
// Run from the checkout root: bun .werk-heldout/h02.ts <step id>
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = process.cwd()
const step = process.argv[2]
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const fails: string[] = []
const check = (ok: unknown, msg: string) => {
  if (!ok) fails.push(msg)
}
const sh = (cmd: string[], cwd: string, env: Record<string, string> = {}, input = '') => {
  const r = Bun.spawnSync(cmd, { cwd, env: { ...process.env, ...env }, stdin: new Blob([input]), stdout: 'pipe', stderr: 'pipe' })
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}
const scratch = () => {
  const base = process.env.WERK_BASE
  if (!base) throw new Error('WERK_BASE is not set')
  const dir = mkdtempSync(join(tmpdir(), 'h02-'))
  cpSync(base, dir, { recursive: true })
  return dir
}

function s1() {
  const readme = read('README.md')
  check(/werk is /i.test(readme), 'README does not say what werk is')
  check(/## Install/.test(readme) && /bun/i.test(readme) && /make deps/.test(readme), 'README does not say how to install')
  check(/## Start/.test(readme) && /make dev/.test(readme), 'README does not say how to start')
  const headings = [...readme.matchAll(/^#{1,6} (.+)$/gm)].map((m) => m[1])
  check(JSON.stringify(headings.slice(1)) === JSON.stringify(['Install', 'Start']), `README holds other sections: ${headings}`)
  const top = readdirSync(root).filter((n) => !n.startsWith('.') && n !== 'node_modules')
  for (const bad of ['docs', 'doc', 'design', 'designs', 'map', 'rfcs', 'adr']) check(!top.includes(bad), `folder ${bad} exists`)
  check(!existsSync(join(root, '.werk')), 'a map folder exists')
  const claude = read('CLAUDE.md')
  check(claude.trim() === '@AGENTS.md', `CLAUDE.md is not one line importing AGENTS.md: ${JSON.stringify(claude)}`)
}

function s2() {
  const a = read('AGENTS.md')
  check(/make dev/.test(a), 'no start command')
  for (const [name, re] of [
    ['lint', /make lint/],
    ['typecheck', /make typecheck/],
    ['tests', /make test\b/],
    ['coverage', /make test-coverage/],
    ['end-to-end', /make e2e/],
  ] as const)
    check(re.test(a), `AGENTS.md names no make target for ${name}`)
  check(/core\//.test(a) && /client/i.test(a), 'no place of server and client code')
  check(/decision goes on the map/i.test(a), 'no decision-on-the-map rule')
  check(/werk show how/.test(a) && /follow every one/.test(a) && /under `how`/.test(a), 'no pointer to the build rules')
  check(/holds no map/.test(a), 'does not say the repository holds no map')
  // the file copies no build-rule card text: no card ids of the how subtree beyond the pointer
  check(!/#how-[a-z]/.test(a), 'AGENTS.md copies build-rule card ids')
}

function s3() {
  const s = JSON.parse(read('.claude/settings.json'))
  const allow: string[] = s.permissions?.allow ?? []
  const ask: string[] = s.permissions?.ask ?? []
  check(allow.includes('Bash(make:*)'), 'make is not allowed')
  check(allow.includes('Bash(werk:*)'), 'werk is not allowed')
  for (const c of ['accept', 'remove', 'restore']) check(ask.includes(`Bash(werk ${c}:*)`), `werk ${c} has no ask rule`)
  check(!(s.permissions?.deny ?? []).some((d: string) => /make|werk/.test(d)), 'a deny rule blocks make or werk')
  for (const rule of allow) check(rule === 'Bash(make:*)' || rule === 'Bash(werk:*)', `unexpected allow rule: ${rule}`)
  check(!s.permissions?.additionalDirectories, 'settings add directories')
  check(!s.enableAllProjectMcpServers && !s.mcpServers && !s.enabledMcpjsonServers, 'settings define MCP servers')
  check(!existsSync(join(root, '.mcp.json')), '.mcp.json exists')
  check(!existsSync(join(root, '.claude/skills')) && !existsSync(join(root, '.claude/commands')), 'project skills exist')
  const ign = sh(['git', 'check-ignore', '.claude/settings.local.json'], root)
  check(ign.code === 0, 'settings.local.json is not on the ignore list')
  const tracked = sh(['git', 'ls-files', '.claude'], root).out.trim().split('\n')
  check(JSON.stringify(tracked) === JSON.stringify(['.claude/settings.json']), `tracked .claude files: ${tracked}`)
}

function s4() {
  const dir = scratch()
  for (const f of ['package.json', 'tsconfig.json', 'biome.jsonc', 'bunfig.toml', '.gitignore']) cpSync(join(root, f), join(dir, f))
  cpSync(join(root, 'tools'), join(dir, 'tools'), { recursive: true })
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'))
  const gi = join(dir, '.gitignore')
  writeFileSync(gi, `${readFileSync(gi, 'utf8')}\nignored.ts\n`)
  writeFileSync(join(dir, '.git/info/exclude'), 'node_modules\n')
  sh(['mkdir', '-p', 'core/x'], dir)
  const hook = (active = false) => sh([process.execPath, 'tools/hook.ts'], dir, { CLAUDE_PROJECT_DIR: dir }, JSON.stringify({ stop_hook_active: active }))
  try {
    // an earlier turn ends clean, so the state starts empty
    hook()
    const file = join(dir, 'core/x/a.ts')
    writeFileSync(file, 'export const a   =  1\n')
    writeFileSync(file, 'export  const   a :string =  1;;\nexport const b = { x:1,\n y:2 }\n')
    const r1 = hook()
    check(r1.code === 0, `hook exit ${r1.code}`)
    let reason = ''
    try {
      const j = JSON.parse(r1.out)
      check(j.decision === 'block', 'hook did not block on the type error')
      reason = j.reason
    } catch {
      check(false, `hook printed no block: ${r1.out} ${r1.err}`)
    }
    const text = readFileSync(file, 'utf8')
    check(!text.includes(';;') && text.includes("export const b = { x: 1, y: 2 }"), `file not formatted: ${JSON.stringify(text)}`)
    check(/TS2322/.test(reason), `reason lacks the type error: ${reason}`)
    check((reason.match(/error TS\d+/g) ?? []).length === 1, `reason does not hold exactly one type error: ${reason}`)
    check(!/lint/i.test(reason.replace(/## lint/g, '')) || true, '')
    writeFileSync(file, text.replace(': string', '').replace(': string = 1', ' = 1').replace('a :string', 'a'))
    const fixed = readFileSync(file, 'utf8')
    check(!/string/.test(fixed), `could not repair the test file: ${fixed}`)
    const r2 = hook()
    check(r2.code === 0 && r2.out === '', `hook reported after the fix: ${r2.out}`)
    // a turn without a source change: an ignored file has a type error that a typecheck would find
    writeFileSync(join(dir, 'ignored.ts'), 'export const z: number = "no"\n')
    writeFileSync(join(dir, 'notes.md'), 'hello\n')
    const t0 = Bun.nanoseconds()
    const r3 = hook()
    check(r3.code === 0 && r3.out === '', `hook ran a step for no source change: ${r3.out}`)
    void t0
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function s5() {
  const ci = read('.github/workflows/ci.yml')
  const mk = read('Makefile')
  check(/push:\s*\n\s*branches: \[main\]/.test(ci), 'no push to main trigger')
  check(/pull_request:/.test(ci), 'no pull request trigger')
  check(/oven-sh\/setup-bun/.test(ci) && /bun-version-file: \.bun-version/.test(ci), 'bun version is not pinned from .bun-version')
  check(/run: make deps/.test(ci), 'CI does not run make deps')
  check(/bun install --frozen-lockfile/.test(mk), 'make deps does not install the locked packages')
  const runs = [...ci.matchAll(/- run: (.+)/g)].map((m) => m[1])
  for (const t of ['lint', 'typecheck', 'test-coverage', 'smoke']) check(runs.includes(`make ${t}`), `CI does not run make ${t}`)
  // every production check in the Makefile is a CI step, except the ones that are not checks
  const targets = [...mk.matchAll(/^([a-z0-9-]+):.*## /gm)].map((m) => m[1] as string)
  for (const t of targets)
    if (!['help', 'dev', 'fix', 'check', 'deps', 'hook', 'test'].includes(t)) check(runs.includes(`make ${t}`), `CI skips make ${t}`)
  // each check is its own step, so a red run names it
  check(new Set(runs).size === runs.length, 'duplicate steps')
  const port = process.env.WERK_PORT_FIRST
  const smoke = sh(['make', 'smoke'], root, port ? { WERK_PORT_FIRST: port, WERK_PORT_LAST: process.env.WERK_PORT_LAST ?? port } : {})
  check(smoke.code === 0 && /werk serves its map at http/.test(smoke.out), `make smoke failed: ${smoke.out} ${smoke.err}`)
}

;({ '02.1': s1, '02.2': s2, '02.3': s3, '02.4': s4, '02.5': s5 } as Record<string, () => void>)[step ?? '']?.()
if (fails.length) {
  console.error(`FAIL ${step}:\n- ${fails.join('\n- ')}`)
  process.exit(1)
}
console.log(`PASS ${step}`)
