// The subagent link check (#how-cc-subagents). It runs at the end of the lint task, so the merge loop and CI need no new check name.
// Each subagent that werk ships must have a link in the repository's folder of Claude Code subagents that points at the shipped file.
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { checkSubagentLinks, type Entry } from './subagent-links-lib.ts'

const root = process.argv[2] ?? process.cwd()
const SHIPPED = 'core/program/agents/subagents'
const FOLDER = '.claude/agents'

const shipped = existsSync(join(root, SHIPPED))
  ? readdirSync(join(root, SHIPPED))
      .filter((file) => file.endsWith('.md'))
      .map((file) => ({ file, real: realpathSync(join(root, SHIPPED, file)) }))
  : []

function entryOf(file: string): Entry {
  const path = join(root, FOLDER, file)
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(path)
  } catch {
    return { kind: 'missing' }
  }
  if (!stat.isSymbolicLink()) return { kind: 'file' }
  try {
    return { kind: 'link', resolved: realpathSync(path) }
  } catch {
    return { kind: 'link', resolved: null }
  }
}

const problems = checkSubagentLinks(shipped, entryOf, FOLDER)
for (const problem of problems) console.log(problem)
if (problems.length > 0) {
  console.error(`subagent links failed: ${problems.length} problem${problems.length === 1 ? '' : 's'}`)
  process.exit(1)
}
console.log(`subagent links ok: ${shipped.length} shipped`)
