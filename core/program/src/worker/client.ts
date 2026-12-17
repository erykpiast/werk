import type { BoardView, Ticket } from '@werk/board'
import type { Cost, Stamp } from '@werk/pipeline'
import type { LoopEvent, Request, ReviewReportEntry, RunBrief } from '@werk/wire'
import { call, WireError } from '../wire-client.ts'

/** The core cannot be reached, so the worker can write nothing more. The tickets are settled by the next start of the run. */
export class CoreGone extends Error {}

const ACTOR = 'agent'

/** The worker's whole view of the core: the board, the map's brief of a ticket, and the writes of the loop. Nothing else of werk is read or written. */
export interface Client {
  board(): Promise<BoardView>
  ticket(id: string): Promise<Ticket>
  brief(ticket: string): Promise<RunBrief>
  stamp(): Promise<Stamp>
  record(event: LoopEvent): Promise<void>
  /** `pass` is the number of the builder pass that starts the step, counted from 1 within its build (#ui-board-pass-number). */
  stepStart(step: string, kind: string, label: string, parent?: string, pass?: number): Promise<void>
  stepEnd(
    step: string,
    end: {
      wallMs: number
      result: string
      cost?: Cost
      gate?: string
      cause?: string
      exitCode?: number
      detail?: { kind: 'transcript' | 'check'; text: string }
    },
  ): Promise<void>
  /** Proposes the run's decisions as cards that are already decided, and answers every card the run proposed (#build-decision-card). */
  proposeDecisions(): Promise<{ cards: { id: string; title: string; why: string; parent: string }[] }>
  /** Records one decision of the run for a ticket, as the arbiter makes it. The core checks it like the decision of a builder, and refuses what it cannot take (#build-arbiter). */
  decide(request: Omit<Request<'run.decide'>, 'actor' | 'session'>): Promise<void>
  /** Whether an accept that carries the review's session tag is in the log. */
  reviewAccepted(): Promise<boolean>
  end(review?: ReviewReportEntry[]): Promise<string>
  followUp(ticket: string, checks: { name: string; tail: string }[]): Promise<string>
  /** Files the follow-up of the small grader gaps that a ticket merges with; it waits until the ticket is done (#build-grade-defer). */
  followUpGaps(ticket: string, gaps: { item: string; gap: string }[], checks: string[]): Promise<string>
}

export function createClient(baseUrl: string, run: string): Client {
  const guard = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work
    } catch (error) {
      if (error instanceof WireError && error.code === 'unreachable') throw new CoreGone(error.message)
      throw error
    }
  }
  const board = () => guard(call(baseUrl, 'board.list', {}))
  return {
    board,
    async ticket(id) {
      const found = (await board()).tickets.find((ticket) => ticket.id === id)
      if (!found) throw new Error(`no ticket ${id} on the board`)
      return found
    },
    brief: (ticket) => guard(call(baseUrl, 'run.brief', { ticket })),
    stamp: () => guard(call(baseUrl, 'pipeline.stamp', { run, actor: ACTOR })),
    record: async (event) => void (await guard(call(baseUrl, 'run.record', { run, event, actor: ACTOR }))),
    async stepStart(step, kind, label, parent, pass) {
      await guard(
        call(baseUrl, 'pipeline.start', {
          run,
          step,
          kind,
          label,
          ...(parent === undefined ? {} : { parent }),
          ...(pass === undefined ? {} : { pass }),
          actor: ACTOR,
        }),
      )
    },
    async stepEnd(step, end) {
      await guard(call(baseUrl, 'pipeline.end', { run, step, actor: ACTOR, ...end }))
    },
    proposeDecisions: () => guard(call(baseUrl, 'run.propose-decisions', { run, actor: ACTOR })),
    decide: async (request) => void (await guard(call(baseUrl, 'run.decide', { ...request, actor: ACTOR }))),
    reviewAccepted: async () => (await guard(call(baseUrl, 'run.review-accepted', { run }))).accepted,
    end: async (review) => (await guard(call(baseUrl, 'run.end', { run, actor: ACTOR, ...(review ? { review } : {}) }))).digest,
    followUp: async (ticket, checks) => (await guard(call(baseUrl, 'run.follow-up', { run, ticket, checks, actor: ACTOR }))).id,
    followUpGaps: async (ticket, gaps, checks) => (await guard(call(baseUrl, 'run.gap-follow-up', { run, ticket, gaps, checks, actor: ACTOR }))).id,
  }
}

/** The same client with every step it starts marked with the number of the pass that starts it (#ui-board-pass-number). */
export const withPass = (client: Client, pass: number): Client => ({
  ...client,
  stepStart: (step, kind, label, parent) => client.stepStart(step, kind, label, parent, pass),
})
