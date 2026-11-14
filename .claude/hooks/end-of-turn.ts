// Stop hook, #how-cc-hooks: when an agent ends a turn that changed source files, run the project's fix
// tasks on those files, then the fast checks that only report, and hand the errors back to the agent.
// Exit 2 keeps the agent working. A skipped hook breaks nothing: the merge checks report the same errors.
// The decisions live in src/end-of-turn.ts. This file reads the transcript and the Makefile and runs tasks.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decide, editedFilesInTurn, type StepResult, stepsFromMakefile } from '../../src/end-of-turn.ts'

const input = JSON.parse(await Bun.stdin.text())
const root = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd()
const makefile = join(root, 'Makefile')
if (typeof input.transcript_path !== 'string' || !existsSync(input.transcript_path) || !existsSync(makefile)) process.exit(0)

// A deleted file is no longer there to fix.
const files = editedFilesInTurn(readFileSync(input.transcript_path, 'utf8'), root).filter((f) => existsSync(join(root, f)))
if (files.length === 0) process.exit(0)

const steps = stepsFromMakefile(readFileSync(makefile, 'utf8'))
const run = (task: string, kind: StepResult['kind']): StepResult => {
  // FILES limits a fix task to this turn's files. A task that ignores it runs on the whole project.
  const p = Bun.spawnSync(['make', '-s', task, `FILES=${files.join(' ')}`], { cwd: root })
  return { task, kind, code: p.exitCode ?? 1, output: `${p.stdout}${p.stderr}` }
}
const results = [...steps.fix.map((t) => run(t, 'fix')), ...steps.report.map((t) => run(t, 'report'))]

const { code, message } = decide(results, input.stop_hook_active === true)
if (message) process.stderr.write(message)
process.exit(code)
