// The end-of-turn hook (#how-cc-hooks). Claude Code runs it when an agent ends its turn.
// It acts on the source files that changed since its last run: it runs the fix steps on them,
// then the fast checks, and blocks the end of the turn with the errors that remain.
// The steps come from the scripts in the package file. It knows no check by name.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { changedFiles, failureReason, parsePorcelain, type StepFailure, stepsFrom } from './hook-lib.ts'

const cwd = process.env.CLAUDE_PROJECT_DIR ?? process.cwd()

const input = (() => {
  try {
    return JSON.parse(readFileSync(0, 'utf8')) as { stop_hook_active?: boolean }
  } catch {
    return {}
  }
})()

const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' })
const gitDir = git('rev-parse', '--absolute-git-dir').stdout.toString().trim()
if (!gitDir) process.exit(0)
const statePath = join(gitDir, 'werk-hook-state.json')

/** A hash of the content of each file that git lists as changed or new. */
function snapshot(): Record<string, string> {
  const status = git('status', '--porcelain', '-z', '--untracked-files=all').stdout.toString()
  const hashes: Record<string, string> = {}
  for (const path of parsePorcelain(status)) {
    const file = join(cwd, path)
    if (existsSync(file) && !statSync(file).isDirectory()) hashes[path] = String(Bun.hash(readFileSync(file)))
  }
  return hashes
}

async function run(script: string, files: string[] = []): Promise<StepFailure | undefined> {
  const proc = Bun.spawn([process.execPath, 'run', script, ...files], { cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  return code === 0 ? undefined : { step: script, output: out + err }
}

const before: Record<string, string> = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {}
const changed = changedFiles(snapshot(), before)
if (changed.length === 0) {
  writeFileSync(statePath, JSON.stringify(snapshot()))
  process.exit(0)
}

const steps = stepsFrom(JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')))
// A fix that reports leftovers is not an error yet: the fast checks report what a fix cannot repair.
for (const script of steps.fix) await run(script, changed)
// The fixes changed files, so the snapshot is taken after them. Only the agent's next edit counts as a change.
writeFileSync(statePath, JSON.stringify(snapshot()))

const failures = (await Promise.all(steps.fast.map((script) => run(script)))).filter((f): f is StepFailure => f !== undefined)
// A second block in a row would loop. The agent gets one pass, and the merge checks report what remains.
if (failures.length > 0 && !input.stop_hook_active) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason: failureReason(failures) }))
}
