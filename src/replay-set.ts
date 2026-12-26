/**
 * The replay set and the variants on disk — #ms-replay. The set is `.werk/replay/set.json`, the
 * variants `.werk/replay/variants.json`. A ticket joins the set frozen: its text, its spec, its
 * held-out steps and the decision log's last line are copied when it joins, because ticket files
 * are not kept in git and the map moves on, and a replay set that changed between two variants
 * would compare nothing.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { foldBoard, readBoard } from './board.ts'
import { fold } from './fold.ts'
import { readEvents } from './log.ts'
import { greenMerges, ticketCommitPattern } from './outcomes.ts'
import { paths } from './project.ts'
import { startOf, type ChainCommit, type ReplaySet, type ReplayTicket, type Variant, type VariantSettings } from './replay.ts'
import { parseTicket } from './ticket.ts'

export const replayDir = () => join(paths.werk, 'replay')
const setFile = () => join(replayDir(), 'set.json')
const variantsFile = () => join(replayDir(), 'variants.json')

function readJson<T>(path: string, empty: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : empty
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
}

export const readSet = (): ReplaySet => readJson(setFile(), { tickets: [] })
export const writeSet = (set: ReplaySet) => writeJson(setFile(), set)

export const readVariants = (): Record<string, Variant> => readJson(variantsFile(), {})
export function saveVariant(name: string, settings: VariantSettings): Variant {
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error(`a variant name holds letters, digits, dot, dash and underscore only, not "${name}"`)
  const variant = { name, settings, at: new Date().toISOString() }
  writeJson(variantsFile(), { ...readVariants(), [name]: variant })
  return variant
}

function git(repo: string, args: string[]): string | null {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return r.status === 0 ? r.stdout : null
}

/** The ticket's starting commit: the one given, checked, or the main line before its merge. */
function startCommit(repo: string, ticket: string, merge: string, given?: string): string {
  if (given) {
    const sha = git(repo, ['rev-parse', '--verify', '--quiet', `${given}^{commit}`])?.trim()
    if (!sha) throw new Error(`the target repository has no commit ${given}`)
    return sha
  }
  const lines = git(repo, ['rev-list', '--first-parent', '--parents', '-n', '500', merge])
  if (lines === null) throw new Error(`the target repository has no merge commit ${merge} of ${ticket}; give the start with --start`)
  const own = new Set(
    (git(repo, ['log', '--first-parent', '--format=%H', '-E', `--grep=${ticketCommitPattern(ticket)}`, '-n', '500', merge]) ?? '')
      .split('\n')
      .filter(Boolean),
  )
  const chain: ChainCommit[] = lines
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [sha, ...parents] = l.split(' ')
      return { sha, parents: parents.length, own: own.has(sha) }
    })
  const start = startOf(chain)
  if (!start) throw new Error(`no main-line commit before the merge of ${ticket}; give the start with --start`)
  return start
}

/**
 * A finished ticket as a replay-set entry. `source` is `board` for the project's board, or
 * `archive/<name>` for an archived run's folder. Refuses a ticket that did not finish green, and
 * one that cites a card the map no longer holds: its builder could not read it.
 */
export function ticketForSet(o: { ticket: string; source?: string; start?: string; repo: string }): ReplayTicket {
  const source = o.source ?? 'board'
  const werk = source === 'board' ? dirname(paths.board) : join(paths.werk, source)
  const events = readBoard(join(werk, 'board.jsonl'))
  const board = foldBoard(events)
  const t = board.tickets.get(o.ticket)
  if (!t) throw new Error(`no ticket ${o.ticket} on the board of ${source}`)
  if (t.column !== 'done') throw new Error(`${o.ticket} is in ${t.column}; the replay set takes finished tickets only`)
  const merges = greenMerges(events)
  const merge = merges.filter((m) => m.ticket === o.ticket).at(-1)
  if (!merge) throw new Error(`${o.ticket} has no green merge on the board of ${source}`)
  const file = join(werk, t.file.replace(/^\.werk\//, ''))
  if (!existsSync(file)) throw new Error(`no ticket file for ${o.ticket} at ${file}`)
  const text = readFileSync(file, 'utf8')
  const parsed = parseTicket(file.split('/').pop()!, text)
  if (!parsed) throw new Error(`${file} has no title line`)
  const log = readEvents()
  const g = fold(log)
  const missing = parsed.cites.filter((c) => !g.nodes.has(c))
  if (missing.length) throw new Error(`${o.ticket} cites cards the map no longer holds: ${missing.join(', ')}`)
  const specFile = join(werk, 'specs', `${t.run}.md`)
  // The held-out set of the ticket: its own steps, and those of its run's tickets merged before it.
  const before = new Set(merges.filter((m) => m.at < merge.at && board.tickets.get(m.ticket)?.run === t.run).map((m) => m.ticket))
  const steps: Record<string, string> = {}
  for (const id of [...before, o.ticket]) {
    const num = id.split('/').pop()!
    const path = join(werk, 'heldout', t.run, `${num}.steps.md`)
    if (existsSync(path)) steps[num] = readFileSync(path, 'utf8')
  }
  return {
    ticket: o.ticket,
    run: t.run,
    title: parsed.title,
    source,
    start: startCommit(o.repo, o.ticket, merge.commit, o.start),
    merge: merge.commit,
    logSeq: log.at(-1)?.seq ?? 0,
    text,
    ...(existsSync(specFile) ? { spec: readFileSync(specFile, 'utf8') } : {}),
    ...(t.followUpOf ? { followUpOf: t.followUpOf } : {}),
    steps,
    size: parsed.stories.length,
    at: new Date().toISOString(),
  }
}
