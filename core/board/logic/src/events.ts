/** One line of the board log: the same shape as a line of the decision log. Every type starts with `board:`. */
export interface BoardEvent {
  type: string
  at: string
  actor: string
  [field: string]: unknown
}
