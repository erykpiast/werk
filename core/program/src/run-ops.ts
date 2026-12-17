import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BoardState, Run, Ticket } from '@werk/board'
import { buildDigest, followUpTicket, recoveryEvents, runIdFor, storyLines, ticketChecks, ticketWord } from '@werk/build'
import { createLocalIdentity } from '@werk/identity-local'
import { dependencyClosure, normalizeId, proofOf } from '@werk/map'
import { acceptanceCriteria, checkOwnTicket, parseNumbers, parseTicket, ticketFields, whatToBuild } from '@werk/tickets'
import { OperationError, type OperationName, type Request, type Response } from '@werk/wire'
import type { BoardAccess } from './board-ops.ts'
import { commit, event } from './board-write.ts'
import { isAlive } from './lock.ts'
import { planPaths } from './mapfolder.ts'
import { placeTickets } from './place.ts'
import { splitTicketId, ticketFile, ticketNumbers } from './ticket-files.ts'
import type { WorkerHost } from './worker-host.ts'

/** What the run operations need from the core: the board, and the host that starts and stops the pipeline worker. */
export interface RunAccess {
  board: BoardAccess
  workers: WorkerHost
}

type RunOps = 'run.start' | 'run.stop' | 'run.record' | 'run.brief' | 'run.end' | 'run.gate' | 'run.follow-up'
type Handlers = { [K in RunOps]: (access: RunAccess, request: Request<K>) => Promise<Response<K>> }

const identity = createLocalIdentity()
/** How long a start waits for the worker to write the run's start. */
const START_WAIT_MS = 20000

const refused = (message: string) => new OperationError(message, 'refused')
const need = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new OperationError(`${what} is missing`, 'bad-request')
  return value
}

/** The loop events that the worker may write, and the makers a move of the loop may name. A person's moves and an agent's are other operations. */
const RECORDABLE = new Set([
  'board:run-started',
  'board:run-stopped',
  'board:build-started',
  'board:pass-ended',
  'board:graded',
  'board:held-out',
  'board:session-started',
  'board:session-ended',
  'board:main-checked',
  'board:moved',
])
const LOOP_MAKERS = new Set(['builder-loop', 'merge-loop', 'trigger'])

const inSubtree = (subtree: string) => (ticket: Ticket) => ticket.id.startsWith(`${subtree}/`) && ticket.archived === undefined

/** Appends events in order, each checked against the board as the one before left it. */
async function appendAll(board: BoardAccess, actor: string, events: { type: string; [field: string]: unknown }[]): Promise<void> {
  if (events.length === 0) return
  await board.write(async (_before, append) => {
    for (const { type, ...fields } of events) await commit(await board.read(), append, event(type, actor, fields))
  })
}

/** What a stopped or dead loop leaves: its tickets go back to ready and the run records the stop. A start of the same run resumes it. */
async function settle(access: RunAccess, runId: string, reason: string): Promise<boolean> {
  const state = await access.board.read()
  const run = state.runs.get(runId)
  if (!run || run.endedAt) return false
  const events = recoveryEvents([...state.tickets.values()], run.subtree, reason)
  const open = run.pid !== null
  if (events.length === 0 && !open) return false
  await appendAll(access.board, 'loop', [...events, ...(open ? [{ type: 'board:run-stopped', run: runId, reason }] : [])])
  return true
}

function digestOf(state: BoardState, run: Run): string {
  const tickets = state.order
    .map((id) => state.tickets.get(id) as Ticket)
    .filter(inSubtree(run.subtree))
    .map((t) => ({
      id: t.id,
      title: t.title,
      column: t.column,
      reason: t.reason,
      passes: t.passes,
      cost: t.cost,
      blockedBy: t.blockedBy,
      masked: t.masked,
      ...(t.held ? { held: t.held } : {}),
    }))
  return buildDigest({ run: run.id, subtree: run.subtree, tickets, mainChecks: run.mainChecks })
}

/** One start at a time, so two calls cannot both find the subtree free. */
let starting: Promise<unknown> = Promise.resolve()

