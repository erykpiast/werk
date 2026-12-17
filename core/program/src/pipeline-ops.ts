import { ID_PATTERN, type PipelineEvent, type PipelineState, pipelineView, refusal } from '@werk/pipeline'
import { OperationError, type OperationName, type Request, type Response } from '@werk/wire'
import { mapPaths } from './mapfolder.ts'
import { type DetailKind, detailPath, writeDetail } from './pipeline-files.ts'
import { stampCode } from './stamp.ts'

/** What the pipeline operations need from the core: the folded log, the folder of werk's own code, and an append that no other write interleaves with. */
export interface PipelineAccess {
  root: string
  /** The repository that holds the pipeline code that runs: werk's own. */
  repo: string
  read(): Promise<PipelineState>
  /** Runs `fn` after every earlier write has ended, with the ignore rules of the detail files in place. `append` returns the position after the event. */
  write<T>(fn: (state: PipelineState, append: (event: PipelineEvent) => Promise<number>) => Promise<T>): Promise<T>
}

type PipelineOps = 'pipeline.read' | 'pipeline.start' | 'pipeline.end' | 'pipeline.correct-cost' | 'pipeline.stamp'
type Handlers = { [K in PipelineOps]: (pipeline: PipelineAccess, request: Request<K>) => Promise<Response<K>> }

const need = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new OperationError(`${what} is missing`, 'bad-request')
  return value
}

/** The fields of a request that an event carries, left out when the request gives none. */
const given = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

function event(type: string, actor: string, fields: Record<string, unknown>): PipelineEvent {
  return { type, at: new Date().toISOString(), actor, ...given(fields) }
}

/** Appends one event, or throws the reason that the log refuses it. The refusal is the rule of the fold. */
async function commit(state: PipelineState, append: (e: PipelineEvent) => Promise<number>, e: PipelineEvent): Promise<number> {
  const why = refusal(state, e)
  if (why) throw new OperationError(why, 'refused')
  return append(e)
}

export const pipelineHandlers: Handlers = {
  async 'pipeline.read'(pipeline) {
    return pipelineView(await pipeline.read())
  },

  async 'pipeline.start'(pipeline, request) {
    const actor = need(request?.actor, 'the actor')
    const { run, step, kind, label, parent, pass } = request
    return {
      position: await pipeline.write((state, append) =>
        commit(state, append, event('pipeline:started', actor, { run, step, kind, label, parent, pass })),
      ),
    }
  },

  async 'pipeline.end'(pipeline, request) {
    const actor = need(request?.actor, 'the actor')
    const { run, step, wallMs, result, cost, gate, cause, exitCode, detail } = request
    if (detail !== undefined && (typeof detail.text !== 'string' || (detail.kind !== 'transcript' && detail.kind !== 'check')))
      throw new OperationError('a detail is a transcript or a check output, with its text', 'bad-request')
    return pipeline.write(async (state, append) => {
      // The file name holds the run and the step, so it is made only from ids that the fold accepts.
      const named = typeof run === 'string' && typeof step === 'string' && ID_PATTERN.test(run) && ID_PATTERN.test(step)
      const path = detail && named ? detailPath(detail.kind, `${run}.${step}`) : undefined
      const ended = event('pipeline:ended', actor, { run, step, wallMs, result, cost, gate, cause, exitCode, detail: path })
      const why = refusal(state, ended)
      if (why) throw new OperationError(why, 'refused')
      // The file is written first, so a log line never names a file that is missing.
      const written = detail && named ? writeDetail(mapPaths(pipeline.root), detail.kind as DetailKind, `${run}.${step}`, detail.text) : null
      return { position: await append(ended), detail: written }
    })
  },

  async 'pipeline.correct-cost'(pipeline, request) {
    const actor = need(request?.actor, 'the actor')
    const { run, step, cost } = request
    return { position: await pipeline.write((state, append) => commit(state, append, event('pipeline:cost-corrected', actor, { run, step, cost }))) }
  },

  async 'pipeline.stamp'(pipeline, request) {
    const actor = need(request?.actor, 'the actor')
    const run = need(request?.run, 'the run')
    return pipeline.write(async (state, append) => {
      if (!ID_PATTERN.test(run)) throw new OperationError('a stamp needs a run id of letters, digits, dot, dash and underscore', 'refused')
      let code: ReturnType<typeof stampCode>
      try {
        code = stampCode(pipeline.repo, mapPaths(pipeline.root))
      } catch (error) {
        throw new OperationError((error as Error).message, 'refused')
      }
      await commit(state, append, event('pipeline:stamped', actor, { run, commit: code.commit, changes: code.changes }))
      return { run, commit: code.commit, ...(code.changes ? { changes: code.changes } : {}) }
    })
  },
}

export const isPipelineOperation = (name: OperationName): name is PipelineOps => Object.hasOwn(pipelineHandlers, name)
