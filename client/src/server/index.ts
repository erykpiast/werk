import { parseAddress, type Route } from '@werk/headless'
import { builtViews } from '../views/index.ts'

export { NOT_FOUND, type Page, renderPage } from './page.tsx'
export { bootScript, fillShell, type ShellFill } from './shell.ts'
export { builtViews }

/** The route that an address names among the views that are built. */
export const routeOf = (path: string): Route => parseAddress(path, builtViews.views())
