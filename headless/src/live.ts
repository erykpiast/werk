import { EVENTS_PATH } from '@werk/wire'

/** The kinds of frame that the page listens for: the chat updates, the dev reload signal, a grown map log, a grown board log, and the channel opening or breaking. */
export type LiveKind = 'chat' | 'reload' | 'log' | 'board' | 'open' | 'error'

type Listener = (data: string) => void

const listeners = new Map<LiveKind, Set<Listener>>()
let source: EventSource | undefined

function emit(kind: LiveKind, data: string) {
  for (const listener of listeners.get(kind) ?? []) listener(data)
}

/** The one live channel of the page. It opens with the first listener, and every part of the page shares it. */
function connect() {
  if (source) return
  source = new EventSource(EVENTS_PATH)
  source.addEventListener('open', () => emit('open', ''))
  source.addEventListener('error', () => emit('error', ''))
  source.addEventListener('chat', (event) => emit('chat', (event as MessageEvent<string>).data))
  source.addEventListener('reload', () => emit('reload', ''))
  source.addEventListener('board', () => emit('board', ''))
  // A frame with no name is the log of the map growing.
  source.addEventListener('message', () => emit('log', ''))
}

/** Listens to one kind of frame on the live channel. It answers the function that stops listening. */
export function subscribeLive(kind: LiveKind, listener: Listener): () => void {
  const set = listeners.get(kind) ?? new Set<Listener>()
  listeners.set(kind, set)
  set.add(listener)
  connect()
  return () => void set.delete(listener)
}
