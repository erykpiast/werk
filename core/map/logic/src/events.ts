/** One line of the log. Every event type starts with its feature's name, as in `map:root-added`. */
export interface LogEvent {
  type: string
  at: string
  actor: string
  [field: string]: unknown
}

export interface RootAdded extends LogEvent {
  type: 'map:root-added'
  id: string
  title: string
}
