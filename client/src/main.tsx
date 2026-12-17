/// <reference types="vite/client" />
import { type PlaceStore, readHeaderIndex, rememberPlace, tabTarget, viewPath } from '@werk/headless'
import { hydrateRoot } from 'react-dom/client'
import { BoardIsland, type BoardIslandProps } from './islands/board.tsx'
import { ChatPane, type ChatPaneProps } from './islands/chat-pane.tsx'
import { PaneHandle } from './islands/pane-handle.tsx'
import { SearchBox, type SearchBoxProps } from './islands/search-box.tsx'
import { ViewTabs, type ViewTabsProps } from './islands/view-tabs.tsx'
import { startLive } from './live.ts'
import './styles.css'

const store: PlaceStore = {
  get: (key) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value)
    } catch {
      // A browser that refuses storage keeps no place.
    }
  },
}

const propsOf = <T,>(element: HTMLElement): T => JSON.parse(element.dataset.props ?? '{}') as T

/** The server drew each island; each one gets its own React root over its markup. */
function mountIslands(): ViewTabsProps['views'] {
  let views: ViewTabsProps['views'] = []
  for (const element of document.querySelectorAll<HTMLElement>('[data-island]')) {
    if (element.dataset.island === 'view-tabs') {
      const props = propsOf<ViewTabsProps>(element)
      views = props.views
      hydrateRoot(
        element,
        <ViewTabs
          {...props}
          onOpen={(view) => {
            // The tab opens the card last open in the view, when the map still holds it.
            void readHeaderIndex()
              .then((nodes) => tabTarget(store, view, props.views, new Set(nodes.map((node) => node.id))))
              .catch(() => viewPath(view))
              .then((target) => location.assign(target))
          }}
        />,
      )
    } else if (element.dataset.island === 'board') {
      hydrateRoot(element, <BoardIsland {...propsOf<BoardIslandProps>(element)} />)
    } else if (element.dataset.island === 'chat-pane') {
      hydrateRoot(element, <ChatPane {...propsOf<ChatPaneProps>(element)} />)
    } else if (element.dataset.island === 'search-box') {
      hydrateRoot(element, <SearchBox {...propsOf<SearchBoxProps>(element)} />)
    } else if (element.dataset.island === 'pane-handle') {
      hydrateRoot(element, <PaneHandle {...propsOf<{ initialWidth: number }>(element)} />)
    }
  }
  return views
}

/** A card that opened is the last place of its view. The server answered the address, so the map holds the card. */
function rememberOpenCard() {
  const open = document.querySelector<HTMLElement>('[data-open-card]')
  const view = open?.dataset.openView
  const id = open?.dataset.openCard
  if (view && id) rememberPlace(store, view, id, new Set([id]))
}

const views = mountIslands()
rememberOpenCard()

// In development the server tells the page on the live channel that a client file changed, and the page reloads.
startLive({ store, views, onReload: import.meta.env.DEV ? () => location.reload() : undefined })