async function startRun(access: RunAccess, subtreeRef: string): Promise<{ run: string; resumed: boolean; lines: string[] }> {
  const subtree = normalizeId(subtreeRef)
  const state = await access.board.read()
  if (!state.target) throw refused('no target: run `werk target <path>` to set the repository that builds')
  const map = await access.board.readMap()
  const top = map.cards.get(subtree)
  if (top?.kind !== 'card' || top.ghost) throw refused(`no card #${subtree} in the map`)
  if (![...state.tickets.values()].some(inSubtree(subtree)))
    throw refused(`no ticket of #${subtree} is on the board: run \`werk ticket place ${subtree}\``)

  // A run in progress on this subtree or on an ancestor refuses the start, and says which one (#build-run-guard).
  const ancestors: string[] = []
  for (let up = top.parent; up; up = map.cards.get(up)?.parent ?? null) ancestors.push(up)
  for (const run of state.runs.values()) {
    if (run.endedAt || run.pid === null || !isAlive(run.pid)) continue
    if (run.subtree === subtree || ancestors.includes(run.subtree)) {
      throw refused(
        `run ${run.id} is in progress on #${run.subtree} (process ${run.pid}): see its tickets with \`werk ticket list\`, or stop it first`,
      )
    }
  }

  const open = [...state.runs.values()].find((run) => run.subtree === subtree && !run.endedAt)
  const id = open?.id ?? runIdFor(subtree, [...state.runs.values()].filter((run) => run.subtree === subtree).length)
  const before = open?.pid ?? null

  let exited: string | undefined
  await access.workers.start(id, subtree, (code, output) => {
    exited = `the worker of run ${id} exited with ${code === null ? 'a signal' : `code ${code}`}${output.trim() ? `: ${output.trim()}` : ''}`
    void settle(access, id, 'the loop exited').catch(() => {})
  })
  const deadline = Date.now() + START_WAIT_MS
  for (;;) {
    const run = (await access.board.read()).runs.get(id)
    if (run && (run.endedAt || (run.pid !== null && run.pid !== before))) break
    if (exited) throw refused(exited)
    if (Date.now() > deadline) throw refused(`the worker of run ${id} did not start in ${START_WAIT_MS / 1000} seconds`)
    await Bun.sleep(25)
  }
  return { run: id, resumed: open !== undefined, lines: [`run ${id} ${open ? 'resumed' : 'started'} over #${subtree}`] }
}

