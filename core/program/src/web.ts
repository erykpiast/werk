import { existsSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { BoardView } from '@werk/board'
import type { CardView, IndexNode, MissingCard } from '@werk/map'
import type { BuildOffer, TicketDetail } from '@werk/wire'
import { bootScript, builtViews, fillShell, NOT_FOUND, type Page, ownerOf, renderPage, routeOf } from '@werk/web/server'

const REPO = resolve(import.meta.dir, '..', '..', '..')
/** The installed packages, by their real folder: a checkout may link its node_modules to a folder elsewhere. */
const PACKAGES = existsSync(join(REPO, 'node_modules')) ? realpathSync(join(REPO, 'node_modules')) : join(REPO, 'node_modules')

/** A running Vite in middleware mode: it transforms the client's files on request, and writes nothing to disk. */
interface Dev {
  template(url: string, html: string): Promise<string>
  file(url: string): Promise<Response | undefined>
  close(): Promise<void>
}

export interface WebOptions {
  /** Dev mode: Vite transforms the client. A built werk never starts it (#how-dev-loop). */
  dev: boolean
  /** The folder that the build wrote the client to. */
  dist?: string
  /** Called when a client file changed, so the page can reload. */
  onClientChange?: () => void
}

/** The reads of the map that a page is drawn from. */
export interface WebReads {
  index(): Promise<IndexNode[]>
  /** The page of one card, or undefined when the map holds no real node with that id. */
  card(id: string): Promise<CardView | undefined>
  /** What the map knows of an id that has no page: a removed card with its last title and date, or an unknown id with the nearest cards. */
  missing(id: string): Promise<MissingCard>
  /** The board as it is now, for a page of the board view. */
  board(): Promise<BoardView>
  /** What the Build control of a decided card offers, or undefined for a card that is not a decided card (#ui-build-button). */
  build(id: string): Promise<BuildOffer | undefined>
  /** The drawer of one ticket, or undefined when the board holds no such ticket. */
  ticket(id: string): Promise<TicketDetail | undefined>
}

/** The address of the read of a view: the page of an address as JSON, drawn on the server. The query names the address. */
export const VIEW_READ_PATH = '/api/view'

export interface Web {
  /** Answers a GET for a page, a view read or a file of the client, or returns undefined when the path belongs to none of them. */
  handle(req: Request, token: string, reads: WebReads): Promise<Response | undefined>
  close(): Promise<void>
}

/** The shell of a werk whose client is not built. It still holds the token, which every write needs, and says what to run. */
const UNBUILT_SHELL =
  '<!doctype html>\n<meta name="werk-token" content="__WERK_TOKEN__">\n<title>__WERK_TITLE__</title>\n<p>the client is not built: run make build-client</p>\n'

const html = (body: string, status: number) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })

/** The URLs that Vite serves: its own, the client's source, and the packages that the client imports. Nothing else is read from the disk. */
function isClientUrl(path: string): boolean {
  if (path.startsWith('/@vite/') || path.startsWith('/@id/') || path.startsWith('/node_modules/') || path.startsWith('/src/')) return true
  return (path.startsWith(`/@fs${REPO}/`) || path.startsWith(`/@fs${PACKAGES}/`)) && !path.includes('/../')
}

async function startVite(onChange: () => void): Promise<Dev> {
  const { createServer } = await import('vite')
  const vite = await createServer({
    configFile: join(REPO, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: false, ws: false },
    logLevel: 'warn',
  })
  // A change in a file that the client imports is told to the open pages, which reload.
  vite.watcher.on('change', (file) => {
    if (!file.includes(`${sep}node_modules${sep}`) && /\.(?:tsx?|css|html)$/.test(file)) onChange()
  })
  return {
    template: (url, text) => vite.transformIndexHtml(url, text),
    async file(url) {
      const result = await vite.transformRequest(url).catch(() => null)
      if (!result) return undefined
      return new Response(result.code, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } })
    },
    close: () => vite.close(),
  }
}

/** The web renderer on the core's port: pages drawn on the server from the header index, and the files of the client (#how-arch-web-ssr). */
export async function createWeb(options: WebOptions): Promise<Web> {
  const dist = options.dist ?? join(REPO, 'dist', 'client')
  const dev = options.dev ? await startVite(options.onClientChange ?? (() => {})) : undefined
  const views = builtViews.views()

  async function shell(): Promise<string | undefined> {
    if (dev) return dev.template('/', await Bun.file(join(REPO, 'client', 'index.html')).text())
    const built = Bun.file(join(dist, 'index.html'))
    return (await built.exists()) ? built.text() : undefined
  }

  /** The page of an address, drawn from the reads: the home from the header index, a card from the card read. */
  async function draw(path: string, reads: WebReads): Promise<Page> {
    const route = routeOf(path)
    if (route.kind === 'bare') return renderPage(path, [], views)
    if (route.kind === 'home' || route.kind === 'ticket') {
      if (views.find((view) => view.id === route.view)?.island) {
        const board = await reads.board()
        return renderPage(path, await reads.index(), views, undefined, undefined, {
          board,
          ...(route.kind === 'ticket' ? { ticket: await reads.ticket(route.id) } : {}),
        })
      }
    }
    if (route.kind !== 'card') return renderPage(path, await reads.index(), views)
    const nodes = await reads.index()
    const card = await reads.card(route.id)
    return renderPage(
      path,
      nodes,
      views,
      card,
      card ? undefined : await reads.missing(route.id),
      undefined,
      card ? await reads.build(route.id) : undefined,
    )
  }

  async function page(path: string, token: string, reads: WebReads): Promise<Response> {
    const template = await shell()
    const content = await draw(path, reads)
    const fill = { token, title: content.title, app: content.app, boot: bootScript(views[0]?.id ?? 'map') }
    if (template === undefined) return html(fillShell(UNBUILT_SHELL, fill), 503)
    return html(fillShell(template, fill), content.status)
  }

  /** What a page redraws when it moves to an address inside the page: the title, the crumbs and the view. A read changes nothing, so it carries no token. */
  async function viewRead(url: URL, reads: WebReads): Promise<Response> {
    const { status, title, crumbs, counts, body } = await draw(url.searchParams.get('path') ?? '', reads)
    return Response.json({ status, title, crumbs, counts, body }, { status, headers: { 'cache-control': 'no-store' } })
  }

  /** A built file of the client, by its path under the output folder. A path that leaves the folder is not served. */
  async function builtFile(path: string): Promise<Response | undefined> {
    const file = resolve(dist, `.${path}`)
    if (!file.startsWith(`${dist}${sep}`) || file === join(dist, 'index.html') || !existsSync(file)) return undefined
    return new Response(Bun.file(file), { headers: { 'cache-control': 'public, max-age=31536000, immutable' } })
  }

  return {
    async handle(req, token, reads) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return undefined
      const url = new URL(req.url)
      if (url.pathname === VIEW_READ_PATH) return viewRead(url, reads)
      if (url.pathname.startsWith('/api/')) return undefined
      if (routeOf(url.pathname).kind !== 'not-found' || ownerOf(url.pathname)) return page(url.pathname, token, reads)
      if (dev ? isClientUrl(url.pathname) : url.pathname.startsWith('/assets/')) {
        return (dev ? await dev.file(url.pathname + url.search) : await builtFile(url.pathname)) ?? html(NOT_FOUND.app, 404)
      }
      return undefined
    },
    close: async () => void (await dev?.close()),
  }
}
