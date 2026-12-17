import { afterEach, expect, test } from 'bun:test'
import type { IndexNode } from '@werk/wire'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SearchBox } from './search-box.tsx'

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

const node = (id: string, fields: Partial<IndexNode> = {}): IndexNode => ({
  id,
  kind: 'card',
  title: `Title ${id}`,
  reason: '',
  status: 'decided',
  stale: false,
  postponed: false,
  parent: null,
  ...fields,
})
const nodes = [
  node('abc-x'),
  node('abc'),
  node('abcd', { stale: true }),
  node('abc:opt0', { kind: 'option' }),
  node('zzz', { reason: 'mentions ABC words' }),
]

async function mount(opened: string[] = []): Promise<HTMLInputElement> {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root?.render(<SearchBox view="map" load={async () => nodes} onOpen={(address) => opened.push(address)} />))
  const input = host.querySelector('input') as HTMLInputElement
  await act(async () => {
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  })
  return input
}

async function type(input: HTMLInputElement, text: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    set?.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const press = (input: HTMLInputElement, key: string) =>
  act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })

/** The # of an id query, kept out of the text of a string so a hex-looking id is not read as a colour. */
const hash = (text: string) => `#${text}`

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')]

test('typing a hash and an id lists the exact id first, then the ids that start with it, then the ids that contain it', async () => {
  const input = await mount()
  await type(input, hash('abc'))
  expect(rows().map((row) => row.dataset.result)).toEqual(['abc', 'abc-x', 'abcd', 'abc:opt0'])
})

test('words list the nodes that hold them in the id, the title or the reason, with a dot, the title and the id on each row', async () => {
  const input = await mount()
  await type(input, 'ABC')
  expect(rows().map((row) => row.dataset.result)).toEqual(['abc-x', 'abc', 'abcd', 'abc:opt0', 'zzz'])
  const row = rows()[2] as HTMLElement
  expect(row.querySelector('[data-dot="stale"]')).not.toBeNull()
  expect(row.textContent).toContain('Title abcd')
  expect(row.querySelector('.font-mono')?.textContent).toBe('abcd')
  expect(rows()[3]?.querySelector('[data-dot="option"]')).not.toBeNull()
})

test('the arrows move the selection and Enter opens the selected row in the map', async () => {
  const opened: string[] = []
  const input = await mount(opened)
  await type(input, hash('abc'))
  expect(rows().map((row) => row.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false'])
  await press(input, 'ArrowDown')
  await press(input, 'ArrowDown')
  await press(input, 'ArrowUp')
  await press(input, 'Enter')
  expect(opened).toEqual(['/map/abc-x'])
})

test('a row is a link to its card, with the id encoded', async () => {
  const input = await mount()
  await type(input, hash('abc:'))
  expect(rows()[0]?.getAttribute('href')).toBe('/map/abc%3Aopt0')
})

test('Escape clears the box and closes the list, and Enter with no rows opens nothing', async () => {
  const opened: string[] = []
  const input = await mount(opened)
  await type(input, 'nothing-matches')
  expect(document.body.textContent).toContain('No node matches')
  await press(input, 'Enter')
  expect(opened).toEqual([])
  await press(input, 'Escape')
  expect(input.value).toBe('')
  expect(rows()).toHaveLength(0)
  expect(document.querySelector('[role="listbox"]')).toBeNull()
})
