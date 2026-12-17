export interface SseFrame {
  /** The position after the event, which a client passes back to resume. */
  id: number
  data: string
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
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith('id:')) id = Number(line.slice(3).trim())
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    }
    if (id !== undefined && Number.isFinite(id) && data.length > 0) frames.push({ id, data: data.join('\n') })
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
