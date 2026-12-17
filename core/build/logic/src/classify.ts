/** The class of a red pass. The first fact that fits decides it, in the order of this list (#build-failure-record). */
export const FAILURE_CLASSES = [
  'offline',
  'infra',
  'env',
  'inherited',
  'conflict',
  'judge-defect',
  'person-gap',
  'silent',
  'looping',
  'judge',
  'code',
] as const
export type FailureClass = (typeof FAILURE_CLASSES)[number]

/** What the program measured about a red pass. Each fact is true or absent; the classifier reads them in the order of the failure record. */
export interface FailureFacts {
  /** A model session that ended on a connection error, or went silent, while the connection status said down (#build-offline-class). */
  offline?: boolean
  /** A check that could not run: it crashed, timed out or lacked its tool before the code ran. */
  infra?: boolean
  /** An error text of an exhausted machine: no processes, memory, disk or ports. */
  exhausted?: boolean
  /** Every red test is also red on the base commit. */
  inherited?: boolean
  /** The same red tests were red in another ticket's build within the hour. */
  elsewhere?: boolean
  /** A clash with the main line. */
  conflict?: boolean
  /** A judge answer that cannot be read. */
  judgeDefect?: boolean
  /** A gap that the grader says needs a decision. */
  personGap?: boolean
  /** A session that went silent or froze; a fresh pass is free (#build-overseer-silence). */
  silent?: boolean
  /** A looping session. */
  looping?: boolean
  /** A grader or review finding. */
  judge?: boolean
}

/** The one class of a red pass: the first fact that fits, and code when none does (#build-failure-record). */
export function classifyFailure(facts: FailureFacts): FailureClass {
  if (facts.offline) return 'offline'
  if (facts.infra) return 'infra'
  if (facts.exhausted) return 'env'
  if (facts.inherited) return 'inherited'
  if (facts.elsewhere) return 'env'
  if (facts.conflict) return 'conflict'
  if (facts.judgeDefect) return 'judge-defect'
  if (facts.personGap) return 'person-gap'
  if (facts.silent) return 'silent'
  if (facts.looping) return 'looping'
  if (facts.judge) return 'judge'
  return 'code'
}

/** What a machine without processes, memory, disk or ports says in an error text. */
const EXHAUSTED = [
  /\bEMFILE\b/,
  /\bENFILE\b/,
  /\bENOMEM\b/,
  /\bENOSPC\b/,
  /\bEAGAIN\b/,
  /\bEADDRINUSE\b/,
  /too many open files/i,
  /out of memory/i,
  /cannot allocate memory/i,
  /no space left on device/i,
  /resource temporarily unavailable/i,
  /fork: retry/i,
  /address already in use/i,
  /no more processes/i,
  /port \d+ is (?:already )?in use/i,
]

/** Whether an output holds the error text of an exhausted machine. */
export const showsExhaustion = (output: string): boolean => EXHAUSTED.some((pattern) => pattern.test(output))

/** The class a step names for its failure, as the fact it sets. A class that is not a fact (such as `code`) sets none. */
export function factsOfStep(stepClass: string): FailureFacts {
  switch (stepClass) {
    case 'offline':
      return { offline: true }
    case 'infra':
      return { infra: true }
    case 'conflict':
      return { conflict: true }
    case 'judge-defect':
      return { judgeDefect: true }
    case 'person-gap':
      return { personGap: true }
    case 'silent':
      return { silent: true }
    case 'looping':
      return { looping: true }
    case 'judge':
      return { judge: true }
    default:
      return {}
  }
}
