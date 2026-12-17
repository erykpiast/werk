/** The globals that Bun's runtime owns and a DOM registration would replace: the network, the streams, the timers, the encoders. */
export const RUNTIME_GLOBALS = [
  'fetch',
  'Request',
  'Response',
  'Headers',
  'FormData',
  'Blob',
  'File',
  'URL',
  'URLSearchParams',
  'AbortController',
  'AbortSignal',
  'ReadableStream',
  'WritableStream',
  'TransformStream',
  'TextEncoder',
  'TextDecoder',
  'WebSocket',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'queueMicrotask',
  'structuredClone',
] as const

type Holder = Record<string, unknown>

/** Copies the runtime's own value of each global, before a DOM is registered. */
export function snapshotGlobals(source: Holder = globalThis as unknown as Holder): Map<string, unknown> {
  return new Map(RUNTIME_GLOBALS.map((name) => [name, source[name]]))
}

/** Puts every saved global back, so server tests that share the process still see the runtime's own network and timers. */
export function restoreGlobals(saved: Map<string, unknown>, target: Holder = globalThis as unknown as Holder): void {
  for (const [name, value] of saved) Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false })
}
