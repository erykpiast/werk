// The decisions of the end-of-turn hook (#how-cc-hooks), apart from its I/O: which files the agent
// changed in the turn, which project tasks the hook runs, and whether errors send the agent back.
// The hook in .claude/hooks/end-of-turn.ts reads the transcript and the Makefile, runs the tasks,
// and passes the results here.
import { isAbsolute, relative, resolve } from 'node:path'

/** The tools that write a file. A change made through the shell does not appear in the transcript. */
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit'])

/** A repository path in a place that holds source or the configuration of a check. */
const SOURCE_PATH =
  /^((src|web|e2e|lint-rules|\.claude\/hooks)\/.+\.(ts|js|mjs|json|css|grit)|package\.json|tsconfig\.json|biome\.jsonc|playwright\.config\.ts)$/
/** Files that the checks never read: the project's own data, and the fixtures of a browser test. */
const NOT_SOURCE = /^(\.werk|e2e\/fixtures|node_modules)\//
/** A path that make passes on to a shell as a plain word. Anything else is skipped, not quoted. */
const SAFE_WORD = /^[\w./@-]+$/

/** Whether a path, relative to the project root, is a file that the checks read. */
export function isSourceFile(path: string): boolean {
  return SOURCE_PATH.test(path) && !NOT_SOURCE.test(path) && SAFE_WORD.test(path)
}

type Entry = { type?: string; isMeta?: boolean; isSidechain?: boolean; message?: { content?: unknown } }

/** A prompt from the person, as opposed to a tool result or a note that the harness adds. */
function isPrompt(e: Entry): boolean {
  if (e.type !== 'user' || e.isMeta || e.isSidechain) return false
  const content = e.message?.content
  if (typeof content === 'string') return true
  return Array.isArray(content) && !content.some((b) => b?.type === 'tool_result')
}

/**
 * The source files that the agent wrote or edited in the current turn, relative to the project
 * root, sorted. The turn starts at the last prompt from the person. A note that the harness
 * adds, such as this hook's own feedback, does not start a turn, so a second pass still sees
 * the files of the first.
 */
export function editedFilesInTurn(transcript: string, root: string): string[] {
  let files = new Set<string>()
  for (const line of transcript.split('\n')) {
    let e: Entry & { message?: { content?: unknown } }
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (isPrompt(e)) {
      files = new Set()
      continue
    }
    const content = e.type === 'assistant' && !e.isSidechain ? e.message?.content : undefined
    if (!Array.isArray(content)) continue
    for (const block of content) {
      const path = block?.type === 'tool_use' && EDIT_TOOLS.has(block.name) ? block.input?.file_path : undefined
      if (typeof path !== 'string') continue
      const rel = relative(root, isAbsolute(path) ? path : resolve(root, path))
      if (!rel.startsWith('..') && isSourceFile(rel)) files.add(rel)
    }
  }
  return [...files].sort()
}

/** A task that repairs what it can: `fix`, `fix-x` or `x-fix`. */
const isFixTask = (name: string) => /^(fix|fix-.+|.+-fix)$/.test(name)
/** A task that takes minutes. The merge checks run it, the hook does not. */
const isSlowTask = (name: string) => /^(test|e2e)/.test(name)

/**
 * The tasks the hook runs, from the text of the Makefile: every fix task first, then the checks
 * that only report. The report tasks are the prerequisites of `check`, minus the slow ones. A new
 * check or a new fix task in the Makefile joins the hook with no change here.
 */
export function stepsFromMakefile(makefile: string): { fix: string[]; report: string[] } {
  const targets = new Map<string, string[]>()
  for (const line of makefile.split('\n')) {
    const m = line.match(/^([a-z0-9][a-z0-9_-]*)\s*:(?!=)([^#]*)/)
    if (m) targets.set(m[1], m[2].trim().split(/\s+/).filter(Boolean))
  }
  const fix = [...targets.keys()].filter(isFixTask)
  const report = (targets.get('check') ?? []).filter((t) => t !== 'bun-version' && !isFixTask(t) && !isSlowTask(t))
  return { fix, report }
}

export type StepResult = { task: string; kind: 'fix' | 'report'; code: number; output: string }

const MAX_OUTPUT = 4000

/**
 * What the hook does with the results. A failed check that only reports sends the agent back
 * (exit 2). A fix task that failed does the same when no report task failed, so a broken fix is
 * not lost. When the agent already went back once (`stopHookActive`), the hook stops asking
 * (exit 0) and leaves the errors to the merge checks.
 */
export function decide(results: StepResult[], stopHookActive: boolean): { code: 0 | 2; message: string } {
  const failed = results.filter((r) => r.kind === 'report' && r.code !== 0)
  const shown = failed.length > 0 ? failed : results.filter((r) => r.code !== 0)
  if (shown.length === 0) return { code: 0, message: '' }
  const blocks = shown.map((r) => {
    const out = r.output.trim()
    return `$ make ${r.task} (exit ${r.code})\n${out.length > MAX_OUTPUT ? `${out.slice(0, MAX_OUTPUT)}\n... output cut` : out}`
  })
  if (stopHookActive) {
    return {
      code: 0,
      message: `end-of-turn: errors remain after the second pass (${shown.map((r) => r.task).join(', ')}). The merge checks report them.\n`,
    }
  }
  return { code: 2, message: `end-of-turn: fix these errors in the files you changed this turn.\n\n${blocks.join('\n\n')}\n` }
}
