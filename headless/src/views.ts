/** A view of the app. Its address starts with its id: the map is /map (#v0-addresses). */
export interface ViewDef {
  id: string
  label: string
  /** The shape of the addresses under the view's own: a card id (the default), or a subtree id and a ticket number (#ui-routes). */
  addresses?: 'cards' | 'tickets'
  /** The view draws and redraws itself in the browser, so the page never swaps its markup for the server's drawing. */
  island?: boolean
}

/** The views that the app builds. A registry names no view: each view module adds itself (#v0-header). */
export interface ViewRegistry {
  register(view: ViewDef): void
  views(): ViewDef[]
}

export function createViewRegistry(): ViewRegistry {
  const built = new Map<string, ViewDef>()
  return {
    register(view) {
      if (built.has(view.id)) throw new Error(`the view ${view.id} is registered twice`)
      built.set(view.id, view)
    },
    views: () => [...built.values()],
  }
}

export const viewPath = (view: ViewDef | string) => `/${typeof view === 'string' ? view : view.id}`
