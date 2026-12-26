/**
 * The place operation: a planned subtree's ticket folder goes on the board (#build-place-tickets).
 * It runs the ticket checks, puts each ticket that passes its own checks on the board with the
 * cards it cites as they are now, blocks the tickets a failed set check names, and ends with the
 * ticket watch. `werk ticket place` runs it alone; `werk plan` ends with it.
 *
 * The subtree id keys everything: the folder is .werk/tickets/<subtree>/, the ticket ids are
 * <subtree>/NN, and placing the subtree again is a replan (#pipe-board-replan).
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { appendBoard, CITED_CHANGED, foldBoard, readBoard } from './board.ts'
import type { Ticket } from './board.ts'
import { sourcesFile, stepsFile } from './heldout-text.ts'
import { readEvents, watchTickets } from './log.ts'
import { planScope } from './plan-tickets.ts'
import { paths, projectRoot } from './project.ts'
import { STUCK_HOLD } from './run-state.ts'
import { specStories } from './spec-text.ts'
import { checkTicketFile, checkTicketSet } from './ticket.ts'
import type { ParsedTicket, TicketCheck, TicketFileChecks } from './ticket.ts'
import { builtCards, citePrints } from './ticket-watch.ts'
import type { Graph } from './types.ts'

/** What an earlier place or plan of the subtree left on the board, by ticket number. */
export type Prior = {
  open: Map<number, Ticket>
  /** Started to build: building, merging or done. Never touched. */
  fixed: Map<number, Ticket>
  /** Archived tickets, and the tickets the merge loop filed. Off the set, never touched. */
  reserved: Set<number>
  next: number
}

export function priorTickets(boardPath: string, key: string): Prior {
  const prior: Prior = { open: new Map(), fixed: new Map(), reserved: new Set(), next: 1 }
  for (const t of foldBoard(readBoard(boardPath)).tickets.values()) {
    if (t.run !== key) continue
    const num = Number(t.id.slice(key.length + 1))
    if (!Number.isInteger(num)) continue
    prior.next = Math.max(prior.next, num + 1)
    if (t.archived || t.followUpOf || t.monitor) prior.reserved.add(num)
    else if (t.column === 'ready' || t.column === 'blocked') prior.open.set(num, t)
    else prior.fixed.set(num, t)
  }
  return prior
}

export type PlaceResult = {
  run: string
  /** The ticket files the folder holds. */
  tickets: string[]
  /** Board ids of the tickets that passed their own checks and are on the board as planned now:
   *  new ones, and open ones this place rewrote. */
  planned: string[]
  checks: TicketCheck[]
}

export type PlaceOpts = {
  /** The project root: ticket paths on the board are relative to it. */
  cwd?: string
  boardPath?: string
  logPath?: string
  /** The folder that holds one folder of ticket files per subtree. */
  ticketsDir?: string
  /** The folder that holds one spec file per subtree. */
  specsDir?: string
  /** Ticket numbers outside the set although they have a file: tickets the caller just archived. */
  retired?: Set<number>
  /** The text of the subtree's spec, for the stories check. Read from the spec file when not
   *  given; the check does not run when the subtree has no spec. */
  spec?: string
}

const nn = (num: number) => String(num).padStart(2, '0')

export type FollowUpPlace = {
  /** The own checks it failed. With any, it is on the board parked. */
  failed: TicketCheck[]
}

/**
 * The one-ticket form of the place operation, for a follow-up the caller just wrote into the
 * subtree's ticket folder (#build-followup-file). It runs that ticket's own checks and, when
 * they pass, puts it on the board as planned, naming its source ticket, with the version of each
 * card it cites (#plan-ticket-watch). No set check runs and no other ticket of the subtree is
 * read, replanned or moved. A follow-up that fails its own checks goes on the board too, parked
 * with the reason: it holds work that no plan writes again, so it must not be lost. A person
 * repairs its file and moves it to ready, or archives it.
 */
