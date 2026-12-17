import type { Cost, PipelineEvent } from './events.ts'
import type { PipelineState, PipelineView, Step } from './state.ts'

export function emptyPipeline(): PipelineState {
  return { steps: new Map(), order: [], stamps: new Map(), setAside: [], passedOver: 0 }
}

const KNOWN = new Set(['pipeline:started', 'pipeline:ended', 'pipeline:cost-corrected', 'pipeline:stamped'])
export const isPipelineType = (type: string) => KNOWN.has(type)

/** A run id and a step id become part of a detail file's name, so they hold no path character. */
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value)
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0

export const stepKey = (run: string, id: string) => `${run}/${id}`

const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'] as const

function isCost(value: unknown): value is Cost {
  if (typeof value !== 'object' || value === null) return false
  const { usd, tokens } = value as { usd?: unknown; tokens?: unknown }
  if (!isCount(usd) || typeof tokens !== 'object' || tokens === null) return false
  return TOKEN_FIELDS.every((field) => isCount((tokens as Record<string, unknown>)[field]))
}

const COST_SHAPE = 'cost is {usd, tokens: {input, output, cacheRead, cacheWrite}}, all numbers of zero or more'

function stepOf(state: PipelineState, event: PipelineEvent): Step | string {
  if (!isId(event.run)) return 'the event names no run'
  if (!isId(event.step)) return 'the event names no step'
  const found = state.steps.get(stepKey(event.run, event.step))
  return found ?? `no started step ${event.step} in run ${event.run}`
}

/**
 * The reason a pipeline event is refused, or undefined when the log can take it. A write runs this before it appends,
 * and the fold runs it again on every line, so the two never disagree.
 */
export function refusal(state: PipelineState, event: PipelineEvent): string | undefined {
  switch (event.type) {
    case 'pipeline:started': {
      if (!isId(event.run)) return 'a started step needs a run id of letters, digits, dot, dash and underscore'
      if (!isId(event.step)) return 'a started step needs a step id of letters, digits, dot, dash and underscore'
      if (!isText(event.kind)) return 'a started step needs a kind'
      if (event.parent !== undefined && !isId(event.parent)) return 'the parent is a step id'
      if (event.label !== undefined && typeof event.label !== 'string') return 'the label is text'
      if (event.pass !== undefined && !(Number.isInteger(event.pass) && (event.pass as number) >= 1))
        return 'the pass number is a whole number from 1'
      if (state.steps.has(stepKey(event.run, event.step))) return `step ${event.step} of run ${event.run} started already`
      return undefined
    }
    case 'pipeline:ended': {
      const step = stepOf(state, event)
      if (typeof step === 'string') return step
      if (step.endedAt !== undefined) return `step ${step.id} of run ${step.run} ended already`
      if (!isCount(event.wallMs)) return 'an ended step needs its wall time in milliseconds'
      if (!isText(event.result)) return 'an ended step needs a result'
      if (event.cost !== undefined && !isCost(event.cost)) return COST_SHAPE
      if (event.result === 'red' && !(isText(event.gate) && isText(event.cause))) return 'a red step needs its gate and its cause'
      if (event.exitCode !== undefined && !Number.isInteger(event.exitCode)) return 'the exit code is a whole number'
      if (event.detail !== undefined && !isText(event.detail)) return 'the detail file is a path'
      return undefined
    }
    case 'pipeline:cost-corrected': {
      const step = stepOf(state, event)
      if (typeof step === 'string') return step
      if (step.endedAt === undefined) return `step ${step.id} of run ${step.run} has not ended: a correction replaces the cost of an ended step`
      return isCost(event.cost) ? undefined : COST_SHAPE
    }
    case 'pipeline:stamped': {
      if (!isId(event.run)) return 'a stamp needs a run id'
      if (!isText(event.commit)) return 'a stamp needs the commit of the pipeline code'
      if (event.changes !== undefined && !isText(event.changes)) return 'the hash of the changes is text'
      return undefined
    }
    default:
      return `no rule for ${event.type}`
  }
}

/** Applies an event that `refusal` accepted. */
function apply(state: PipelineState, event: PipelineEvent): void {
  const run = event.run as string
  switch (event.type) {
    case 'pipeline:started': {
      const id = event.step as string
      const key = stepKey(run, id)
      state.steps.set(key, {
        run,
        id,
        kind: event.kind as string,
        ...(typeof event.label === 'string' ? { label: event.label } : {}),
        ...(typeof event.parent === 'string' ? { parent: event.parent } : {}),
        ...(typeof event.pass === 'number' ? { pass: event.pass } : {}),
        startedAt: event.at,
      })
      state.order.push(key)
      return
    }
    case 'pipeline:ended': {
      const step = state.steps.get(stepKey(run, event.step as string)) as Step
      step.endedAt = event.at
      step.wallMs = event.wallMs as number
      step.result = event.result as string
      if (event.cost !== undefined) step.cost = event.cost as Cost
      if (typeof event.gate === 'string') step.gate = event.gate
      if (typeof event.cause === 'string') step.cause = event.cause
      if (typeof event.exitCode === 'number') step.exitCode = event.exitCode
      if (typeof event.detail === 'string') step.detail = event.detail
      return
    }
    case 'pipeline:cost-corrected':
      // The latest correction wins. The original line stays in the log.
      ;(state.steps.get(stepKey(run, event.step as string)) as Step).cost = event.cost as Cost
      return
    case 'pipeline:stamped':
      state.stamps.set(run, { run, commit: event.commit as string, ...(typeof event.changes === 'string' ? { changes: event.changes } : {}) })
  }
}

/**
 * Folds the whole pipeline log. A line of an unknown type is counted and passed over. A known line that fits no started step,
 * or breaks a rule, is set aside with its position and the reason.
 */
export function foldPipeline(events: Iterable<PipelineEvent>): PipelineState {
  const state = emptyPipeline()
  let line = 0
  for (const event of events) {
    line++
    if (!isPipelineType(event.type)) {
      state.passedOver++
      continue
    }
    const why = refusal(state, event)
    if (why) state.setAside.push({ line, type: event.type, why })
    else apply(state, event)
  }
  return state
}

export function pipelineView(state: PipelineState): PipelineView {
  return {
    steps: state.order.map((key) => state.steps.get(key) as Step),
    stamps: [...state.stamps.values()],
    setAside: state.setAside,
  }
}
