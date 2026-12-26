// The kinds of conversation (#chat-assistant, #map-manager). A wrong kind starts the assistant
// with the chat agent's role, so its map writes would not refuse, and nothing throws.
import { describe, expect, test } from 'bun:test'
import { ASSISTANT, kindOf, MAP_MANAGER, promptFileOf, RESERVED_NAMES, roleOf } from './convo-kinds.ts'

describe('conversation kinds', () => {
  test('the name gives the kind', () => {
    expect(kindOf(ASSISTANT)).toBe('assistant')
    expect(kindOf(MAP_MANAGER)).toBe('map-manager')
    expect(kindOf('main')).toBe('chat')
    expect(kindOf('chat-tabs-2')).toBe('chat')
  })

  test('the kind gives the role and the prompt file', () => {
    expect(roleOf('chat')).toBe('chat')
    expect(roleOf('assistant')).toBe('assistant')
    expect(roleOf('map-manager')).toBe('map-manager')
    expect(promptFileOf('chat')).toBeUndefined()
    expect(promptFileOf('assistant')).toBe('assistant.md')
    expect(promptFileOf('map-manager')).toBe('map-manager.md')
  })

  test('the special names are reserved', () => {
    expect(RESERVED_NAMES).toEqual([ASSISTANT, MAP_MANAGER])
  })
})
