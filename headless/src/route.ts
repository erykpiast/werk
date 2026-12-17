import { type ViewDef, viewPath } from './views.ts'

/** What an address names. Only the addresses of built views answer; every other address is not found. */
export type Route =
  | { kind: 'bare' }
  | { kind: 'home'; view: string }
  | { kind: 'card'; view: string; id: string }
  /** A ticket of the board: its full id is `<subtree>/<NN>`. */
  | { kind: 'ticket'; view: string; subtree: string; id: string }
  | { kind: 'not-found' }

const CARD_ID = /^[A-Za-z0-9][A-Za-z0-9:_-]*$/

/** The route of a path. A card id is one URL-encoded segment after the view prefix. */
export function parseAddress(path: string, views: readonly ViewDef[]): Route {
  if (path === '/') return { kind: 'bare' }
  const [, prefix, ...rest] = path.split('/')
  const view = views.find((candidate) => viewPath(candidate) === `/${prefix}`)
  if (!view) return { kind: 'not-found' }
  if (rest.length === 0) return { kind: 'home', view: view.id }
  let parts: string[]
  try {
    parts = rest.map((part) => decodeURIComponent(part))
  } catch {
    return { kind: 'not-found' }
  }
  if (view.addresses === 'tickets') {
    const [subtree, number] = parts
    if (parts.length !== 2 || !CARD_ID.test(subtree as string) || !/^\d+$/.test(number as string)) return { kind: 'not-found' }
    return { kind: 'ticket', view: view.id, subtree: subtree as string, id: `${subtree}/${(number as string).padStart(2, '0')}` }
  }
  const [id] = parts
  if (parts.length > 1) return { kind: 'not-found' }
  return CARD_ID.test(id as string) ? { kind: 'card', view: view.id, id: id as string } : { kind: 'not-found' }
}

/** Whether a path sits under the address of a built view, so the server answers it with a page even when no page is named. */
export const underView = (path: string, views: readonly ViewDef[]): ViewDef | undefined => views.find((view) => path.startsWith(`${viewPath(view)}/`))

/** The address of a ticket of the board, from its full id `<subtree>/<NN>`. */
export function ticketAddress(view: string, ticketId: string): string {
  const slash = ticketId.lastIndexOf('/')
  return `${viewPath(view)}/${encodeURIComponent(ticketId.slice(0, slash))}/${ticketId.slice(slash + 1)}`
}

/** The address of a view's home, or of a card in it. */
export const addressOf = (view: string, id?: string): string => (id === undefined ? viewPath(view) : `${viewPath(view)}/${encodeURIComponent(id)}`)
