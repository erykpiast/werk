import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type BoardState, blockingRun, decisionFields, latestObligation, type Run, runDecisions, type Ticket } from '@werk/board'
import {
  buildDigest,
  type CardStep,
  deadBuilds,
  decisionCardSteps,
  followUpTicket,
  gapFollowUpTicket,
  type ReviewDigest,
  recoveryEvents,
  reviewTag,
  runIdFor,
  storyLines,
  ticketChecks,
  ticketWord,
} from '@werk/build'
import type { Actor } from '@werk/identity-port'
import { createLocalIdentity } from '@werk/identity-local'
import {
  dependencyClosure,
  type LogEvent,
  type MapState,
  normalizeId,
  type Plan,
  planAdd,
  planDiscard,
  planKill,
  planLink,
  planStatus,
  proofOf,
} from '@werk/map'
import { acceptanceCriteria, cardVersions, checkOwnTicket, parseNumbers, parseTicket, ticketFields, whatToBuild } from '@werk/tickets'
import { OperationError, type OperationName, type Request, type Response, type WhoCalls } from '@werk/wire'
import type { BoardAccess } from './board-ops.ts'
import { commit, event } from './board-write.ts'
import { isAlive } from './lock.ts'
import { planPaths } from './mapfolder.ts'
import { placeTickets } from './place.ts'
import { blockingMessage, subtreeChain } from './run-guard.ts'
import { splitTicketId, ticketFile, ticketNumbers } from './ticket-files.ts'
import type { WorkerHost } from './worker-host.ts'

/** What the run operations need from the core: the board, and the host that starts and stops the pipeline worker. */
export interface RunAccess {
  board: BoardAccess
  workers: WorkerHost
  /** The map's one write path: plans against the folded map, checks every event, then appends all of them or none. */
  write(who: WhoCalls, plan: (state: MapState, actor: Actor) => Plan): Promise<{ lines: string[] }>
}

type RunOps =
  | 'run.start'
  | 'run.stop'
  | 'run.record'
  | 'run.brief'
  | 'run.end'
  | 'run.gate'
  | 'run.follow-up'
  | 'run.gap-follow-up'
  | 'run.propose-decisions'
  | 'run.review-accepted'
  | 'run.decide'
  | 'run.followed'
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
  'board:run-waiting',
  'board:plan-started',
  'board:plan-step',
  'board:plan-ended',
  'board:build-started',
  'board:pass-ended',
  'board:graded',
  'board:held-out',
  'board:held-final',
  'board:session-started',
  'board:session-ended',
  'board:main-checked',
  'board:over-budget',
  'board:budget-spent',
  'board:obligation-opened',
  'board:arbiter-started',
  'board:ruled',
  'board:arbiter-blocked',
  'board:advised',
  'board:moved',
])
const LOOP_MAKERS = new Set(['builder-loop', 'merge-loop', 'trigger'])

const inSubtree = (subtree: string) => (ticket: Ticket) => ticket.id.startsWith(`${subtree}/`) && ticket.archived === undefined

/** Appends events in order, each checked against the board as the one before left it. */
export async function appendAll(board: BoardAccess, actor: string, events: { type: string; [field: string]: unknown }[]): Promise<void> {
  if (events.length === 0) return
  await board.write(async (_before, append) => {
    for (const { type, ...fields } of events) await commit(await board.read(), append, event(type, actor, fields))
  })
}

/**
 * Writes a follow-up ticket of a ticket into its subtree under the next free number and puts it on the board (#build-followup-file). `texts` gives the
 * candidate files from the source ticket's fields, best first: the first that passes the ticket's own checks is filed, and none that passes means no filing.
 */
