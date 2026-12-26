// #proj-many: the project this page shows, read from its address `/p/<name>/...` (#ui-routes).
// Every request to the project's own /api goes under that prefix, so a page and its live
// stream belong to one project. The list of projects, /api/projects, belongs to none.

import { setCardBase } from './md.js'

const m = /^\/p\/([^/]+)/.exec(location.pathname)
/** The project's name, or null on the page that has no project. */
export const PROJECT = m ? decodeURIComponent(m[1]) : null
/** The project's address prefix, `/p/<name>`, or '' with no project. */
export const BASE = m ? `/p/${m[1]}` : ''
setCardBase(BASE)

/** A storage key of this project. Display settings are shared by every project; the open
 *  view, the tabs and the drafts are the project's own (#proj-display). */
export const projectKey = (key) => (PROJECT === null ? key : `${key}@${PROJECT}`)

// Before projects these keys had no project. The first project opened takes them over.
if (PROJECT !== null) {
  for (const key of ['werk-view', 'werk-tabs-v1']) {
    const old = localStorage.getItem(key)
    if (old === null) continue
    if (localStorage.getItem(projectKey(key)) === null) localStorage.setItem(projectKey(key), old)
    localStorage.removeItem(key)
  }
}

const scoped = (url) => (typeof url === 'string' && url.startsWith('/api/') && !url.startsWith('/api/projects') ? BASE + url : url)
const nativeFetch = window.fetch.bind(window)

// #proj-serve-trust: a change carries the server's token, from the page's meta tag. A server
// that started again has a new token: the page reads it and sends the refused change again.
let token = document.querySelector('meta[name="werk-token"]')?.content
function change(url, init) {
  const signed = () => {
    if (!token) return init
    const headers = new Headers(init.headers)
    headers.set('x-werk-token', token)
    return { ...init, headers }
  }
  return nativeFetch(url, signed()).then(async (res) => {
    if (res.status !== 403 || res.headers?.get('x-werk-refused') !== 'token') return res
    const page = await (await nativeFetch(location.pathname)).text()
    token = /<meta name="werk-token" content="([\w-]+)">/.exec(page)?.[1]
    return token ? nativeFetch(url, signed()) : res
  })
}
// Only an address of this server gets the token, and only a request that changes something.
const changes = (url, init) => typeof url === 'string' && /^\/(?!\/)/.test(url) && !/^(GET|HEAD)$/i.test(init?.method ?? 'GET')

window.fetch = (url, init) => {
  const to = scoped(url)
  return changes(to, init) ? change(to, init) : nativeFetch(to, init)
}
// A window with no EventSource, such as the DOM of the unit tests, has nothing to scope.
const NativeSource = window.EventSource
if (NativeSource) {
  window.EventSource = class extends NativeSource {
    constructor(url, init) {
      super(scoped(url), init)
    }
  }
}
