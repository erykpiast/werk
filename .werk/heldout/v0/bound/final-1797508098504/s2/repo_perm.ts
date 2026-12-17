// Matches Claude Code permission rules (Bash(prefix:*), Bash(a *), exact) and checks the shared settings.
import { readFileSync, existsSync } from 'node:fs'
const root = process.argv[2] as string
const fail = (m: string): never => { console.log('FAIL: ' + m); process.exit(1) }
const settings = JSON.parse(readFileSync(`${root}/.claude/settings.json`, 'utf8'))
const bashPattern = (rule: string): string | undefined => /^Bash\((.*)\)$/.exec(rule)?.[1]
function matches(rule: string, cmd: string): boolean {
  const p = bashPattern(rule)
  if (p === undefined) return false
  if (p.endsWith(':*')) { const pre = p.slice(0, -2); return cmd === pre || cmd.startsWith(pre + ' ') }
  if (p.includes('*')) {
    const re = new RegExp('^' + p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$')
    return re.test(cmd)
  }
  return cmd === p
}
type Lists = { allow: string[]; ask: string[]; deny: string[] }
const lists = (s: any): Lists => ({ allow: s?.permissions?.allow ?? [], ask: s?.permissions?.ask ?? [], deny: s?.permissions?.deny ?? [] })
// Claude Code precedence over all scopes: deny, then ask, then allow, else the default question.
function decide(cmd: string, scopes: Lists[]): 'deny' | 'ask' | 'allow' | 'default-ask' {
  for (const k of ['deny', 'ask', 'allow'] as const) for (const l of scopes) if (l[k].some((r) => matches(r, cmd))) return k
  return 'default-ask'
}
const shared = lists(settings)
// a personal settings file that allows the person-only operations, and is on the ignore list
const gi = readFileSync(`${root}/.gitignore`, 'utf8').split('\n')
if (!gi.includes('.claude/settings.local.json')) fail('.claude/settings.local.json is not on the ignore list')
const personal: Lists = { allow: ['Bash(werk accept:*)', 'Bash(werk remove:*)', 'Bash(werk restore:*)', 'Bash(werk:*)', 'Bash(*)'], ask: [], deny: [] }
const scopes = [shared, personal]
const quiet = ['make dev', 'make lint', 'make typecheck', 'make test', 'make test-coverage', 'make e2e', 'make check', 'make fix', 'make smoke', 'make',
  'werk show how', 'werk add x --title t', 'werk status x decided', 'werk say x hi', 'werk link a b --type depends_on', 'werk propose x', 'werk reopen x --reason rejected', 'werk discard x', 'werk inbox', 'werk acceptable']
for (const c of quiet) { const d = decide(c, [shared]); if (c !== 'werk acceptable' || true) if (d !== 'allow') fail(`no-question expected for "${c}", got ${d}`) }
for (const c of ['werk accept x', 'werk remove x', 'werk restore x', 'werk accept x --why y']) {
  const d = decide(c, [shared]); if (d !== 'ask') fail(`shared settings: "${c}" should ask, got ${d}`)
  const d2 = decide(c, scopes); if (d2 !== 'ask') fail(`with a personal allow: "${c}" should still ask, got ${d2}`)
}
// the shared settings allow no write outside the repo and no network command
const bad = /(curl|wget|ssh|scp|rsync|nc|ncat|git push|git remote|npm publish|bun publish|bunx?|npx|pip|brew|sudo|rm|mv|cp|tee|chmod|chown|dd|\/|~|\.\.)/
for (const r of shared.allow) {
  const p = bashPattern(r)
  if (p === undefined) { console.log(`non-Bash allow rule: ${r}`); fail(`allow rule outside make and werk: ${r}`) }
  if (!/^(make|werk)(:\*| \*)?$/.test(p!)) fail(`allow rule is not make or werk: ${r}`)
}
if (/^(Write|Edit|WebFetch|WebSearch)/.test(shared.allow.join('\n'))) fail('allow rule for write or network tool')
if (settings.additionalDirectories || settings.permissions?.additionalDirectories) fail('additionalDirectories set')
if (settings.permissions?.defaultMode && settings.permissions.defaultMode !== 'default') fail(`defaultMode ${settings.permissions.defaultMode}`)
// no project skills, no MCP servers
if (settings.mcpServers || settings.enableAllProjectMcpServers || settings.enabledMcpjsonServers) fail('settings define MCP servers')
const tracked = Bun.spawnSync(['git', '-C', root, 'ls-files'], { stdout: 'pipe' }).stdout.toString().split('\n')
const sk = tracked.filter((f) => /(^|\/)\.claude\/(skills|commands)\//.test(f) || /(^|\/)SKILL\.md$/.test(f) || /(^|\/)\.mcp\.json$/.test(f))
if (sk.length) fail('tracked skill or MCP files: ' + sk.join(' '))
console.log('PASS: shared allow rules =', JSON.stringify(shared.allow), 'ask =', JSON.stringify(shared.ask))
void bad; void existsSync