async function fileFollowUp(
  access: RunAccess,
  actor: string,
  id: string,
  state: BoardState,
  texts: (fields: { cites: string[]; touches: string[] }) => string[],
): Promise<string> {
  const { subtree } = splitTicketId(id)
  const source = ticketFile(access.board.root, id)
  const fields = source ? ticketFields(source.text) : { cites: [], touches: [] as string[] }
  const taken = [
    ...ticketNumbers(access.board.root, subtree),
    ...[...state.tickets.keys()].filter((k) => k.startsWith(`${subtree}/`)).map((k) => splitTicketId(k).number),
  ]
  const number = Math.max(0, ...taken) + 1
  const name = `${String(number).padStart(2, '0')}-follow-up-${ticketWord(id)}.md`
  const candidates = texts(fields)
  const text = candidates.find((candidate) => checkOwnTicket(name, candidate).length === 0)
  if (text === undefined) {
    const failures = checkOwnTicket(name, candidates[candidates.length - 1] as string).map((failure) => `${failure.check}: ${failure.message}`)
    throw refused(`the follow-up ${name} fails the ticket checks and is not filed: ${failures.join('; ')}`)
  }
  const folder = planPaths(access.board.root, subtree).tickets
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, name), text)
  const placed = await placeTickets(access.board, subtree, actor, name, id)
  if (placed.failed || placed.placed.length === 0) throw refused(`the follow-up ${name} did not go on the board: ${placed.lines.join('; ')}`)
  return (placed.placed[0] as { id: string }).id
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

/** The runs that a person is stopping: a worker that exits because of the stop is no dead build (#build-died). */
const stopping = new Set<string>()

/**
 * Looks for dead builds: a building ticket whose session has a start, no end, and a process that is gone (#build-died). Each gets its end with died, and its
 * dead pass is recorded red with no cost and no wall time. Returns the runs whose loop held a dead build, which the caller starts again. `only` limits the look
 * to the tickets of one run.
 */
export async function reapDead(access: RunAccess, only?: string): Promise<string[]> {
  const state = await access.board.read()
  const dead = deadBuilds(
    [...state.tickets.values()],
    isAlive,
    (ticket) => latestObligation(state, ticket)?.id,
    (ticket) =>
      (only !== undefined && !ticket.session?.id.startsWith(`${only}.`)) || [...stopping].some((run) => ticket.session?.id.startsWith(`${run}.`)),
  )
  const runs = new Set<string>()
  for (const build of dead) {
    await appendAll(access.board, 'loop', build.events)
    const run = build.run && state.runs.get(build.run)
    if (run && !run.endedAt) runs.add(run.id)
  }
  return [...runs]
}

/** What follows the exit of a worker, and the start of the core: the dead builds are ended, the tickets are put back, and the run of a dead build starts again as its own process group (#build-died). */
export async function recoverRun(access: RunAccess, run: string, reason: string): Promise<void> {
  const mine = stopping.has(run) ? [] : await reapDead(access, run)
  await settle(access, run, reason)
  if (mine.includes(run)) {
    const started = (await access.board.read()).runs.get(run)
    if (started) await startRun(access, started.subtree, { outlive: true, ...(started.budget === undefined ? {} : { budget: started.budget }) })
  }
}

/** Looks at every run that is not ended as the core starts: the loop of a dead build starts again, and the loop of a live one is left alone. */
export async function recoverDeadBuilds(access: RunAccess): Promise<void> {
  for (const run of await reapDead(access)) await recoverRun(access, run, 'the loop died').catch(() => {})
}

/** Why a card cannot be named by a decision or by a record of the cards a pass followed: it must be a real, decided card that is still in the map. */
function cardProblem(map: MapState, id: string): string | undefined {
  const card = map.cards.get(id)
  if (card?.kind !== 'card') return `no card #${id} in the map`
  if (map.removals.some((removal) => removal.nodes.includes(id))) return `#${id} is removed from the map`
  if (card.ghost) return `#${id} is only proposed: name a decided card`
  return card.status === 'decided' ? undefined : `#${id} is ${card.status}: name a decided card`
}

const cardsOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).filter((id): id is string => typeof id === 'string' && id.trim() !== '').map((id) => normalizeId(id.trim()))

