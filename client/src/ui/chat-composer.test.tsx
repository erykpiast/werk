import { afterEach, expect, test } from 'bun:test'
import type { ComposerImage } from '@werk/headless'
import type { IndexNode } from '@werk/wire'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ChatComposer } from './chat-composer.tsx'

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

const node = (id: string, title = `Title ${id}`, kind: IndexNode['kind'] = 'card'): IndexNode => ({
  id,
  kind,
  title,
  reason: '',
  status: 'decided',
  stale: false,
  postponed: false,
  parent: null,
})

interface Setup {
  start?: string
  images?: ComposerImage[]
  sent?: () => void
  onImages?: (files: File[], caret: number) => void
  onRemoveImage?: (id: string) => void
  reads?: string[]
}

const commands = ['compact', 'review', 'resume']
const cards = [node('abc', 'Prefix card'), node('ab', 'Exact card'), node('zz', 'Has ab inside'), node('ab:opt0', 'An option', 'option')]

/** The composer with its text held by a small owner, as the chat pane holds it. */
function Owner({ setup }: { setup: Setup }) {
  const [value, setValue] = useState(setup.start ?? '')
  return (
    <ChatComposer
      value={value}
      onChange={setValue}
      onSend={setup.sent ?? (() => {})}
      images={setup.images}
      onImages={setup.onImages}
      onRemoveImage={setup.onRemoveImage}
      loadCommands={async () => {
        setup.reads?.push('commands')
        return commands
      }}
      loadCards={async () => {
        setup.reads?.push('cards')
        return cards
      }}
    />
  )
}

async function mount(setup: Setup = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root?.render(<Owner setup={setup} />))
  return { host, area: host.querySelector('textarea') as HTMLTextAreaElement }
}

async function type(area: HTMLTextAreaElement, text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(area, text)
    area.setSelectionRange(text.length, text.length)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const press = (area: HTMLElement, key: string, init: KeyboardEventInit = {}) =>
  act(async () => void area.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })))
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((el) => el.dataset.option)
const hash = (text: string) => `#${text}`

test('Enter sends, Shift+Enter does not, and the send button is off while the composer is empty', async () => {
  let sent = 0
  const { host, area } = await mount({ start: 'hello', sent: () => sent++ })
  await press(area, 'Enter', { shiftKey: true })
  await press(area, 'a')
  expect(sent).toBe(0)
  await press(area, 'Enter')
  expect(sent).toBe(1)
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false)
  act(() => root?.unmount())
  expect((await mount({ start: '  ' })).host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
})

test('a slash word after a space lists the commands that start with it, case ignored', async () => {
  const reads: string[] = []
  const { area } = await mount({ reads })
  await type(area, 'see /RE')
  expect(options()).toEqual(['review', 'resume'])
  expect(reads).toEqual(['commands'])
  expect(document.querySelector('[role="listbox"]')?.getAttribute('aria-label')).toBe('Commands')
})

test('a path, a word with a slash inside, inline code and a plain word open no menu', async () => {
  const reads: string[] = []
  const { area } = await mount({ reads })
  for (const text of ['src/a', '/src/app', '`/re', 'a#ab', 'plain']) {
    await type(area, text)
    expect(options()).toEqual([])
  }
  expect(reads).toEqual([])
})

test('a hash word lists the card with that id first, then the cards whose title holds it, and never an option', async () => {
  const { area } = await mount()
  await type(area, hash('ab'))
  expect(options()).toEqual(['ab', 'abc', 'zz'])
  await type(area, hash(''))
  expect(options()).toEqual([])
})

test('arrows move, Enter chooses and puts the caret after the space, and Enter sends nothing', async () => {
  let sent = 0
  const { area } = await mount({ sent: () => sent++ })
  await type(area, 'look /re')
  await press(area, 'ArrowDown')
  expect(document.querySelector('[aria-selected="true"]')?.getAttribute('data-option')).toBe('resume')
  await press(area, 'ArrowUp')
  await press(area, 'Enter')
  expect(area.value).toBe('look /review ')
  expect(area.selectionStart).toBe(13)
  expect(options()).toEqual([])
  expect(sent).toBe(0)
})

test('Tab chooses a card, and Escape closes the menu until the word changes', async () => {
  const { area } = await mount()
  await type(area, hash('ab'))
  await press(area, 'Tab')
  expect(area.value).toBe(`${hash('ab')} `)
  await type(area, hash('ab'))
  await press(area, 'Escape')
  expect(options()).toEqual([])
  await type(area, hash('abc'))
  expect(options()).toEqual(['abc'])
})

test('a click on a row chooses it', async () => {
  const { area } = await mount()
  await type(area, '/c')
  await act(async () => void document.querySelector<HTMLElement>('[data-option="compact"]')?.click())
  expect(area.value).toBe('/compact ')
})

test('a menu with no rows leaves Enter to send', async () => {
  let sent = 0
  const { area } = await mount({ sent: () => sent++ })
  await type(area, '/zzz')
  await press(area, 'Enter')
  expect(sent).toBe(1)
})

const png = () => new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' })
const paste = (area: HTMLElement, files: File[]) => {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown }
  event.clipboardData = { files }
  return act(async () => void area.dispatchEvent(event))
}

test('a pasted image reaches the owner with the caret, and plain text pastes as usual', async () => {
  const seen: [string[], number][] = []
  const { area } = await mount({ start: 'ab', onImages: (files, caret) => seen.push([files.map((f) => f.name), caret]) })
  area.setSelectionRange(1, 1)
  await paste(area, [png()])
  expect(seen).toEqual([[['shot.png'], 1]])
  await paste(area, [new File(['x'], 'a.txt', { type: 'text/plain' })])
  expect(seen).toHaveLength(1)
})

test('a chip shows the number of its image, a spinner while it uploads, and the reason when it is refused', async () => {
  const removed: string[] = []
  const images: ComposerImage[] = [
    { id: 'a', state: 'uploading' },
    { id: 'b', state: 'stored', name: 'x-1.png' },
    { id: 'c', state: 'refused', reason: 'the file is not a PNG, JPEG, GIF or WebP image' },
  ]
  const { host } = await mount({ images, onRemoveImage: (id) => removed.push(id) })
  const chips = [...host.querySelectorAll<HTMLElement>('[data-chip]')]
  expect(chips.map((chip) => chip.dataset.chip)).toEqual(['uploading', 'stored', 'refused'])
  expect(chips[0]?.querySelector('[data-spinner]')).not.toBeNull()
  expect(chips[0]?.textContent).toContain('[Image #1]')
  expect(chips[1]?.querySelector('img')?.getAttribute('src')).toBe('/api/attachments/x-1.png')
  expect(chips[2]?.querySelector('[data-reason]')?.textContent).toContain('not a PNG')
  await act(async () => void host.querySelector<HTMLElement>('[aria-label="Remove image 2"]')?.click())
  expect(removed).toEqual(['b'])
})

test('Enter with Cmd or Ctrl held sends nothing, and the placeholder can be changed', async () => {
  let sent = 0
  const { area } = await mount({ start: 'hello', sent: () => sent++ })
  await press(area, 'Enter', { metaKey: true })
  await press(area, 'Enter', { ctrlKey: true })
  expect(sent).toBe(0)
  act(() => root?.unmount())
  const other = document.createElement('div')
  document.body.append(other)
  root = createRoot(other)
  await act(async () =>
    root?.render(<ChatComposer value="" onChange={() => {}} onSend={() => {}} placeholder="Your next message starts a new agent" />),
  )
  expect(other.querySelector('textarea')?.placeholder).toBe('Your next message starts a new agent')
})
