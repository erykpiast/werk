import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { BoardState, Ticket } from '@werk/board'
import { findingText, parseFindings, ticketChecks, ticketWord } from '@werk/build'
import type { MapState } from '@werk/map'
import type { PipelineState, Step } from '@werk/pipeline'
import { acceptanceCriteria, ticketFields, whatToBuild } from '@werk/tickets'
import type { DrawerBuild, DrawerStep, TicketDecision, TicketDetail } from '@werk/wire'
import { mapPaths } from './mapfolder.ts'
import { ticketFile } from './ticket-files.ts'

/** How many lines of a session log the drawer shows, and how long one of them may be. */
const LOG_LINES = 80
const LINE_CHARS = 2000
/** How much of a check's output or a judge's answer the drawer carries for one step. */
const OUTPUT_CHARS = 6000

/** The last lines of a session log, oldest first. A log that is not there yet gives none. A relative path is read from the folder that holds the logs (#pipe-builder-running). */
export function logTail(root: string, log: string): string[] {
  const path = isAbsolute(log) ? log : join(mapPaths(root).folder, log)
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .slice(-LOG_LINES)
    .map((line) => line.slice(0, LINE_CHARS))
}

/** Where a decision's card stands: not made until the run ends, then a proposal, accepted, or gone when the map no longer holds it (#ui-board-drawer). */
function stateOf(map: MapState, state: BoardState, decisionId: string, run: string): TicketDecision['state'] {
  if (!state.runs.get(run)?.proposed?.includes(decisionId)) return 'recorded'
  const card = map.cards.get(decisionId)
  if (!card || map.removals.some((removal) => removal.nodes.includes(decisionId))) return 'gone'
  return card.ghost ? 'proposal' : 'accepted'
}

/** The text of a step's detail file, or undefined when the step has none or the file is gone. The path is read only from inside the map folder. */
function detailText(root: string, step: Step): string | undefined {
  if (step.detail === undefined) return undefined
  const folder = mapPaths(root).folder
  const path = join(folder, step.detail)
  if (!path.startsWith(`${folder}/`) || !existsSync(path)) return undefined
  return readFileSync(path, 'utf8')
}

function drawerStep(root: string, step: Step): DrawerStep {
  const base: DrawerStep = {
    id: step.id,
    kind: step.kind,
    label: step.label ?? step.id,
    ...(step.parent === undefined ? {} : { parent: step.parent }),
    ...(step.pass === undefined ? {} : { pass: step.pass }),
    startedAt: step.startedAt,
    ...(step.endedAt === undefined ? {} : { endedAt: step.endedAt }),
    ...(step.wallMs === undefined ? {} : { wallMs: step.wallMs }),
    ...(step.result === undefined ? {} : { result: step.result }),
    ...(step.gate === undefined ? {} : { gate: step.gate }),
    ...(step.cause === undefined ? {} : { cause: step.cause }),
  }
  if (step.kind === 'check' || step.kind === 'held-check') {
    const text = step.result === 'red' ? detailText(root, step) : undefined
    return text === undefined ? base : { ...base, output: text.slice(-OUTPUT_CHARS) }
  }
  if (step.kind === 'review' || step.kind === 'visual') {
    const text = detailText(root, step)
    return text === undefined ? base : { ...base, findings: parseFindings(text).map(findingText) }
  }
  return base
}

/** Every build of a ticket with its steps, oldest first. A step belongs to the build whose step id its own id starts with, whatever run wrote it (#ui-board-pipeline). */
export function ticketBuilds(root: string, state: BoardState, pipeline: PipelineState, ticket: Ticket): DrawerBuild[] {
  const word = ticketWord(ticket.id)
  const own = /^(.+)\.b(\d+)(\..*)?$/
  const builds = new Map<number, { build?: Step; steps: Step[] }>()
  for (const key of pipeline.order) {
    const step = pipeline.steps.get(key) as Step
    const found = own.exec(step.id)
    if (!found || found[1] !== word) continue
    const n = Number(found[2])
    const entry = builds.get(n) ?? { steps: [] }
    if (found[3] === undefined) entry.build = step
    else entry.steps.push(step)
    builds.set(n, entry)
  }
  const history = state.history.get(ticket.id)
  return [...builds.entries()]
    .filter(([, entry]) => entry.build !== undefined)
    .sort(([a], [b]) => a - b)
    .map(([n, { build, steps }]) => {
      const head = build as Step
      return {
        n,
        startedAt: head.startedAt,
        ...(head.endedAt === undefined ? {} : { endedAt: head.endedAt }),
        ...(head.result === undefined ? {} : { result: head.result }),
        ...(head.gate === undefined ? {} : { gate: head.gate }),
        ...(head.cause === undefined ? {} : { cause: head.cause }),
        steps: steps.map((step) => drawerStep(root, step)),
        grades: [...(history?.builds[n - 1]?.grades ?? new Map())].map(([pass, grade]) => ({ pass, lines: grade.lines, missing: grade.missing })),
      }
    })
}

/** The drawer of one ticket: the brief from its file, the live log while a session runs, and the cards its builds made or followed. */
export function ticketDetail(root: string, state: BoardState, map: MapState, pipeline: PipelineState, ticket: Ticket): TicketDetail {
  const file = ticketFile(root, ticket.id)
  const fields = file ? ticketFields(file.text) : undefined
  const obligations = [...state.obligations.values()].filter((obligation) => obligation.ticket === ticket.id)
  return {
    id: ticket.id,
    brief:
      file && fields
        ? {
            whatToBuild: whatToBuild(file.text),
            criteria: acceptanceCriteria(file.text),
            cites: fields.cites,
            touches: fields.touches,
            checks: ticketChecks(file.text),
          }
        : null,
    since: state.history.get(ticket.id)?.since ?? '',
    builds: ticketBuilds(root, state, pipeline, ticket),
    log: ticket.column === 'building' && ticket.session ? logTail(root, ticket.session.log) : [],
    decisions: {
      started: obligations.length > 0,
      cards: state.decisions
        .filter((decision) => decision.ticket === ticket.id)
        .map((decision) => ({ id: decision.id, rule: decision.rule, state: stateOf(map, state, decision.id, decision.run) })),
      followed: [...new Set(obligations.flatMap((obligation) => obligation.followed))],
    },
  }
}
