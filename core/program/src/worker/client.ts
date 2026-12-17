import type { BoardView, Ticket } from '@werk/board'
import type { Cost, Stamp } from '@werk/pipeline'
import type { LoopEvent, RunBrief } from '@werk/wire'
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
  stepStart(step: string, kind: string, label: string, parent?: string): Promise<void>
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
  end(): Promise<string>
  followUp(ticket: string, checks: { name: string; tail: string }[]): Promise<string>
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
    async stepStart(step, kind, label, parent) {
      await guard(call(baseUrl, 'pipeline.start', { run, step, kind, label, ...(parent === undefined ? {} : { parent }), actor: ACTOR }))
    },
    async stepEnd(step, end) {
      await guard(call(baseUrl, 'pipeline.end', { run, step, actor: ACTOR, ...end }))
    },
    end: async () => (await guard(call(baseUrl, 'run.end', { run, actor: ACTOR }))).digest,
    followUp: async (ticket, checks) => (await guard(call(baseUrl, 'run.follow-up', { run, ticket, checks, actor: ACTOR }))).id,
  }
}
