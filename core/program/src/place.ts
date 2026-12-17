import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Column, Ticket } from '@werk/board'
import { type MapState, normalizeId } from '@werk/map'
import { cardVersions, checkOwnTicket, checkTickets, formatFailure, specStories, ticketFields, ticketNumber, type TicketFile } from '@werk/tickets'
import { OperationError } from '@werk/wire'
import type { BoardAccess } from './board-ops.ts'
import { commit, event } from './board-write.ts'
import { planPaths } from './mapfolder.ts'

const idOf = (subtree: string, number: number) => `${subtree}/${String(number).padStart(2, '0')}`

/** The decided real cards of a subtree: its top card and every card below it. A proposed card never counts, even when it carries the status decided (#plan-ticket-set-checks). */
export function subtreeCards(map: MapState, subtree: string): string[] {
  const found: string[] = []
  const pending = [subtree]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const card = map.cards.get(id)
    if (card?.kind === 'card' && !card.ghost && card.status === 'decided') found.push(id)
    for (const child of map.cards.values()) if (child.parent === id && child.kind === 'card') pending.push(child.id)
  }
  return found.sort()
}

const readTickets = (folder: string): { name: string; text: string }[] => {
  if (!existsSync(folder)) throw new OperationError(`no ticket folder at ${folder}`, 'refused')
  return readdirSync(folder)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') }))
}

type Placed = { id: string; column: Column }
type Result = { lines: string[]; placed: Placed[]; failed: boolean }

/**
 * Puts a subtree's ticket folder on the board, or with `only` one ticket file of it. Every ticket that passes its own checks goes on the board
 * as a planned ticket with the versions of the cards it cites; a ticket on the board already is replanned and keeps its column.
 * The one-ticket form runs that ticket's own checks only, and no set check (#build-place-tickets). `source` names the ticket that filed a follow-up (#build-followup-file), and `plan` the plan that places the ticket folder (#ui-board-plan-id).
 */
export async function placeTickets(
  board: BoardAccess,
  subtreeRef: string,
  actor: string,
  only?: string,
  source?: string,
  plan?: string,
): Promise<Result> {
  const subtree = normalizeId(subtreeRef)
  const map = await board.readMap()
  const top = map.cards.get(subtree)
  if (top?.kind !== 'card' || top.ghost) throw new OperationError(`no card #${subtree} in the map`, 'refused')
  const paths = planPaths(board.root, subtree)
  const events = await board.readMapEvents()

  return board.write(async (state, append) => {
    const archived = (name: string) => {
      const number = ticketNumber(name)
      return number !== undefined && state.tickets.get(idOf(subtree, number))?.archived !== undefined
    }
    const lines: string[] = []
    const placed: Placed[] = []
    let failed = false

    const put = async (file: { name: string; text: string }, reason: string | undefined) => {
      const number = ticketNumber(file.name) as number
      const id = idOf(subtree, number)
      const fields = ticketFields(file.text)
      const current = await board.read()
      const old = current.tickets.get(id)
      if (old && old.column !== 'ready' && old.column !== 'blocked') {
        lines.push(`${id}: kept as it is: it is in ${old.column}`)
        return
      }
      const cites = cardVersions(events, fields.cites)
      const blockedBy = fields.blockedBy.map((n) => idOf(subtree, n))
      await commit(
        current,
        append,
        event('board:planned', actor, {
          id,
          title: fields.title,
          blockedBy,
          touches: fields.touches,
          cites,
          ...(source === undefined ? {} : { source }),
          ...(plan === undefined ? {} : { plan }),
          ...(reason && !old ? { blockedReason: reason } : {}),
        }),
      )
      if (reason && old?.column === 'ready') {
        await commit(await board.read(), append, event('board:moved', actor, { id, to: 'blocked', maker: 'set-check', reason }))
      }
      const after = (await board.read()).tickets.get(id) as Ticket
      placed.push({ id, column: after.column })
      lines.push(`${id} is in ${after.column}`)
    }

    if (only !== undefined) {
      if (!/^[^/\\]+\.md$/.test(only) || ticketNumber(only) === undefined)
        throw new OperationError(`${only} is not a ticket file name: write <number>-<name>.md`, 'bad-request')
      const path = join(paths.tickets, only)
      if (!existsSync(path)) throw new OperationError(`no ticket file ${only} in ${paths.tickets}`, 'refused')
      if (archived(only))
        throw new OperationError(`${idOf(subtree, ticketNumber(only) as number)} is archived: restore it before it is placed`, 'refused')
      const file = { name: only, text: readFileSync(path, 'utf8') }
      const failures = checkOwnTicket(file.name, file.text)
      lines.push(...failures.map(formatFailure))
      if (failures.length > 0) failed = true
      else await put(file, undefined)
      return { lines, placed, failed }
    }

    const files: TicketFile[] = readTickets(paths.tickets).map((file) => ({ ...file, archived: archived(file.name) }))
    const spec = existsSync(paths.spec) ? specStories(readFileSync(paths.spec, 'utf8')) : undefined
    const result = checkTickets({ files, cards: subtreeCards(map, subtree), ...(spec ? { spec } : {}) })
    if (result.status === 'broken') throw new OperationError(result.problem, 'bad-request')
    failed = result.status === 'fail'
    lines.push(...result.lines)

    const reasons = new Map<string, string[]>()
    for (const failure of result.failures) {
      for (const name of failure.blocks) reasons.set(name, [...(reasons.get(name) ?? []), `${failure.check}: ${failure.message}`])
    }
    for (const name of result.passing) {
      const file = files.find((candidate) => candidate.name === name) as TicketFile
      await put(file, reasons.get(name)?.join('; '))
    }
    return { lines, placed, failed }
  })
}
