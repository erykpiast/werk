import { type ViewDef, viewPath } from './views.ts'

/** What an address names. Only the addresses of built views answer; every other address is not found. */
export type Route = { kind: 'bare' } | { kind: 'home'; view: string } | { kind: 'card'; view: string; id: string } | { kind: 'not-found' }

const CARD_ID = /^[A-Za-z0-9][A-Za-z0-9:_-]*$/

/** The route of a path. A card id is one URL-encoded segment after the view prefix. */
export function parseAddress(path: string, views: readonly ViewDef[]): Route {
  if (path === '/') return { kind: 'bare' }
  const [, prefix, ...rest] = path.split('/')
  const view = views.find((candidate) => viewPath(candidate) === `/${prefix}`)
  if (!view) return { kind: 'not-found' }
  if (rest.length === 0) return { kind: 'home', view: view.id }
  if (rest.length > 1) return { kind: 'not-found' }
  let id: string
  try {
    id = decodeURIComponent(rest[0] as string)
  } catch {
    return { kind: 'not-found' }
  }
  return CARD_ID.test(id) ? { kind: 'card', view: view.id, id } : { kind: 'not-found' }
}

/** The address of a view's home, or of a card in it. */
export const addressOf = (view: string, id?: string): string => (id === undefined ? viewPath(view) : `${viewPath(view)}/${encodeURIComponent(id)}`)
