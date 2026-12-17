import { Refusal } from '../refusal.ts'

/** An id is taken with or without one leading hash sign. Text arguments never pass through here. */
export const normalizeId = (id: unknown): string => (typeof id === 'string' && id.startsWith('#') ? id.slice(1) : String(id ?? ''))

/** An id that the call must carry. */
export function requireId(id: unknown, what: string): string {
  const normal = normalizeId(id)
  if (normal === '') throw new Refusal(`${what} needs an id`)
  return normal
}

/** A text field of a request: the text, or an empty string when the call gave none. */
export const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** A text field that may be left out: the text, or undefined. */
export const maybeText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
