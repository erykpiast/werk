import { existsSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { IndexNode } from '@werk/map'
import { bootScript, builtViews, fillShell, NOT_FOUND, type Page, renderPage, routeOf } from '@werk/web/server'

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

export interface Web {
  /** Answers a GET for a page or a file of the client, or returns undefined when the path belongs to neither. */
  handle(req: Request, token: string, readIndex: () => Promise<IndexNode[]>): Promise<Response | undefined>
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

  async function page(path: string, token: string, readIndex: () => Promise<IndexNode[]>): Promise<Response> {
    const template = await shell()
    const content: Page = routeOf(path).kind === 'bare' ? renderPage(path, [], views) : renderPage(path, await readIndex(), views)
    const fill = { token, title: content.title, app: content.app, boot: bootScript(views[0]?.id ?? 'map') }
    if (template === undefined) return html(fillShell(UNBUILT_SHELL, fill), 503)
    return html(fillShell(template, fill), content.status)
  }

  /** A built file of the client, by its path under the output folder. A path that leaves the folder is not served. */
  async function builtFile(path: string): Promise<Response | undefined> {
    const file = resolve(dist, `.${path}`)
    if (!file.startsWith(`${dist}${sep}`) || file === join(dist, 'index.html') || !existsSync(file)) return undefined
    return new Response(Bun.file(file), { headers: { 'cache-control': 'public, max-age=31536000, immutable' } })
  }

  return {
    async handle(req, token, readIndex) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return undefined
      const url = new URL(req.url)
      if (url.pathname.startsWith('/api/')) return undefined
      if (routeOf(url.pathname).kind !== 'not-found') return page(url.pathname, token, readIndex)
      if (dev ? isClientUrl(url.pathname) : url.pathname.startsWith('/assets/')) {
        return (dev ? await dev.file(url.pathname + url.search) : await builtFile(url.pathname)) ?? html(NOT_FOUND.app, 404)
      }
      return undefined
    },
    close: async () => void (await dev?.close()),
  }
}
