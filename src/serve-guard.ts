// #proj-serve-trust: who may call the server, decided from the caller's address and headers
// before any route. Each function reads only its arguments.
import { randomBytes, timingSafeEqual } from 'node:crypto'

/** The one address the server listens on. No other machine can connect to it. */
export const LISTEN_HOST = '127.0.0.1'
/** The request header that carries the server's token. */
export const TOKEN_HEADER = 'x-werk-token'
/** Marks a refusal for the token, so a page that holds an old one reads the new one. */
export const REFUSED_HEADER = 'x-werk-refused'

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i
const LOOPBACK_PEER = /^(::1|(::ffff:)?127\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i

export const newToken = () => randomBytes(32).toString('base64url')

export type Caller = {
  method?: string
  /** The address the connection comes from. */
  peer?: string
  headers: Record<string, string | string[] | undefined>
}
export type Refusal = { error: string; token?: true }

function same(sent: string | string[] | undefined, token: string): boolean {
  const a = Buffer.from(typeof sent === 'string' ? sent : '')
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Why the server refuses a request, or null when it takes it. With no token — a server that
 *  was started before it had one, and reloaded this code — every other check still holds. */
export function refusal({ method, peer, headers }: Caller, token: string | undefined): Refusal | null {
  // The listen address already keeps other machines out. This also holds for a socket that
  // was opened on every address and then got this code by a hot reload.
  if (!LOOPBACK_PEER.test(peer ?? '')) return { error: 'werk answers only this computer' }
  const host = typeof headers.host === 'string' ? headers.host : ''
  if (!LOOPBACK_HOST.test(host)) return { error: 'werk answers only a loopback host name, such as localhost' }
  if (method === 'GET' || method === 'HEAD') return null
  // A browser names the page a change comes from. The command line names none.
  if (headers.origin !== undefined && headers.origin !== `http://${host}`) return { error: 'werk refuses a change from another origin' }
  if (token && !same(headers[TOKEN_HEADER], token)) return { error: "a change needs the server's token: reload the page", token: true }
  return null
}

/**
 * The headers of a file that comes from the project. An agent may have written it, and HTML
 * or SVG runs script. The sandbox gives such a file an origin of its own: it reads no page of
 * werk and no answer of its API, and `refusal` refuses a change from it. A file is also never
 * a script of werk's own page: it has no script type, and `nosniff` stops a guess.
 */
export const projectFileHeaders = (type: string) => ({
  'content-type': /(java|ecma)script/i.test(type) ? 'text/plain; charset=utf-8' : type,
  'x-content-type-options': 'nosniff',
  // Never `allow-same-origin`: with it, and scripts, the file has werk's origin again.
  'content-security-policy': 'sandbox allow-scripts allow-forms allow-modals allow-popups',
})

/** The policy of werk's own page: it runs scripts from werk's own files only. So an SVG of the
 *  project that the page draws inline runs no event handler. */
export const PAGE_POLICY = "script-src 'self'; object-src 'none'; base-uri 'none'"

/** The served page with the token in a meta tag, where only a page of this origin reads it. */
export const pageWithToken = (html: string, token: string | undefined) =>
  token ? html.replace('</head>', () => `<meta name="werk-token" content="${token}">\n</head>`) : html

/** The token of a served page, or undefined when it has none. */
export const tokenInPage = (html: string): string | undefined => /<meta name="werk-token" content="([\w-]+)">/.exec(html)?.[1]
