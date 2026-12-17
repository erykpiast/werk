import { parseAddress } from './route.ts'
import type { ViewDef } from './views.ts'

/** The parts of a click that decide whether the page or the browser acts on a link. */
export interface ClickFacts {
  button: number
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  defaultPrevented: boolean
}

/** A plain click: the main button with no modifier key. Any other click acts as the browser would (#ui-routes). */
export const isPlainClick = (click: ClickFacts): boolean =>
  click.button === 0 && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey && !click.defaultPrevented

/**
 * The card that a link opens inside the page, or undefined when the browser must follow the link itself:
 * another origin, a target of its own, a download, or an address that is not a card of a built view (#how-stack-in-page-nav).
 */
export function cardLinkTarget(
  link: { href: string; target?: string | null; download?: boolean | string },
  origin: string,
  views: readonly ViewDef[],
): { view: string; id: string } | undefined {
  if (link.download || (link.target && link.target !== '_self')) return undefined
  let url: URL
  try {
    url = new URL(link.href, origin)
  } catch {
    return undefined
  }
  if (url.origin !== origin) return undefined
  const route = parseAddress(url.pathname, views)
  return route.kind === 'card' ? { view: route.view, id: route.id } : undefined
}

/** Starts reads of which only the newest may land: a slow read of an earlier card never covers a later one (#how-stack-in-page-nav). */
export function createNewestOnly(): { begin(): () => boolean } {
  let newest = 0
  return {
    begin() {
      const mine = ++newest
      return () => mine === newest
    },
  }
}
