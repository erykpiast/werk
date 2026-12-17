import {
  cardLinkTarget,
  composeInChat,
  createNewestOnly,
  isPlainClick,
  parseAddress,
  type PlaceStore,
  readHeaderIndex,
  rememberPlace,
  type ViewDef,
} from '@werk/headless'
import type { IndexNode } from '@werk/map'
import { EVENTS_PATH } from '@werk/wire'
import { loadingHtml } from './loading.tsx'
import { applyReadings, onMapClick } from './map-clicks.ts'

/** How often a page with a planning marker reads itself again. */
const PLANNING_POLL_MS = 5000

/** What the server answers for an address: the title, and the crumbs and the view as HTML. */
interface ViewRead {
  status: number
  title: string
  crumbs: string
  counts: string
  body: string
}

/**
 * Keeps the open page current without a load (#how-stack-in-page-nav, #map-views-read).
 * A plain click on a card link moves inside the page, Back and Forward do the same, and the page reads its address again
 * on every change signal and on every connect of the event stream. Only the newest read may land.
 * A move to a card draws the card's title from the header index at once, with shimmering blocks until the read answers (#ui-card-page-loading).
 */
export function startLive(options: { store: PlaceStore; views: ViewDef[]; onReload?: () => void }): void {
  const { store, views } = options
  const newest = createNewestOnly()
  const slot = (name: string) => document.querySelector<HTMLElement>(`[data-live="${name}"]`)

  // The header index, read again with each read of the open card. Its titles draw a card page that waits for its card.
  let index: IndexNode[] = []
  const readIndex = () =>
    readHeaderIndex().then(
      (nodes) => (index = nodes),
      () => index,
    )

  /** Replaces the page with the title row and blocks of the card at `id`, unless the read answered first or a newer read began. */
  async function showLoading(id: string, view: string, current: () => boolean, answered: () => boolean): Promise<void> {
    const nodes = index.some((node) => node.id === id) ? index : await readIndex()
    const body = slot('body')
    const crumbs = slot('crumbs')
    if (!current() || answered() || !body || !crumbs) return
    const html = loadingHtml(nodes, id, view)
    body.innerHTML = html.body
    crumbs.innerHTML = html.crumbs
    delete body.dataset.openCard
  }

  async function refresh(options: { loading?: boolean } = {}): Promise<void> {
    const path = location.pathname
    const route = parseAddress(path, views)
    // An address that is not the home or a card of a built view has nothing to redraw.
    if (route.kind === 'bare' || route.kind === 'not-found') return
    // The page holds one view. A move to an address of another view loads that view's page, so Back and Forward cross views with the right markup.
    const loaded = document.querySelector<HTMLElement>('[data-open-view]')?.dataset.openView
    if (loaded !== undefined && loaded !== route.view) return void location.reload()
    // A view that draws itself in the browser redraws on its own signals (#ui-board).
    if (views.find((view) => view.id === route.view)?.island) return
    if (route.kind === 'ticket') return
    const current = newest.begin()
    let answered = false
    if (options.loading && route.kind === 'card') void showLoading(route.id, route.view, current, () => answered)
    void readIndex()
    let read: ViewRead
    try {
      read = (await (await fetch(`/api/view?path=${encodeURIComponent(path)}`)).json()) as ViewRead
    } catch {
      // The server is away. The stream reconnects, and the connect reads again.
      return
    }
    answered = true
    if (!current()) return
    const body = slot('body')
    const crumbs = slot('crumbs')
    if (!body || !crumbs) return
    body.innerHTML = read.body
    crumbs.innerHTML = read.crumbs
    const counts = slot('counts')
    if (counts) counts.innerHTML = read.counts
    applyReadings(body)
    document.title = read.title
    if (read.status === 200 && route.kind === 'card') {
      body.dataset.openCard = route.id
      rememberPlace(store, route.view, route.id, new Set([route.id]))
    } else {
      delete body.dataset.openCard
    }
  }

  document.addEventListener('click', (click) => {
    const target = click.target instanceof Element ? click.target : null
    const copy = target?.closest<HTMLElement>('[data-copy-id]')
    if (copy) {
      void navigator.clipboard?.writeText(copy.dataset.copyId ?? '').catch(() => {})
      copy.dataset.copied = ''
      copy.title = 'Copied'
      return
    }
    const compose = target?.closest<HTMLElement>('[data-compose]')
    if (compose) {
      // The message goes to the composer and nothing is sent (#ui-card-page-empty).
      composeInChat(document, compose.dataset.compose ?? '')
      return
    }
    // The two writes of the page, and the parts that change only what it shows (#ui-page-writes).
    if (target?.closest('[data-accept], [data-build], [data-remove-open], [data-remove-cancel], [data-remove-do], [data-reading-pick]')) {
      void onMapClick(target, () => refresh())
      return
    }
    const link = target?.closest('a')
    if (!link || !isPlainClick(click)) return
    const card = cardLinkTarget(link, location.origin, views)
    if (!card) return
    click.preventDefault()
    history.pushState(null, '', link.getAttribute('href') ?? '')
    void refresh({ loading: true })
  })
  addEventListener('popstate', () => void refresh({ loading: true }))

  const events = new EventSource(`${EVENTS_PATH}?from=${Number.MAX_SAFE_INTEGER}`)
  // The first connect and every reconnect after a restart read the page again, so a write made while the server was down shows.
  events.addEventListener('open', () => void refresh())
  events.addEventListener('change', () => void refresh())
  // A change of the board moves the Build control and the planning marker of a card (#ui-build-resume).
  events.addEventListener('board', () => void refresh())
  if (options.onReload) events.addEventListener('reload', options.onReload)
  // A plan's process can end with no event, as a kill does, so a page that shows a planning marker reads itself again now and then (#ui-board-plan).
  setInterval(() => {
    if (document.querySelector('[data-marker="planning"]')) void refresh()
  }, PLANNING_POLL_MS)
}