export const runHandlers: Handlers = {
  async 'run.start'(access, request) {
    need(request?.actor, 'the actor')
    const subtree = need(request.subtree, 'the subtree')
    const job = starting.then(() => startRun(access, subtree))
    starting = job.catch(() => {})
    return job
  },

  async 'run.stop'(access, request) {
    need(request?.actor, 'the actor')
    const run = (await access.board.read()).runs.get(need(request.run, 'the run'))
    if (!run) throw refused(`no run ${request.run} on the board`)
    if (run.endedAt) throw refused(`run ${run.id} ended already`)
    if (run.pid !== null && isAlive(run.pid)) await access.workers.stop(run.id, run.pid)
    // The worker moves its own tickets back on its way out. Whatever it left is settled here.
    await settle(access, run.id, 'a person stopped the run')
    return { run: run.id, lines: [`run ${run.id} stopped`] }
  },

  async 'run.record'(access, request) {
    const actor = need(request?.actor, 'the actor')
    const run = need(request.run, 'the run')
    const { type, ...fields } = request.event ?? ({} as { type?: string })
    if (typeof type !== 'string' || !RECORDABLE.has(type)) throw new OperationError(`a loop does not write ${String(type)}`, 'bad-request')
    if (type === 'board:moved' && !LOOP_MAKERS.has(fields.maker as string))
      throw refused(`a move by ${String(fields.maker)} is not a loop's move: the command line makes the agent's moves`)
    await access.board.write((state, append) => commit(state, append, event(type, actor, { ...fields, run })))
    return { recorded: true }
  },

  async 'run.brief'(access, request) {
    const id = need(request?.ticket, 'the ticket')
    const state = await access.board.read()
    const ticket = state.tickets.get(id)
    if (!ticket) throw refused(`no ticket ${id} on the board`)
    const file = ticketFile(access.board.root, id)
    if (!file) throw refused(`no ticket file for ${id} in the subtree's ticket folder`)
    const { subtree } = splitTicketId(id)
    const map = await access.board.readMap()
    const paths = planPaths(access.board.root, subtree)
    const stories = parseNumbers(parseTicket(file.text).header.stories ?? '') ?? []
    const spec = existsSync(paths.spec) ? readFileSync(paths.spec, 'utf8') : ''
    const briefCard = (cardId: string) => {
      const card = map.cards.get(cardId)
      if (card?.kind !== 'card' || card.ghost) return []
      return [
        {
          id: card.id,
          title: card.title,
          why: card.why,
          body: card.body,
          options: proofOf(map, card.id)
            .options.filter((o) => !o.ghost)
            .map((o) => ({ title: o.title, whyNot: o.whyNot })),
        },
      ]
    }
    const cited = ticketFields(file.text).cites.map(normalizeId)
    const cards = cited.flatMap(briefCard)
    const closure = dependencyClosure(map, cited).flatMap(briefCard)
    return {
      ticket: id,
      title: ticket.title,
      subtree,
      text: file.text,
      stories: storyLines(spec, stories),
      cards,
      whatToBuild: whatToBuild(file.text),
      criteria: acceptanceCriteria(file.text),
      closure,
      checks: ticketChecks(file.text),
    }
  },

  async 'run.end'(access, request) {
    const actor = need(request?.actor, 'the actor')
    const state = await access.board.read()
    const run = state.runs.get(need(request.run, 'the run'))
    if (!run) throw refused(`no run ${request.run} on the board`)
    const busy = [...state.tickets.values()].filter(inSubtree(run.subtree)).filter((t) => t.column === 'building' || t.column === 'merging')
    if (busy.length > 0)
      throw refused(
        `run ${run.id} still has ${busy.map((t) => t.id).join(', ')} building or merging: a run ends when nothing more can build or merge`,
      )
    const digest = digestOf(state, run)
    await access.board.write((current, append) => commit(current, append, event('board:run-ended', actor, { run: run.id, digest })))
    return { run: run.id, digest }
  },

  async 'run.gate'(access, request) {
    const ref = need(request?.run, 'the run')
    const state = await access.board.read()
    if (!state.target) throw refused('no target: run `werk target <path>` to set the repository that builds')
    // A run id names a run; a subtree id names its latest run.
    const run = state.runs.get(ref) ?? [...state.runs.values()].filter((r) => r.subtree === normalizeId(ref)).at(-1)
    if (!run) throw refused(`no run ${ref} on the board`)
    if (request.approve) {
      if (request.session) throw refused('a builder session cannot approve a gate: only the person does')
      const who = identity.actorFor({ actor: request.actor })
      await access.board.write((current, append) => commit(current, append, event('board:gate-approved', who.id, { run: run.id })))
    }
    const after = (await access.board.read()).runs.get(run.id) as Run
    const gate = after.gate ?? 'not open'
    return {
      run: after.id,
      gate,
      digest: after.digest ?? '',
      lines: [`G2 of run ${after.id} is ${gate === 'approved' ? `approved by ${after.approvedBy}` : gate}`],
    }
  },

  async 'run.follow-up'(access, request) {
    const actor = need(request?.actor, 'the actor')
    const id = need(request.ticket, 'the ticket')
    const state = await access.board.read()
    const merged = state.tickets.get(id)
    if (!merged) throw refused(`no ticket ${id} on the board`)
    if (!Array.isArray(request.checks) || request.checks.length === 0)
      throw new OperationError('a follow-up names at least one red check', 'bad-request')
    const { subtree } = splitTicketId(id)
    const source = ticketFile(access.board.root, id)
    const fields = source ? ticketFields(source.text) : { cites: [], touches: [] as string[] }
    const taken = [
      ...ticketNumbers(access.board.root, subtree),
      ...[...state.tickets.keys()].filter((k) => k.startsWith(`${subtree}/`)).map((k) => splitTicketId(k).number),
    ]
    const number = Math.max(0, ...taken) + 1
    const name = `${String(number).padStart(2, '0')}-follow-up-${ticketWord(id)}.md`
    const build = (checks: { name: string; tail: string }[]) =>
      followUpTicket({ ticket: id, title: merged.title, cites: fields.cites, touches: fields.touches, checks })
    // A tail that no ticket may hold, such as one the checks refuse, is left out: the follow-up still names each red check.
    let text = build(request.checks)
    if (checkOwnTicket(name, text).length > 0) text = build(request.checks.map((check) => ({ name: check.name, tail: '' })))
    const folder = planPaths(access.board.root, subtree).tickets
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, name), text)
    const placed = await placeTickets(access.board, subtree, actor, name, id)
    if (placed.failed || placed.placed.length === 0) throw refused(`the follow-up ${name} did not go on the board: ${placed.lines.join('; ')}`)
    return { id: (placed.placed[0] as { id: string }).id }
  },
}

export const isRunOperation = (name: OperationName): name is RunOps => Object.hasOwn(runHandlers, name)