/** The step as one plan of the map. */
function stepPlan(step: CardStep): (state: MapState) => Plan {
  switch (step.op) {
    case 'add':
      return () =>
        planAdd({
          id: step.id,
          kind: step.kind,
          title: step.title,
          status: 'open',
          ...(step.why === undefined ? {} : { why: step.why }),
          ...(step.whyNot === undefined ? {} : { whyNot: step.whyNot }),
          ...(step.parent === undefined ? {} : { parent: step.parent }),
          ...(step.who === undefined ? {} : { who: step.who }),
          ...(step.unchallenged === undefined ? {} : { unchallenged: step.unchallenged }),
        })
    case 'link':
      return (state) => planLink(state, { from: step.from, to: step.to, type: step.type, why: step.why })
    case 'kill':
      return () => planKill({ id: step.id, form: 'manual', text: step.text })
    case 'status':
      return () => planStatus({ id: step.id, status: step.status })
  }
}

/** What the session of the run's review wrote to the map, read from the log by its session tag: the cards it discarded and proposed, the cards it proposed an amend of, and whether an accept carried its tag. */
function reviewFacts(events: LogEvent[], run: string): Omit<ReviewDigest, 'entries'> {
  const tag = reviewTag(run)
  const mine = events.filter((event) => event.session === tag)
  const ids = (type: string, keep: (event: LogEvent) => boolean = () => true) =>
    mine.filter((event) => event.type === type && keep(event)).map((event) => String(event.id))
  return {
    discarded: ids('map:discarded', (event) => event.id !== undefined && !String(event.id).includes(':opt')),
    proposed: ids('map:node-added', (event) => event.kind === 'card'),
    amended: ids('map:proposed'),
    dropped: mine.some((event) => event.type === 'map:accepted'),
  }
}

function digestOf(state: BoardState, run: Run, extra: { review?: ReviewDigest } = {}): string {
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
      ...(t.heldFinal ? { heldFinal: t.heldFinal } : {}),
      ...(t.overBudget ? { overBudget: true } : {}),
    }))
  const own = tickets.map((t) => state.tickets.get(t.id) as Ticket)
  const proposed = runDecisions(state, run.id)
    .filter((decision) => run.proposed?.includes(decision.id))
    .map((decision) => ({ id: decision.id, rule: decision.rule }))
  return buildDigest({
    run: run.id,
    subtree: run.subtree,
    tickets,
    proposed,
    mainChecks: run.mainChecks,
    arbiter: run.arbiter,
    questions: own.filter((t) => t.question !== undefined).map((t) => ({ ticket: t.id, title: t.title, question: t.question as string })),
    rulings: own.flatMap((t) => t.rulings.map((r) => ({ ticket: t.id, ...r }))),
    advice: own.flatMap((t) => t.advice.map((a) => ({ ticket: t.id, ...a }))),
    ...(run.budget !== undefined && run.budgetSpent !== undefined ? { budget: { limit: run.budget, spent: run.budgetSpent } } : {}),
    ...(extra.review ? { review: extra.review } : {}),
  })
}

/** One start at a time, so two calls cannot both find the subtree free. */
let starting: Promise<unknown> = Promise.resolve()

/** Runs a start after every earlier start has ended. A start of a run, a resume and a Build press all go through it. */
export function oneStartAtATime<T>(start: () => Promise<T>): Promise<T> {
  const job = starting.then(start)
  starting = job.catch(() => {})
  return job
}

