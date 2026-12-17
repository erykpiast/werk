import { afterEach, expect, test } from 'bun:test'
import { TOKEN_HEADER } from '@werk/wire'
import {
  acceptCard,
  announceDone,
  announceRefused,
  isMissingFact,
  MAP_DONE_EVENT,
  MAP_REFUSED_EVENT,
  refusalMessage,
  removeCard,
  showMapWarning,
} from './map-actions.ts'
import { CallError } from './call.ts'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

function answer(result: unknown) {
  const seen: { url: string; body: unknown; token: string | null }[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(init.body as string), token: new Headers(init.headers).get(TOKEN_HEADER) })
    return Response.json(result)
  }) as unknown as typeof fetch
  return seen
}

test('an accept and a remove each make one call with the page token and the claim of the person', async () => {
  document.head.innerHTML = '<meta name="werk-token" content="tok">'
  const seen = answer({ ok: true, result: { lines: ['done'] } })
  expect(await acceptCard('x')).toEqual({ lines: ['done'] })
  await removeCard('y', true)
  expect(seen).toEqual([
    { url: '/api/map.accept', body: { id: 'x', actor: 'you' }, token: 'tok' },
    { url: '/api/map.remove', body: { id: 'y', reparent: true, actor: 'you' }, token: 'tok' },
  ])
})

test('a refused call carries the server code, and only the missing-fact code goes to the chat', async () => {
  answer({ ok: false, error: '#x cannot be decided: 1 fact is missing', code: 'missing-fact' })
  const missing = await acceptCard('x').catch((error) => error)
  expect(missing).toBeInstanceOf(CallError)
  expect(isMissingFact(missing)).toBe(true)
  answer({ ok: false, error: '#x is already real', code: 'refused' })
  expect(isMissingFact(await acceptCard('x').catch((error) => error))).toBe(false)
  expect(isMissingFact(new Error('plain'))).toBe(false)
  globalThis.fetch = (async () => {
    throw new Error('down')
  }) as unknown as typeof fetch
  expect((await acceptCard('x').catch((error) => error)).message).toBe('server not reachable')
  globalThis.fetch = (async () => new Response('nope', { status: 502 })) as unknown as typeof fetch
  expect((await acceptCard('x').catch((error) => error)).message).toBe('the server answered 502')
})

test('the refusal message names the card and holds the refusal', () => {
  expect(refusalMessage('x', 'a fact is missing')).toBe('#x refused: a fact is missing')
})

test('the page parts talk by events on the document', () => {
  const heard: unknown[] = []
  document.addEventListener(MAP_DONE_EVENT, (event) => heard.push((event as CustomEvent).detail))
  document.addEventListener(MAP_REFUSED_EVENT, (event) => heard.push((event as CustomEvent).detail))
  announceDone(document, { op: 'accept', id: 'x' })
  announceRefused(document, { id: 'y', text: 'no' })
  expect(heard).toEqual([
    { op: 'accept', id: 'x' },
    { id: 'y', text: 'no' },
  ])
})

test('a warning shows in the slot of the page, and a page with no slot shows none', () => {
  showMapWarning(document, 'lost')
  document.body.innerHTML = '<div data-slot="map-warning" hidden></div>'
  showMapWarning(document, 'first')
  showMapWarning(document, 'second')
  const slot = document.querySelector<HTMLElement>('[data-slot="map-warning"]')
  expect(slot?.textContent).toBe('second')
  expect(slot?.hidden).toBe(false)
})
