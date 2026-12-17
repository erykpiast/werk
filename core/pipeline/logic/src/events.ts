/** One line of the pipeline log: the same shape as a line of the decision log. Every type starts with `pipeline:` (#ms-store). */
export interface PipelineEvent {
  type: string
  at: string
  actor: string
  [field: string]: unknown
}

export interface Tokens {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/** What a step cost: dollars and the token breakdown. */
export interface Cost {
  usd: number
  tokens: Tokens
}

/** The folders of the detail files, beside the log in the map folder. The ignore rules keep them out of version control (#ms-store-detail). */
export const TRANSCRIPT_FOLDER = 'transcripts'
export const CHECK_FOLDER = 'checks'
/** The patches of a stamp sit beside the board, under the hash of the changes they hold (#pipe-stamp). */
export const PATCH_FOLDER = 'patches'
