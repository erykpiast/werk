import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { blockingRun, hasUnfinished, type Plan, planIdFor, type Run } from '@werk/board'
import { runIdFor } from '@werk/build'
import { type MapState, normalizeId, scopeBlockers } from '@werk/map'
import { type BuildOffer, OperationError, type OperationName, type Request, type Response } from '@werk/wire'
import { logTail } from './board-detail.ts'
import { isAlive } from './lock.ts'
import { mapPaths, planPaths } from './mapfolder.ts'
import { appendAll, oneStartAtATime, recoverRun, runHandlers, type RunAccess } from './run-ops.ts'
import { blockingMessage, subtreeChain } from './run-guard.ts'

type PlanOps = 'plan.offer' | 'plan.build' | 'plan.stop' | 'plan.detail'
type Handlers = { [K in PlanOps]: (access: RunAccess, request: Request<K>) => Promise<Response<K>> }

/** How long a press waits for the process to write the plan's start. */
const START_WAIT_MS = 20000
export const STOPPED_BY_PERSON = 'stopped by a person'

const refused = (message: string) => new OperationError(message, 'refused')
const need = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new OperationError(`${what} is missing`, 'bad-request')
  return value
}

/** Whether the subtree's ticket folder holds a ticket file (#ui-build-button). */
const hasTicketFolder = (root: string, subtree: string): boolean => {
  const folder = planPaths(root, subtree).tickets
  return existsSync(folder) && readdirSync(folder).some((name) => name.endsWith('.md'))
}

const decidedCard = (map: MapState, id: string) => {
  const card = map.cards.get(id)
  return card?.kind === 'card' && !card.ghost && card.status === 'decided' ? card : undefined
}

/**
 * What the Build control of a decided card offers. Build works when the plan's scope holds no open and no proto card and a ticket folder exists. A subtree with
 * unfinished tickets offers Resume instead. Every start is grey while a run or a plan is in progress on the subtree or an ancestor, and the grey control names why (#ui-build-resume).
 */
export async function buildOffer(access: RunAccess, subtreeRef: string): Promise<BuildOffer> {
  const subtree = normalizeId(subtreeRef)
  const state = await access.board.read()
  const map = await access.board.readMap()
  const top = decidedCard(map, subtree)
  if (!top) throw refused(`#${subtree} is not a decided card: only a decided card is built`)
  const action = hasUnfinished(state, subtree) ? 'resume' : 'build'
  const blocking = blockingRun(state, subtreeChain(map, subtree), isAlive)
  const cards = action === 'build' ? scopeBlockers(map, subtree) : []
  const planning = [...state.plans.values()].find((plan) => plan.subtree === subtree && !plan.endedAt && plan.pid !== null && isAlive(plan.pid))
  let reason: string | null = null
  if (blocking) reason = `Blocked by the run on ${map.cards.get(blocking.subtree)?.title ?? `#${blocking.subtree}`}`
  else if (cards.length > 0) reason = `Blocked by ${cards.length === 1 ? 'an open card' : 'open cards'}: ${cards.map((id) => `#${id}`).join(', ')}`
  else if (action === 'build' && !hasTicketFolder(access.board.root, subtree)) reason = `No ticket folder for #${subtree}: place its tickets first`
  else if (!state.target) reason = 'No target repository: set one before anything builds'
  return {
    subtree,
    action,
    reason,
    cards,
    blockedBy: blocking ? { run: blocking.id, subtree: blocking.subtree, plan: blocking.plan } : null,
    planning: planning ? planning.id : null,
  }
}

/** The process that holds a plan now: its own while it lives, else the loop of a run of its subtree. */
function liveProcess(plan: Plan, runs: Run[]): { pid: number; run?: Run } | undefined {
  if (!plan.endedAt && plan.pid !== null && isAlive(plan.pid)) return { pid: plan.pid, run: runs.find((run) => run.pid === plan.pid) }
  const run = runs.find((each) => each.subtree === plan.subtree && !each.endedAt && each.pid !== null && isAlive(each.pid))
  return run ? { pid: run.pid as number, run } : undefined
}

