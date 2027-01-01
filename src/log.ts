import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import { fold } from './fold.ts'
import { fileDecisionFollowUp } from './follow-up.ts'
import { journalEvent } from './journal.ts'
import { paths } from './project.ts'
import { openFollowUp } from './run-state.ts'
import { ticketWatch } from './ticket-watch.ts'
import { ROLE_ENV } from './instructions.ts'
import { mapWriteRefusal } from './map-write-guard.ts'
import type { Event, EventType } from './types.ts'

export function readEvents(path = paths.log): Event[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line, i) => {
      try {
        return JSON.parse(line) as Event
      } catch (err) {
        throw new Error(`${path}:${i + 1} is not valid JSON: ${(err as Error).message}`)
      }
    })
}

/**
 * The ignore file of a map folder, written only when the folder has none. It keeps every
 * local file out of version control except the map's log and the pipeline log
 * (#map-local-ignore). werk never edits the project's own ignore file.
 */
export function writeIgnoreFile(logPath: string): void {
  const ignore = join(dirname(logPath), '.gitignore')
  if (existsSync(ignore)) return
  writeFileSync(ignore, `*\n!.gitignore\n!${basename(logPath)}\n!pipeline.jsonl\n`)
}

/** The map is created by its first event, with its ignore file. */
function createMapFolder(logPath: string): void {
  mkdirSync(dirname(logPath), { recursive: true })
  if (!existsSync(logPath)) writeIgnoreFile(logPath)
}

/** #map-manager-only-writer: every writer of the map log appends here, so a write from the
 *  assistant's role refuses here too, whichever command or module makes it. */
function guardWrite(): void {
  const refusal = mapWriteRefusal(process.env[ROLE_ENV])
  if (refusal) throw new Error(refusal)
}

/** Append one event. The seq and the timestamp are assigned here, not by the caller. */
export function append(
  type: EventType,
  payload: unknown,
  opts: { actor?: 'you' | 'agent'; path?: string; at?: string; session?: string; convo?: string } = {},
): Event {
  const path = opts.path ?? paths.log
  guardWrite()
  createMapFolder(path)
  const prev = readEvents(path)
  const event: Event = {
    seq: prev.length === 0 ? 1 : prev[prev.length - 1].seq + 1,
    at: opts.at ?? new Date().toISOString(),
    actor: opts.actor ?? 'agent',
    type,
    payload,
    ...(opts.session ? { session: opts.session } : {}),
    ...(opts.convo ? { convo: opts.convo } : {}),
  }
  appendFileSync(path, JSON.stringify(event) + '\n')
  journalEvent('map', event, { werk: dirname(path) })
  watchTickets([...prev, event], boardBeside(path), path)
  return event
}

/**
 * Every writer of a card appends here, so this is where the open tickets are checked against
 * the change (#plan-ticket-watch). The board sits beside the log. A project with no board has
 * no tickets, and the watch does nothing.
 *
 * The configured board counts only when it sits in the log's own folder. A log in another
 * folder, such as the scratch project of an agent's test, is a different map: folding it against
 * this project's board would read every cited card as removed.
 */
export function boardBeside(logPath: string): string {
  return logPath === paths.log && dirname(paths.board) === dirname(logPath) ? paths.board : join(dirname(logPath), 'board.jsonl')
}

export function watchTickets(events: Event[], boardPath: string, source = ''): void {
  if (!existsSync(boardPath)) return
  try {
    const g = fold(events)
    const board = foldBoard(readBoard(boardPath))
    // #build-map-pinned: a run builds against the map as it was when it started. A card change
    // reaches the tickets of a run in progress only after the run ends, at the next map write.
    const running = (id: string) => {
      const pid = board.runs.get(board.tickets.get(id)?.run ?? '')?.pid
      if (pid === undefined) return false
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    }
    for (const e of ticketWatch(g, board)) {
      if ('id' in e.payload && running(e.payload.id)) continue
      if (e.type !== 'decision.changed') {
        appendBoard(e.type, e.payload, { path: boardPath })
        continue
      }
      // #build-missing-decision: the merged ticket stays done; a follow-up reworks it. The
      // tickets live beside the .werk directory that holds the board.
      const of = board.tickets.get(e.payload.id)!
      const live = (id: string) => g.nodes.has(id)
      // #st-followup-one-open: a rework that has not started takes the new changes in place.
      const open = openFollowUp([...board.tickets.values()], of.id, 'rework')
      const followUp = fileDecisionFollowUp(dirname(dirname(boardPath)), {
        g,
        of,
        changes: e.payload.changes,
        live,
        boardPath,
        open: open && !open.started ? open.ticket : undefined,
      })
      // What the watch folded, so a batch that compared against the wrong map can be traced.
      const seen = { source, events: events.length, cards: g.nodes.size }
      appendBoard('ticket.decision-changed', { id: of.id, reason: e.payload.reason, followUp, seen }, { path: boardPath })
    }
  } catch (err) {
    // The card change is already written. A failed watch must not undo or hide it.
    console.error(`werk: the ticket watch failed: ${(err as Error).message}`)
  }
}

/** Append many events in one pass. Used by the importer. */
export function appendMany(
  events: Array<{ type: EventType; payload: unknown; actor?: 'you' | 'agent'; at?: string; session?: string; convo?: string }>,
  path = paths.log,
): number {
  guardWrite()
  createMapFolder(path)
  const prev = readEvents(path)
  let seq = prev.length === 0 ? 0 : prev[prev.length - 1].seq
  const at = new Date().toISOString()
  const written: Event[] = events.map((e) => {
    seq += 1
    return {
      seq,
      at: e.at ?? at,
      actor: e.actor ?? 'agent',
      type: e.type,
      payload: e.payload,
      ...(e.session ? { session: e.session } : {}),
      ...(e.convo ? { convo: e.convo } : {}),
    }
  })
  appendFileSync(path, written.map((e) => JSON.stringify(e)).join('\n') + '\n')
  for (const event of written) journalEvent('map', event, { werk: dirname(path) })
  watchTickets([...prev, ...written], boardBeside(path), path)
  return written.length
}
