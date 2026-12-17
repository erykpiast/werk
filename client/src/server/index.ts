import { parseAddress, type Route, underView, type ViewDef } from '@werk/headless'
import { builtViews } from '../views/index.ts'

export { NOT_FOUND, type Page, renderPage } from './page.tsx'
export { bootScript, fillShell, type ShellFill } from './shell.ts'
export { builtViews }

/** The route that an address names among the views that are built. */
export const routeOf = (path: string): Route => parseAddress(path, builtViews.views())

/** The built view that an address sits under, even when the address names no page of it. */
export const ownerOf = (path: string): ViewDef | undefined => underView(path, builtViews.views())
