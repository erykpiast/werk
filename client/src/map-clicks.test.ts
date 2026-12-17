import { afterEach, beforeEach, expect, test } from 'bun:test'
import { MAP_DONE_EVENT, MAP_REFUSED_EVENT } from '@werk/headless'
import { applyReadings, onMapClick } from './map-clicks.ts'

const realFetch = globalThis.fetch
let calls: { name: string; body: Record<string, unknown> }[]
let answer: () => unknown
let heard: { kind: string; detail: unknown }[]

const listen = (kind: string) => document.addEventListener(kind, (event) => heard.push({ kind, detail: (event as CustomEvent).detail }))
let listeners = false

beforeEach(() => {
  calls = []
  heard = []
  answer = () => ({ ok: true, result: { lines: [] } })
  document.head.innerHTML = '<meta name="werk-token" content="tok">'
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ name: String(url).replace('/api/', ''), body: JSON.parse(String(init.body)) })
    return Response.json(answer())
  }) as typeof fetch
  if (!listeners) {
    listen(MAP_DONE_EVENT)
    listen(MAP_REFUSED_EVENT)
    listeners = true
  }
})
afterEach(() => {
  globalThis.fetch = realFetch
  document.body.innerHTML = ''
  document.head.innerHTML = ''
})

const mount = (html: string) => {
  document.body.innerHTML = `<div data-slot="map-warning" hidden></div>${html}`
  return document.body
}
const click = async (selector: string) => {
  let redraws = 0
  const handled = await onMapClick(document.querySelector(selector), async () => void redraws++)
  return { handled, redraws }
}
const warning = () => document.querySelector<HTMLElement>('[data-slot="map-warning"]') as HTMLElement

test('a click on a ✓ asks the server to accept, tells the page parts, and redraws from its own answer', async () => {
  mount('<button data-accept="x">✓</button>')
  const { handled, redraws } = await click('[data-accept]')
  expect(handled).toBe(true)
  expect(redraws).toBe(1)
  expect(calls).toEqual([{ name: 'map.accept', body: { id: 'x', actor: 'you' } }])
  expect(heard).toEqual([{ kind: MAP_DONE_EVENT, detail: { op: 'accept', id: 'x' } }])
  expect(warning().hidden).toBe(true)
})

test('an accept that a decided card would not survive goes to the chat with no warning, and the button works again', async () => {
  mount('<button data-accept="x">✓</button>')
  answer = () => ({ ok: false, error: '#x cannot be decided: 1 fact is missing', code: 'missing-fact' })
  const { redraws } = await click('[data-accept]')
  expect(redraws).toBe(0)
  expect(heard).toEqual([{ kind: MAP_REFUSED_EVENT, detail: { id: 'x', text: '#x cannot be decided: 1 fact is missing' } }])
  expect(warning().hidden).toBe(true)
  expect(document.querySelector('[data-accept]')?.hasAttribute('disabled')).toBe(false)
})

test('any other failure of an accept shows the warning and tells the chat nothing', async () => {
  mount('<button data-accept="x">✓</button>')
  answer = () => ({ ok: false, error: '#x is already real', code: 'refused' })
  await click('[data-accept]')
  expect(heard).toEqual([])
  expect(warning().hidden).toBe(false)
  expect(warning().textContent).toBe('Accept refused: #x is already real')
})

test('a button that waits for its answer takes no second click', async () => {
  mount('<button data-accept="x" disabled>✓</button>')
  const { handled } = await click('[data-accept]')
  expect(handled).toBe(true)
  expect(calls).toEqual([])
})

const HERO = `<section data-hero="a" data-reading="changes">
  <button data-remove-open="a">✕</button>
  <div data-confirm="remove" hidden>
    <button data-remove-do="subtree" data-id="a">all</button>
    <button data-remove-do="reparent" data-id="a">only</button>
    <button data-remove-cancel>cancel</button>
  </div>
</section>`

test('the ✕ opens the confirmation inside the card, and cancel closes it with nothing sent', async () => {
  mount(HERO)
  const confirm = document.querySelector<HTMLElement>('[data-confirm]') as HTMLElement
  await click('[data-remove-open]')
  expect(confirm.hidden).toBe(false)
  await click('[data-remove-cancel]')
  expect(confirm.hidden).toBe(true)
  await click('[data-remove-open]')
  await click('[data-remove-open]')
  expect(confirm.hidden).toBe(true)
  expect(calls).toEqual([])
})

test('each answer of the confirmation removes at once, with the children kept only by the reparent answer', async () => {
  mount(HERO)
  const first = await click('[data-remove-do="subtree"]')
  expect(first.redraws).toBe(1)
  await click('[data-remove-do="reparent"]')
  expect(calls).toEqual([
    { name: 'map.remove', body: { id: 'a', reparent: false, actor: 'you' } },
    { name: 'map.remove', body: { id: 'a', reparent: true, actor: 'you' } },
  ])
  expect(heard.map((each) => each.detail)).toEqual([
    { op: 'remove', id: 'a' },
    { op: 'remove', id: 'a' },
  ])
})

test('a removal that the server refuses shows the warning and leaves the button free', async () => {
  mount(HERO)
  answer = () => ({ ok: false, error: 'the top card cannot be removed', code: 'refused' })
  const { redraws } = await click('[data-remove-do="subtree"]')
  expect(redraws).toBe(0)
  expect(heard).toEqual([])
  expect(warning().textContent).toBe('Remove refused: the top card cannot be removed')
  expect(document.querySelector('[data-remove-do="subtree"]')?.hasAttribute('disabled')).toBe(false)
  document.querySelector('[data-remove-do="reparent"]')?.setAttribute('disabled', '')
  expect((await click('[data-remove-do="reparent"]')).handled).toBe(true)
  expect(calls).toHaveLength(1)
})

const SWITCH = `<section data-hero="a" data-reading="changes">
  <button data-reading-pick="before" aria-pressed="false">Before</button>
  <button data-reading-pick="changes" aria-pressed="true">Changes</button>
</section>`

test('a pick of a reading shows it, and the pick holds for the card after the page is drawn again', async () => {
  mount(SWITCH)
  await click('[data-reading-pick="before"]')
  const hero = () => document.querySelector<HTMLElement>('[data-hero]') as HTMLElement
  expect(hero().dataset.reading).toBe('before')
  expect(document.querySelector('[data-reading-pick="before"]')?.getAttribute('aria-pressed')).toBe('true')
  expect(document.querySelector('[data-reading-pick="changes"]')?.getAttribute('aria-pressed')).toBe('false')
  // A new draw of the same card opens on the reading that the proposal names, and the pick is put back.
  mount(SWITCH)
  expect(hero().dataset.reading).toBe('changes')
  applyReadings(document.body)
  expect(hero().dataset.reading).toBe('before')
  // Another card keeps its own reading.
  mount(SWITCH.replace('data-hero="a"', 'data-hero="b"'))
  applyReadings(document.body)
  expect(hero().dataset.reading).toBe('changes')
})

test('a click that is none of these is not handled', async () => {
  mount('<p>text</p>')
  expect((await click('p')).handled).toBe(false)
  expect(await onMapClick(null, async () => {})).toBe(false)
})
