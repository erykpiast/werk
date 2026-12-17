import type { IndexNode } from '@werk/map'
import { renderToStaticMarkup } from 'react-dom/server'
import { CardLoading, loadingTrail } from './ui/card-loading.tsx'
import { Crumbs } from './ui/crumbs.tsx'

/** The crumbs and the view of a card whose read has not answered, as HTML for the two slots that a page redraws (#ui-card-page-loading). */
export function loadingHtml(nodes: readonly IndexNode[], id: string, view: string): { crumbs: string; body: string } {
  return {
    crumbs: renderToStaticMarkup(<Crumbs trail={loadingTrail(nodes, id, view)} />),
    body: renderToStaticMarkup(<CardLoading id={id} nodes={nodes} />),
  }
}