async function startRun(
  access: RunAccess,
  subtreeRef: string,
  options: { outlive?: boolean; budget?: number } = {},
): Promise<{ run: string; resumed: boolean; lines: string[] }> {
  const subtree = normalizeId(subtreeRef)
  const state = await access.board.read()
  if (!state.target) throw refused('no target: run `werk target <path>` to set the repository that builds')
  const map = await access.board.readMap()
  const top = map.cards.get(subtree)
  if (top?.kind !== 'card' || top.ghost) throw refused(`no card #${subtree} in the map`)
  if (![...state.tickets.values()].some(inSubtree(subtree)))
    throw refused(`no ticket of #${subtree} is on the board: run \`werk ticket place ${subtree}\``)

  // A run or a plan in progress on this subtree or on an ancestor refuses the start, and says which one (#build-run-guard).
  const blocking = blockingRun(state, subtreeChain(map, subtree), isAlive)
  if (blocking) throw refused(blockingMessage(blocking))

  const open = [...state.runs.values()].find((run) => run.subtree === subtree && !run.endedAt)
  const id = open?.id ?? runIdFor(subtree, [...state.runs.values()].filter((run) => run.subtree === subtree).length)
  const before = open?.pid ?? null

  let exited: string | undefined
  await access.workers.start(
    id,
    subtree,
    (code, output) => {
      exited = `the worker of run ${id} exited with ${code === null ? 'a signal' : `code ${code}`}${output.trim() ? `: ${output.trim()}` : ''}`
      void recoverRun(access, id, 'the loop exited').catch(() => {})
    },
    options,
  )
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
    const budget = request.budget
    if (budget !== undefined && !(typeof budget === 'number' && Number.isFinite(budget) && budget > 0))
      throw new OperationError('the budget is dollars above zero', 'bad-request')
    return oneStartAtATime(() => startRun(access, subtree, budget === undefined ? {} : { budget }))
  },

  async 'run.stop'(access, request) {
    need(request?.actor, 'the actor')
    const run = (await access.board.read()).runs.get(need(request.run, 'the run'))
    if (!run) throw refused(`no run ${request.run} on the board`)
    if (run.endedAt) throw refused(`run ${run.id} ended already`)
    stopping.add(run.id)
    if (run.pid !== null && isAlive(run.pid)) await access.workers.stop(run.id, run.pid)
    // The worker moves its own tickets back on its way out. Whatever it left is settled here.
    await settle(access, run.id, 'a person stopped the run')
    stopping.delete(run.id)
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
    const index = [...map.cards.values()]
      .filter((card) => card.kind === 'card' && cardProblem(map, card.id) === undefined)
      .map((card) => ({ id: card.id, title: card.title }))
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
      index,
      versions: cardVersions(await access.board.readMapEvents(), cited),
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
    // The review's own writes come from the log by its session tag, and an accept that carried the tag drops its report (#build-run-review).
    const facts = reviewFacts(await access.board.readMapEvents(), run.id)
    const entries = facts.dropped || !Array.isArray(request.review) ? [] : request.review
    const hasReview = Array.isArray(request.review) || facts.dropped || facts.discarded.length + facts.proposed.length + facts.amended.length > 0
    const digest = digestOf(state, run, hasReview ? { review: { ...facts, entries } } : {})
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
    return {
      id: await fileFollowUp(access, actor, id, state, (fields) => {
        const build = (checks: { name: string; tail: string }[]) =>
          followUpTicket({ ticket: id, title: merged.title, cites: fields.cites, touches: fields.touches, checks })
        // A tail that no ticket may hold, such as one the checks refuse, is left out: the follow-up still names each red check.
        return [build(request.checks), build(request.checks.map((check) => ({ name: check.name, tail: '' })))]
      }),
    }
  },
  async 'run.gap-follow-up'(access, request) {
    const actor = need(request?.actor, 'the actor')
    const id = need(request.ticket, 'the ticket')
    const state = await access.board.read()
    const merged = state.tickets.get(id)
    if (!merged) throw refused(`no ticket ${id} on the board`)
    if (!Array.isArray(request.gaps) || request.gaps.length === 0) throw new OperationError('a follow-up names at least one gap', 'bad-request')
    const checks = Array.isArray(request.checks) ? request.checks : []
    return {
      id: await fileFollowUp(access, actor, id, state, (fields) => {
        const build = (keepExtension: boolean) =>
          gapFollowUpTicket({
            ticket: id,
            title: merged.title,
            number: splitTicketId(id).number,
            touches: fields.touches,
            checks,
            gaps: request.gaps,
            keepExtension,
          })
        // A file name that still reads as a path to the ticket checks goes without its extension. A follow-up that still fails them is not filed.
        return [build(true), build(false)]
      }),
    }
  },
  async 'run.propose-decisions'(access, request) {
    need(request?.actor, 'the actor')
    const state = await access.board.read()
    const run = state.runs.get(need(request.run, 'the run'))
    if (!run) throw refused(`no run ${request.run} on the board`)
    if (run.endedAt) throw refused(`run ${run.id} ended already`)
    const who = { actor: 'agent' }
    // Each decision becomes one proposed card that is already decided. It happens once: a run that resumes after the cards were proposed proposes none again.
    if (!run.proposed) {
      const made: string[] = []
      for (const decision of runDecisions(state, run.id)) {
        const created: string[] = []
        try {
          for (const step of decisionCardSteps(decision)) {
            await access.write(who, stepPlan(step))
            if (step.op === 'add') created.push(step.id)
          }
          made.push(decision.id)
        } catch (error) {
          // A decision whose card the map refuses leaves no half card behind: what was proposed of it is discarded, and the digest lists the decision as it was.
          if (!(error instanceof OperationError)) throw error
          if (created[0] !== undefined) await access.write(who, (map) => planDiscard(map, { id: created[0] as string })).catch(() => {})
        }
      }
      await access.board.write((current, append) => commit(current, append, event('board:cards-proposed', 'loop', { run: run.id, cards: made })))
    }
    const now = await access.board.read()
    const decided = new Set(now.runs.get(run.id)?.proposed ?? [])
    const map = await access.board.readMap()
    const taggedGhosts = (await access.board.readMapEvents())
      .filter((e) => e.type === 'map:node-added' && e.kind === 'card' && typeof e.session === 'string' && e.session.startsWith(`${run.id}.`))
      .map((e) => String(e.id))
    const ids = [...new Set([...decided, ...taggedGhosts])].filter((id) => map.cards.get(id)?.ghost === true)
    return {
      cards: ids.map((id) => {
        const card = map.cards.get(id)
        return { id, title: card?.title ?? '', why: card?.why ?? '', parent: card?.parent ?? '' }
      }),
    }
  },

  async 'run.review-accepted'(access, request) {
    const run = need(request?.run, 'the run')
    const tag = reviewTag(run)
    return { accepted: (await access.board.readMapEvents()).some((e) => e.type === 'map:accepted' && e.session === tag) }
  },

  async 'run.decide'(access, request) {
    const id = normalizeId(need(request?.ticket, 'the ticket'))
    const state = await access.board.read()
    if (!state.tickets.has(id)) throw refused(`no ticket ${id} on the board`)
    const obligation = latestObligation(state, id)
    if (!obligation) throw refused(`${id} has no card obligation: a decision belongs to a build that has started`)
    const parsed = decisionFields({
      ticket: id,
      obligation: obligation.id,
      question: need(request.question, 'the question'),
      options: Array.isArray(request.options) ? request.options : [],
      chosen: need(request.chosen, 'the chosen option'),
      rule: need(request.rule, 'the rule'),
      why: need(request.why, 'the why'),
      review: need(request.review, 'the review condition'),
      cards: cardsOf(request.cards),
      basis: Array.isArray(request.basis) ? request.basis : [],
      ...(typeof request.unchallenged === 'string' ? { unchallenged: request.unchallenged } : {}),
    })
    if (!parsed.ok) throw refused(parsed.error)
    const map = await access.board.readMap()
    const named = [parsed.fields.card as string, ...(parsed.fields.basis as { card: string }[]).map((b) => b.card)]
    for (const card of named) {
      const problem = cardProblem(map, card)
      if (problem) throw refused(problem)
    }
    const who = identity.actorFor({ actor: request.actor })
    await access.board.write((current, append) => commit(current, append, event('board:decided', who.id, parsed.fields)))
    return { lines: [`recorded the decision on ${id}: it becomes a decided proposed card under #${parsed.fields.card as string} when the run ends`] }
  },

  async 'run.followed'(access, request) {
    const obligationId = need(request?.obligation, 'the obligation')
    const state = await access.board.read()
    const obligation = state.obligations.get(obligationId)
    if (!obligation) throw refused(`no obligation ${obligationId}: it is the id that the build's prompt names`)
    const cards = cardsOf(request.cards)
    const map = await access.board.readMap()
    for (const card of cards) {
      const problem = cardProblem(map, card)
      if (problem) throw refused(problem)
    }
    const who = identity.actorFor({ actor: request.actor })
    await access.board.write((current, append) =>
      commit(current, append, event('board:followed', who.id, { id: obligation.ticket, obligation: obligation.id, cards })),
    )
    return { lines: [`closed ${obligation.id}: no new decision, ${cards.map((card) => `#${card}`).join(', ')} followed`] }
  },
}

export const isRunOperation = (name: OperationName): name is RunOps => Object.hasOwn(runHandlers, name)
