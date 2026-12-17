/** What one step of a pass answers: green, or red with the failure the next pass reads and the class of the failure (#build-failure-record). */
export type StepResult =
  | { result: 'green' }
  /**
   * `lines` names the judgement lines that failed the step, and `ids` the checks and tests that did, for the failure record's fingerprint.
   * `exhausted` says the output shows an exhausted machine, and `offline` that a model session ended on a lost connection while the status said down (#build-failure-record).
   */
  | { result: 'red'; failure: string; class: string; lines?: string[]; ids?: string[]; exhausted?: boolean; offline?: boolean }

/** One step of a pass. A later step runs only when every step with a lower rank is green (#build-ticket). */
export interface Step<Context> {
  name: string
  rank: number
  run(context: Context): Promise<StepResult>
}

export interface StepRegistry<Context> {
  /** A step added under a name that is registered already replaces it, so a reload of one step module works. */
  register(step: Step<Context>): void
  /** The steps by rank, lowest first. */
  list(): Step<Context>[]
}

export function createStepRegistry<Context>(): StepRegistry<Context> {
  const steps = new Map<string, Step<Context>>()
  return {
    register: (step) => void steps.set(step.name, step),
    list: () => [...steps.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)),
  }
}

export interface PassOutcome {
  /** Each step that ran, in order, with its result. */
  ran: { name: string; result: StepResult }[]
  /** The first red step, or undefined when every step was green. */
  red?: { name: string; failure: string; class: string; lines?: string[]; ids?: string[]; exhausted?: boolean; offline?: boolean }
}

/** Runs the steps in rank order and stops at the first red one. */
export async function runSteps<Context>(steps: Step<Context>[], context: Context): Promise<PassOutcome> {
  const ran: PassOutcome['ran'] = []
  for (const step of steps) {
    const result = await step.run(context)
    ran.push({ name: step.name, result })
    if (result.result === 'red')
      return {
        ran,
        red: {
          name: step.name,
          failure: result.failure,
          class: result.class,
          ...(result.lines === undefined ? {} : { lines: result.lines }),
          ...(result.ids === undefined ? {} : { ids: result.ids }),
          ...(result.exhausted ? { exhausted: true } : {}),
          ...(result.offline ? { offline: true } : {}),
        },
      }
  }
  return { ran }
}
