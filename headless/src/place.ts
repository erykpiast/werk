import { parseAddress } from './route.ts'
import { type ViewDef, viewPath } from './views.ts'

/** The storage of the browser, as far as the last place needs it. */
export interface PlaceStore {
  get(key: string): string | null
  set(key: string, value: string): void
}

export const CHAT_WIDTH_KEY = 'werk:chat-width'
export const placeKey = (view: string) => `werk:place:${view}`

/** The ids that the map can open: every real node of the header index. */
export type KnownIds = ReadonlySet<string>

/** Keeps the address of a card that opened. The home is never kept, and neither is a card the map does not hold (#ui-tabs). */
export function rememberPlace(store: PlaceStore, view: string, id: string, known: KnownIds): void {
  if (!known.has(id)) return
  store.set(placeKey(view), `${viewPath(view)}/${encodeURIComponent(id)}`)
}

/** Where a click on a view's tab goes: the card last open in it when the map still holds it, otherwise the view's home. */
export function tabTarget(store: PlaceStore, view: ViewDef, views: readonly ViewDef[], known: KnownIds): string {
  const stored = store.get(placeKey(view.id))
  if (stored !== null) {
    const route = parseAddress(stored, views)
    if (route.kind === 'card' && route.view === view.id && known.has(route.id)) return stored
  }
  return viewPath(view)
}
