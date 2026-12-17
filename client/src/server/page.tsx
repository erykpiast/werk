import { addressOf, DEFAULT_CHAT_WIDTH, parseAddress, type ViewDef } from '@werk/headless'
import { type IndexNode, ROOT_IDS } from '@werk/map'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { ChatPane } from '../islands/chat-pane.tsx'
import { PaneHandle } from '../islands/pane-handle.tsx'
import { SearchBox } from '../islands/search-box.tsx'
import { ViewTabs } from '../islands/view-tabs.tsx'
import { CardPage } from '../ui/card-page.tsx'
import { Crumbs, type Crumb } from '../ui/crumbs.tsx'
import { Frame } from '../ui/frame.tsx'
import { Home } from '../ui/home.tsx'

export interface Page {
  status: 200 | 404
  title: string
  /** The HTML of the page body. */
  app: string
}

/** The search opens a node in the map (#ui-search). */
const SEARCH_VIEW = 'map'

export const NOT_FOUND: Page = {
  status: 404,
  title: 'Not found · werk',
  app: '<main style="padding:1rem"><h1>Not found</h1><p>This address is not a page of werk.</p></main>',
}

/** The crumbs from Home to a card: each ancestor links, and the card itself is the last one. */
function trailTo(node: IndexNode, byId: ReadonlyMap<string, IndexNode>, view: string): Crumb[] {
  const path: IndexNode[] = []
  const seen = new Set<string>()
  for (let at: IndexNode | undefined = node; at && !seen.has(at.id); at = at.parent === null ? undefined : byId.get(at.parent)) {
    seen.add(at.id)
    path.unshift(at)
  }
  return [
    { label: 'Home', href: addressOf(view) },
    ...path.map((step, index) => ({ label: step.title, href: index === path.length - 1 ? undefined : addressOf(view, step.id) })),
  ]
}

/** The page that an address answers, drawn from the header index. An address that no built view owns, and a card the map does not hold, are not found. */
export function renderPage(path: string, nodes: IndexNode[], views: ViewDef[]): Page {
  const route = parseAddress(path, views)
  if (route.kind === 'not-found') return NOT_FOUND
  if (route.kind === 'bare') return { status: 200, title: 'werk', app: '<p style="padding:1rem"><a href="/map">Open the map</a></p>' }

  const byId = new Map(nodes.map((node) => [node.id, node]))
  const ids = new Set(byId.keys())
  let crumbs: Crumb[]
  let body: ReactNode
  let title: string
  if (route.kind === 'home') {
    crumbs = [{ label: 'Home' }]
    body = <Home what={byId.get(ROOT_IDS[0])} how={byId.get(ROOT_IDS[1])} ids={ids} view={route.view} />
    title = 'Map · werk'
  } else {
    const node = byId.get(route.id)
    if (!node) return NOT_FOUND
    crumbs = trailTo(node, byId, route.view)
    body = <CardPage node={node} ids={ids} view={route.view} />
    title = `${node.title} · werk`
  }

  const tabs = { views, active: route.view }
  const chat = route.kind === 'card' ? { card: route.id } : {}
  const search = { view: SEARCH_VIEW }
  const app = renderToString(
    <Frame
      crumbs={<Crumbs trail={crumbs} />}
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
      <div data-open-view={route.view} data-open-card={route.kind === 'card' ? route.id : undefined} style={{ display: 'contents' }}>
        {body}
      </div>
    </Frame>,
  )
  return { status: 200, title, app }
}
