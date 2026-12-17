import { expect, test } from 'bun:test'
import { chatWidthAfterDrag, clampChatWidth, DEFAULT_CHAT_WIDTH, storedChatWidth } from './layout.ts'

test('the chat width keeps 320 pixels for the chat and 480 for the left pane', () => {
  expect(clampChatWidth(100, 1200)).toBe(320)
  expect(clampChatWidth(500, 1200)).toBe(500)
  expect(clampChatWidth(900, 1200)).toBe(720)
})

test('a window narrower than both minimums keeps the chat minimum', () => {
  expect(clampChatWidth(500, 600)).toBe(320)
})

test('a drag to the left widens the chat pane by the distance moved', () => {
  expect(chatWidthAfterDrag({ startWidth: 384, startX: 816, x: 616, total: 1200 })).toBe(584)
  expect(chatWidthAfterDrag({ startWidth: 384, startX: 816, x: 1100, total: 1200 })).toBe(320)
  expect(chatWidthAfterDrag({ startWidth: 384, startX: 816, x: 0, total: 1200 })).toBe(720)
})

test('a stored width is read back, and any other text gives the default', () => {
  expect(storedChatWidth('584')).toBe(584)
  expect(storedChatWidth(null)).toBe(DEFAULT_CHAT_WIDTH)
  expect(storedChatWidth('wide')).toBe(DEFAULT_CHAT_WIDTH)
  expect(storedChatWidth('-5')).toBe(DEFAULT_CHAT_WIDTH)
})
