import { addressOf, DEFAULT_CHAT_WIDTH, parseAddress, type ViewDef } from '@werk/headless'
import type { BoardView, BuildOffer, TicketDetail } from '@werk/wire'
import { type CardView, type IndexNode, type MissingCard, nearestCards, ROOT_IDS } from '@werk/map'
import type { ReactNode } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { BoardIsland, type BoardIslandProps } from '../islands/board.tsx'
import { ChatPane } from '../islands/chat-pane.tsx'
import { PaneHandle } from '../islands/pane-handle.tsx'
import { SearchBox } from '../islands/search-box.tsx'
import { ViewTabs } from '../islands/view-tabs.tsx'
import { CardMissing } from '../ui/card-missing.tsx'
import { CardPage } from '../ui/card-page.tsx'
import { HeaderCounts } from '../ui/counts.tsx'
import { Crumbs, type Crumb } from '../ui/crumbs.tsx'
import { Frame } from '../ui/frame.tsx'
import { Home } from '../ui/home.tsx'

export interface Page {
  status: 200 | 404
  title: string
  /** The HTML of the whole page body, the frame included. */
  app: string
  /** The HTML of the crumbs and of the view alone: what a page redraws when it moves to this address without a load. */
  crumbs: string
  /** The HTML of the counts strip in header row 2. */
  counts: string
  body: string
}

/** The search opens a node in the map (#ui-search). */
const SEARCH_VIEW = 'map'

const notFoundPage = (message: string): Page => {
  const html = `<main style="padding:1rem"><h1>Not found</h1><p>${message}</p></main>`
  return { status: 404, title: 'Not found · werk', app: html, crumbs: '', counts: '', body: html }
}

export const NOT_FOUND: Page = notFoundPage('This address is not a page of werk.')

/** The crumbs from Home to a card: each ancestor links, and the card itself is the last one. */
function trailTo(card: CardView, view: string): Crumb[] {
  return [
    { label: 'Home', href: addressOf(view) },
    ...card.trail.map((step, index) => ({ label: step.title, href: index === card.trail.length - 1 ? undefined : addressOf(view, step.id) })),
  ]
}

/**
 * The page that an address answers, drawn from the header index and, for a card, the card read. An address that no built view owns is not found.
 * A card the map does not hold gets a page of its own inside the frame: `missing` says whether it was removed, and without it the id is unknown (#ui-card-page-notfound).
 */
export function renderPage(
  path: string,
  nodes: IndexNode[],
  views: ViewDef[],
  card?: CardView,
  missing?: MissingCard,
  boardData?: { board: BoardView; ticket?: TicketDetail },
  build?: BuildOffer,
): Page {
  const route = parseAddress(path, views)
  // An address under a built view that names no page keeps the header and its search box, as a missing card does.
  const owner = route.kind === 'not-found' ? views.find((view) => path.startsWith(`/${view.id}/`)) : undefined
  if (route.kind === 'not-found' && !owner) return NOT_FOUND
  if (route.kind === 'bare') {
    const app = '<p style="padding:1rem"><a href="/map">Open the map</a></p>'
    return { status: 200, title: 'werk', app, crumbs: '', counts: '', body: app }
  }

  const byId = new Map(nodes.map((node) => [node.id, node]))
  const ids = new Set(byId.keys())
  let crumbs: Crumb[]
  let body: ReactNode
  let title: string
  let rollup: IndexNode['rollup'] = null
  let notThere = false
  if (route.kind === 'not-found' && owner) {
    crumbs = [{ label: 'Home', href: addressOf(owner.id) }]
    body = (
      <main style={{ padding: '1rem' }}>
        <h1>Not found</h1>
        <p>This address is not a page of werk.</p>
      </main>
    )
    title = 'Not found · werk'
  } else if ((route.kind === 'home' || route.kind === 'ticket') && boardData) {
    const label = views.find((candidate) => candidate.id === route.view)?.label ?? route.view
    const props: BoardIslandProps = {
      board: boardData.board,
      ...(route.kind === 'ticket' ? { openId: route.id, detail: boardData.ticket ?? null } : {}),
    }
    crumbs = route.kind === 'ticket' ? [{ label, href: addressOf(route.view) }, { label: route.id }] : [{ label }]
    body = (
      <div data-island="board" data-props={JSON.stringify(props)} style={{ display: 'contents' }}>
        <BoardIsland {...props} />
      </div>
    )
    title = `${route.kind === 'ticket' ? `${route.id} · ` : ''}${label} · werk`
    notThere = route.kind === 'ticket' && boardData.ticket === undefined
  } else if (route.kind === 'home') {
    crumbs = [{ label: 'Home' }]
    body = <Home what={byId.get(ROOT_IDS[0])} how={byId.get(ROOT_IDS[1])} ids={ids} view={route.view} />
    title = 'Map · werk'
  } else if (route.kind === 'card') {
    if (card) {
      crumbs = trailTo(card, route.view)
      body = <CardPage card={card} view={route.view} build={build} />
      rollup = byId.get(card.hero.id)?.rollup ?? null
      title = `${card.hero.title} · werk`
    } else {
      const gone = missing ?? { kind: 'unknown' as const, id: route.id, nearest: nearestCards(nodes, route.id) }
      crumbs = [{ label: 'Home', href: addressOf(route.view) }, { label: gone.kind === 'removed' ? gone.title : route.id }]
      body = <CardMissing missing={gone} view={route.view} />
      title = `${gone.kind === 'removed' ? gone.title : `No card #${route.id}`} · werk`
    }
  } else {
    return NOT_FOUND
  }

  const view = route.kind === 'not-found' ? (owner?.id ?? '') : route.view
  const tabs = { views, active: view }
  const chat = route.kind === 'card' ? { card: route.id } : {}
  const search = { view: SEARCH_VIEW }
  const app = renderToString(
    <Frame
      crumbs={
        <div data-live="crumbs" style={{ display: 'contents' }}>
          <Crumbs trail={crumbs} />
        </div>
      }
      counts={
        <div data-live="counts" style={{ display: 'contents' }}>
          <HeaderCounts rollup={rollup} />
        </div>
      }
      tabs={
        <div data-island="view-tabs" data-props={JSON.stringify(tabs)} style={{ display: 'contents' }}>
          <ViewTabs {...tabs} />
        </div>
      }
      chat={
        <div data-island="chat-pane" data-props={JSON.stringify(chat)} style={{ display: 'contents' }}>
          <ChatPane {...chat} />
        </div>
      }
      search={
        <div data-island="search-box" data-props={JSON.stringify(search)} style={{ display: 'contents' }}>
          <SearchBox {...search} />
        </div>
      }
      handle={
        <div data-island="pane-handle" data-props={JSON.stringify({ initialWidth: DEFAULT_CHAT_WIDTH })} style={{ display: 'contents' }}>
          <PaneHandle initialWidth={DEFAULT_CHAT_WIDTH} />
        </div>
      }
    >
      <div
        data-live="body"
        data-open-view={view}
        data-open-card={route.kind === 'card' && card ? route.id : undefined}
        style={{ display: 'contents' }}
      >
        {body}
      </div>
    </Frame>,
  )
  return {
    status: route.kind === 'not-found' || (route.kind === 'card' && !card) || notThere ? 404 : 200,
    title,
    app,
    crumbs: renderToStaticMarkup(<Crumbs trail={crumbs} />),
    counts: renderToStaticMarkup(<HeaderCounts rollup={rollup} />),
    body: renderToStaticMarkup(body),
  }
}
