/** One event as the store keeps it: a JSON object that names its type. */
export interface StoredEvent {
  type: string
  [field: string]: unknown
}

/**
 * What a read gives for a line that is not an event: a line of the log that is not JSON, or has no event type.
 * The position of the line is kept, so a reader can name it. The `error` field says what is wrong.
 */
export const UNREADABLE_EVENT = 'store:unreadable'

export interface ReadResult {
  events: StoredEvent[]
  /** The position after the last event read. Pass it to the next read to resume. */
  next: number
}

/**
 * The log store port: ordered events, appended all or none, read in order from a position.
 * A position is the number of events before it, so position 0 is the start of the log.
 */
export interface LogStore {
  /** Appends every event or none. Returns the position after the last appended event. */
  append(events: StoredEvent[]): Promise<number>
  read(from?: number): Promise<ReadResult>
}