/** The latest transcript of a run's final held-out runs, as the last lines of its log (#ui-board-plan). */
function finalLog(root: string, run: string | undefined): string[] {
  if (run === undefined) return []
  const folder = join(mapPaths(root).folder, 'transcripts')
  if (!existsSync(folder)) return []
  const mine = readdirSync(folder)
    .filter((name) => name.startsWith(`${run}.`) && name.includes('.final'))
    .map((name) => ({ name, at: statSync(join(folder, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at)[0]
  return mine ? logTail(root, join('transcripts', mine.name)) : []
}

export const planHandlers: Handlers = {
  async 'plan.offer'(access, request) {
    return buildOffer(access, need(request?.subtree, 'the subtree'))
  },

  async 'plan.build'(access, request) {
    need(request?.actor, 'the actor')
    const subtree = normalizeId(need(request.subtree, 'the subtree'))
    return oneStartAtATime(async () => {
      // The refusal of a start in progress names the blocking run, as every start does (#build-run-guard).
      const blocking = blockingRun(await access.board.read(), subtreeChain(await access.board.readMap(), subtree), isAlive)
      if (blocking) throw refused(blockingMessage(blocking))
      const offer = await buildOffer(access, subtree)
      if (offer.reason) throw refused(offer.reason)
      if (offer.action === 'resume')
        throw refused(`#${subtree} has unfinished tickets: resume them, since a second plan would change tickets under a build`)
      const state = await access.board.read()
      const open = [...state.runs.values()].find((run) => run.subtree === subtree && !run.endedAt)
      const run = open?.id ?? runIdFor(subtree, [...state.runs.values()].filter((each) => each.subtree === subtree).length)
      const plan = planIdFor(subtree)
      const before = state.plans.get(plan)?.startedAt

      let exited: string | undefined
      // One detached process with no time limit: it outlives the server, and it writes the plan's start itself (#ui-build-button).
      await access.workers.start(
        run,
        subtree,
        (code) => {
          exited = `the process of plan ${plan} exited with ${code === null ? 'a signal' : `code ${code}`} before it wrote the plan's start`
          void recoverRun(access, run, 'the loop exited').catch(() => {})
        },
        { outlive: true, plan },
      )
      const deadline = Date.now() + START_WAIT_MS
      for (;;) {
        const started = (await access.board.read()).plans.get(plan)
        if (started && started.startedAt !== before) break
        if (exited) throw refused(exited)
        if (Date.now() > deadline) throw refused(`the process of plan ${plan} did not start in ${START_WAIT_MS / 1000} seconds`)
        await Bun.sleep(25)
      }
      return { plan, run, lines: [`plan ${plan} started over #${subtree}: it places the tickets and runs them`] }
    })
  },

  async 'plan.stop'(access, request) {
    const actor = need(request?.actor, 'the actor')
    const id = need(request.plan, 'the plan')
    const state = await access.board.read()
    const plan = state.plans.get(id)
    if (!plan) throw refused(`no plan ${id} on the board`)
    const live = liveProcess(plan, [...state.runs.values()])
    if (!live) throw refused(`plan ${id} has no process that works: it ended or stopped already`)
    // A loop that a person stops puts its tickets back to ready through the run's own stop. A plan whose process is not in a run is a process group to signal.
    if (live.run) await runHandlers['run.stop'](access, { run: live.run.id, actor })
    else await access.workers.stop(id, live.pid)
    const after = (await access.board.read()).plans.get(id)
    if (after && !after.endedAt) {
      await appendAll(access.board, 'loop', [{ type: 'board:plan-ended', plan: id, result: 'stopped', reason: STOPPED_BY_PERSON }]).catch(() => {})
    }
    return { plan: id, lines: [`plan ${id} stopped`] }
  },

  async 'plan.detail'(access, request) {
    const id = need(request?.id, 'the plan')
    const state = await access.board.read()
    const plan = state.plans.get(id)
    if (!plan) throw new OperationError(`no plan ${id} on the board`, 'not-found')
    const run = [...state.runs.values()].filter((each) => each.subtree === plan.subtree && each.startedAt >= plan.startedAt).at(-1)
    return { id, finalLog: finalLog(access.board.root, run?.id), digest: run?.digest ?? '' }
  },
}

export const isPlanOperation = (name: OperationName): name is PlanOps => Object.hasOwn(planHandlers, name)
