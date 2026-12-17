/** Whether a Host header names this machine. A read through a rebound name must not reach the core. */
export function isLoopbackHost(host: string | null): boolean {
  if (!host) return false
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : (host.split(':')[0] ?? '')
  return name === 'localhost' || name === '127.0.0.1' || name === '[::1]'
}

export interface PortSettings {
  /** A port the person asked for. */
  port?: number
  /** The range that servers take their ports from. */
  first?: number
  last?: number
  /** Where in the range to start, so servers that start at once do not all try the same port first. */
  start?: number
}

/** The ports to try, in order. Port 0 asks the system for any free port. */
export function portCandidates({ port, first, last, start = 0 }: PortSettings): number[] {
  if (port !== undefined) return [port]
  if (first === undefined || last === undefined || !Number.isInteger(first) || !Number.isInteger(last) || last < first) return [0]
  const size = last - first + 1
  const offset = ((Math.trunc(start) % size) + size) % size
  return Array.from({ length: size }, (_, i) => first + ((offset + i) % size))
}

/** A whole number from a setting, or undefined when it is not one. */
export function wholeNumber(value: string | boolean | string[] | undefined): number | undefined {
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return undefined
  return Number(value)
}
