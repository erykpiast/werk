/**
 * The subverbs of `werk ticket` (#build-ticket-subverbs). Each board operation lives in its
 * own module under src/ticket-verbs/ and calls `registerTicketSubverb` when it loads, the way a
 * verb registers itself with the command line (#how-verb-registry). The ticket verb holds no
 * list of its operations: it imports every module in that folder, and its usage comes from
 * what registered.
 */
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { foldBoard, readBoard, type Board, type Ticket } from './board.ts'
import { paths as project } from './project.ts'
import type { Graph } from './types.ts'
import type { Flags } from './verbs.ts'

/** Where a subverb reads and writes. Each one falls back to the project's own. */
export type TicketPaths = { board?: string; tickets?: string; log?: string; cwd?: string; graph?: () => Graph }

export type TicketContext = {
  /** The words after the subverb's name. */
  args: string[]
  flags: Flags
  actor: 'you' | 'agent'
  paths: TicketPaths
}

export type TicketSubverb = {
  name: string
  /** One line for the usage: the form after `werk ticket`, then what it does. */
  summary: string
  /** Returns the lines to print. Throws an Error whose message is the refusal. */
  run: (ctx: TicketContext) => string[]
}

/**
 * A subverb's end that is not a plain success or a plain refusal: `lines` go to standard
 * output, `message` (when set) to standard error, and the process exits with `code`. The
 * ticket check uses it to tell a failed check (1) from a check that cannot run (2).
 */
export class TicketExit extends Error {
  constructor(
    readonly code: number,
    readonly lines: string[],
    message = '',
  ) {
    super(message)
  }
}

const subverbs = new Map<string, TicketSubverb>()

export function registerTicketSubverb(s: TicketSubverb): void {
  // A second registration of a name replaces the first, so a hot reload of one module works.
  subverbs.set(s.name, s)
}

/** Import every subverb module in `dir`, so each one registers itself. Safe to call twice. */
export async function loadTicketSubverbs(dir = join(dirname(fileURLToPath(import.meta.url)), 'ticket-verbs')): Promise<void> {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .sort()
  for (const f of files) await import(join(dir, f))
}

export function findTicketSubverb(name: string): TicketSubverb | undefined {
  return subverbs.get(name)
}

/** The registered subverbs, by name. */
export function ticketSubverbs(): TicketSubverb[] {
  return [...subverbs.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export const boardPathOf = (p: TicketPaths) => p.board ?? project.board
export const ticketsDirOf = (p: TicketPaths) => p.tickets ?? project.tickets
export const readTicketBoard = (p: TicketPaths): Board => foldBoard(readBoard(boardPathOf(p)))

export const flagStr = (flags: Flags, name: string) => (typeof flags[name] === 'string' ? (flags[name] as string) : undefined)

/**
 * The ticket an id names. A card id takes a leading #, so a ticket id does too. With
 * `byNumber`, a bare number that exactly one archived ticket ends in names that ticket, and
 * more than one is ambiguous (#agents-cli-tickets: a restore only).
 */
export function findTicket(board: Board, subverb: string, ticketId: string | undefined, byNumber = false): Ticket {
  if (!ticketId) throw new Error(`ticket ${subverb} needs a ticket id`)
  const key = ticketId.replace(/^#/, '')
  let t = board.tickets.get(key)
  if (!t && byNumber && /^\d+$/.test(key)) {
    const hits = [...board.tickets.values()].filter((x) => x.archived && x.id.endsWith(`/${key}`))
    if (hits.length > 1)
      throw new Error(`"${key}" fits ${hits.length} archived tickets: ${hits.map((x) => x.id).join(', ')}. Give the full id.`)
    t = hits[0]
  }
  if (!t) throw new Error(`no ticket with the id "${ticketId}". Run "werk ticket list".`)
  return t
}

/** A reason that is not empty, trimmed, or a refusal that names the subverb. */
export function needReason(flags: Flags, subverb: string): string {
  const reason = flagStr(flags, 'reason')?.trim()
  if (!reason) throw new Error(`ticket ${subverb} needs --reason "<why>", and the reason may not be empty`)
  return reason
}