export function placeFollowUp(
  g: Graph,
  o: {
    id: string
    run: string
    file: string
    text: string
    title: string
    blockedBy: string[]
    followUpOf?: string
    boardPath: string
    cwd: string
    extra?: { rework?: true; redMain?: true; monitor?: string; steps?: string[]; flaky?: string[] }
  },
): FollowUpPlace {
  const name = basename(o.file)
  const own = checkTicketFile(name, o.text)
  // The folder's record of checks keeps every other file's entry as the last place wrote it.
  const recordPath = join(o.cwd, dirname(o.file), 'checks.json')
  let record: TicketFileChecks[] = []
  try {
    record = JSON.parse(readFileSync(recordPath, 'utf8')) as TicketFileChecks[]
  } catch {}
  record = [
    ...record.filter((r) => r.file !== name),
    { file: name, chars: o.text.length, checks: own.checks.map(({ check, ok, detail }) => ({ check, ok, detail })) },
  ]
  writeFileSync(recordPath, JSON.stringify(record, null, 2) + '\n')
  const failed = own.checks.filter((c) => !c.ok)
  appendBoard(
    'ticket.planned',
    {
      id: o.id,
      run: o.run,
      file: o.file,
      title: o.title,
      blockedBy: o.blockedBy,
      ...(o.followUpOf ? { followUpOf: o.followUpOf } : {}),
      ...(o.extra ?? {}),
    },
    { path: o.boardPath },
  )
  appendBoard('ticket.cites', { id: o.id, cards: citePrints(g, own.ticket?.cites ?? []) }, { path: o.boardPath })
  if (failed.length) {
    const why = failed.map((c) => `${c.check}: ${c.detail}`).join('; ')
    appendBoard(
      'ticket.moved',
      { id: o.id, to: 'blocked', reason: `stuck: the ticket checks refused it: ${why}`, check: STUCK_HOLD },
      { path: o.boardPath },
    )
  }
  return { failed }
}

