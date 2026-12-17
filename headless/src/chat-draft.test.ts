import { expect, test } from 'bun:test'
import { COMPOSE_EVENT, composedDraft, composeInChat, DRAFT_KEY, type DraftStore, newTurnName, stashDraft, takeDraft } from './chat-draft.ts'

function memory(): DraftStore & { items: Map<string, string> } {
  const items = new Map<string, string>()
  return { items, get: (key) => items.get(key) ?? null, set: (key, value) => void items.set(key, value), remove: (key) => void items.delete(key) }
}

test('a stashed draft comes back once, and the next read finds an empty composer', () => {
  const store = memory()
  stashDraft(store, 'half a thought')
  expect(takeDraft(store)).toBe('half a thought')
  expect(takeDraft(store)).toBe('')
})

test('an empty draft stashes nothing and clears an older one', () => {
  const store = memory()
  store.set(DRAFT_KEY, 'old')
  stashDraft(store, '')
  expect(store.items.size).toBe(0)
})

test('a turn name is short and plain, and differs by time and by count', () => {
  const name = newTurnName(1_800_000_000_000, 3)
  expect(name).toMatch(/^[A-Za-z0-9_-]{1,40}$/)
  expect(newTurnName(1_800_000_000_000, 4)).not.toBe(name)
  expect(newTurnName(1_800_000_000_001, 3)).not.toBe(name)
})

test('a composed message stands alone in an empty composer and follows what the person typed otherwise', () => {
  expect(composedDraft('', 'Start here')).toBe('Start here')
  expect(composedDraft('  \n', 'Start here')).toBe('Start here')
  expect(composedDraft('My words', 'Start here')).toBe('My words\nStart here')
})

test('a compose request fires one event that carries the text', () => {
  const target = new EventTarget()
  const heard: string[] = []
  target.addEventListener(COMPOSE_EVENT, (event) => heard.push((event as CustomEvent<string>).detail))
  composeInChat(target, 'Start here')
  expect(heard).toEqual(['Start here'])
})
