export interface SseFrame {
  /** The position after the event, which a client passes back to resume. A live frame has no position. */
  id: number | null
  /** The kind of a live frame, such as chat. A log frame has none. */
  event?: string
  data: string
}

/** One live update of the chat. It has no position: it is sent to the streams open now and never replayed. */
export function encodeChatFrame(update: unknown): string {
  return `event: chat\ndata: ${JSON.stringify(update)}\n\n`
}

/** The bare signal that the pipeline log grew. It carries no event: a client reads the log again. */
export function encodePipelineFrame(): string {
  return 'event: pipeline\ndata: {}\n\n'
}

/** The bare signal that the board log grew. It carries no event: a board view reads the board again. */
export function encodeBoardFrame(): string {
  return 'event: board\ndata: {}\n\n'
}

/** The bare signal that the map's log grew. It carries no event: a page reads the open card again. */
export function encodeChangeFrame(): string {
  return 'event: change\ndata: {}\n\n'
}

/** One server-sent event: its id is the position after the event in the log. */
export function encodeFrame(position: number, event: unknown): string {
  return `id: ${position}\ndata: ${JSON.stringify(event)}\n\n`
}

/** Splits received text into whole frames and the unfinished rest. Comment lines and frames with no data are dropped. */
export function parseFrames(pending: string, chunk: string): { frames: SseFrame[]; rest: string } {
  const blocks = (pending + chunk).split('\n\n')
  const rest = blocks.pop() ?? ''
  const frames: SseFrame[] = []
  for (const block of blocks) {
    let id: number | undefined
    let event: string | undefined
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith('id:')) id = Number(line.slice(3).trim())
      else if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    }
    if (data.length === 0) continue
    if (id !== undefined && Number.isFinite(id)) frames.push({ id, data: data.join('\n') })
    else if (id === undefined && event !== undefined) frames.push({ id: null, event, data: data.join('\n') })
  }
  return { frames, rest }
}

/** The position a stream request resumes from: the query, then the standard resume header, then the start. */
export function resumePosition(query: string | null, header: string | null): number {
  for (const value of [query, header]) {
    const n = Number(value)
    if (value !== null && value !== '' && Number.isInteger(n) && n >= 0) return n
  }
  return 0
}