/** Throws when the subtree has no ticket folder. */
export function placeTickets(g: Graph, subtreeId: string, opts: PlaceOpts = {}): PlaceResult {
  const cwd = opts.cwd ?? projectRoot()
  const boardPath = opts.boardPath ?? paths.board
  const logPath = opts.logPath ?? paths.log
  const run = subtreeId
  const dir = join(opts.ticketsDir ?? paths.tickets, run)
  if (!existsSync(dir)) throw new Error(`no ticket folder for "${subtreeId}": ${dir} does not exist. Run "werk plan ${subtreeId}" first.`)

  const prior = priorTickets(boardPath, run)
  const offBoard = new Set([...prior.reserved, ...(opts.retired ?? [])])
  const specPath = join(opts.specsDir ?? join(paths.werk, 'specs'), `${run}.md`)
  const spec = opts.spec ?? (existsSync(specPath) ? readFileSync(specPath, 'utf8') : undefined)
  // #plan-scope-built: no ticket must cite a built card.
  const cardIds = planScope(g, subtreeId, builtCards(g, foldBoard(readBoard(boardPath)))).cite.map((n) => n.id)
  const stories = spec ? specStories(spec) : []

  // The checks (#plan-ticket-checks). A ticket that started to build is in the set: what it
  // cites and delivers counts.
  const files = readdirSync(dir)
    .filter((f) => /^\d+\.md$/.test(f) && !offBoard.has(Number(f.replace(/\.md$/, ''))))
    .sort()
  const parsed: Array<{ ticket: ParsedTicket; checks: TicketCheck[] }> = []
  const checks: TicketCheck[] = []
  const record: TicketFileChecks[] = []
  for (const f of files) {
    const text = readFileSync(join(dir, f), 'utf8')
    const own = checkTicketFile(f, text)
    checks.push(...own.checks)
    record.push({ file: f, chars: text.length, checks: own.checks.map(({ check, ok, detail }) => ({ check, ok, detail })) })
    if (own.ticket) parsed.push({ ticket: own.ticket, checks: own.checks })
  }
  // The record of every file in the folder, passed or failed.
  writeFileSync(join(dir, 'checks.json'), JSON.stringify(record, null, 2) + '\n')
  // Only tickets that passed their own checks are in the set. A failed one is not on the
  // board, so its cites and stories do not count, and as a blocker it dangles.
  const setChecks = checkTicketSet(
    parsed.filter((p) => p.checks.every((c) => c.ok)).map((p) => p.ticket),
    { cardIds, stories },
  )
  checks.unshift(...setChecks)

  const idOf = (num: number) => `${run}/${nn(num)}`
  const planned: string[] = []
  for (const { ticket, checks: own } of parsed) {
    const id = idOf(ticket.num)
    if (prior.fixed.has(ticket.num)) continue
    const open = prior.open.get(ticket.num)
    const failed = own.find((c) => !c.ok)
    if (failed) {
      // An open ticket already on the board that its rewrite broke is held in blocked, not
      // built from text that fails its own checks.
      if (open)
        appendBoard(
          'ticket.moved',
          { id, to: 'blocked', reason: `own check ${failed.check} failed: ${failed.detail}`, check: failed.check },
          { path: boardPath },
        )
      continue
    }
    const blockedBy = ticket.blockedBy.map(idOf)
    const after = (ticket.after ?? []).map(idOf)
    if (!open) {
      // A new ticket has no held-out steps yet. Steps under its number belong to a ticket of an
      // earlier board, so they go, and the step author writes the new ticket's own.
      for (const f of [stepsFile(cwd, run, id), sourcesFile(cwd, run, id)]) rmSync(f, { force: true })
    }
    // A planned event for an id already on the board is a replan (#pipe-board-replan). A rewrite
    // that changes nothing writes none.
    if (!open || open.title !== ticket.title || open.blockedBy.join() !== blockedBy.join() || (open.after ?? []).join() !== after.join())
      appendBoard(
        'ticket.planned',
        { id, run, file: relative(cwd, join(dir, ticket.file)), title: ticket.title, blockedBy, ...(after.length ? { after } : {}) },
        { path: boardPath },
      )
    // The cited cards as this place read them. A later change to one of them holds the ticket
    // (#plan-ticket-watch); this record lifts an earlier hold.
    appendBoard('ticket.cites', { id, cards: citePrints(g, ticket.cites) }, { path: boardPath })
    planned.push(id)
  }
  // A failed set check that names a ticket blocks that ticket, with the check as the reason.
  // Only blocked_by names tickets.
  for (const c of setChecks) {
    if (c.ok) continue
    for (const num of c.tickets ?? []) {
      const id = idOf(num)
      if (!planned.includes(id)) continue
      appendBoard(
        'ticket.moved',
        { id, to: 'blocked', reason: `set check ${c.check} failed: ${c.detail}`, check: c.check },
        { path: boardPath },
      )
    }
  }
  // A hold that an earlier failed check put on a ticket goes when the checks pass for it, so no
  // person has to lift it. A stuck park and a changed cited card keep their own ways out.
  const heldNow = new Set(setChecks.filter((c) => !c.ok).flatMap((c) => (c.tickets ?? []).map(idOf)))
  const now = foldBoard(readBoard(boardPath))
  for (const id of planned) {
    const t = now.tickets.get(id)
    if (!t?.heldBy || heldNow.has(id) || t.heldBy === 'stuck' || t.heldBy === CITED_CHANGED) continue
    appendBoard('ticket.moved', { id, to: 'ready', reason: `the checks of the plan pass for it now` }, { path: boardPath })
    if (t.openBlockers.length)
      appendBoard('ticket.moved', { id, to: 'blocked', reason: `waits on ${t.openBlockers.join(', ')}` }, { path: boardPath })
  }
  // The map can change while the agents write. Compare the prints with the map as it is now.
  watchTickets(readEvents(logPath), boardPath, logPath)

  return { run, tickets: files, planned, checks }
}
