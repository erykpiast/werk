// #map-manager-only-writer: the role check that refuses a map write from the assistant's side.
// A wrong answer lets the assistant write cards quietly, so this is pure code under the 90%
// gate. The refusal through the real command line is in verbs/request.test.ts.
import { describe, expect, test } from 'bun:test'
import { mapWriteRefusal, personVerbRefusal } from './map-write-guard.ts'

describe('the map write guard', () => {
  test('refuses the assistant role, and the refusal names the request verb', () => {
    const refusal = mapWriteRefusal('assistant')
    expect(refusal).toContain('map manager')
    expect(refusal).toContain('werk request')
  })

  test('allows every other role, and a process with no role', () => {
    for (const role of ['chat', 'map-manager', 'builder', 'prototyper', undefined, '']) expect(mapWriteRefusal(role)).toBeUndefined()
  })
})

describe('the person\'s own verbs', () => {
  test('the map manager runs no accept, remove or restore', () => {
    for (const verb of ['accept', 'remove', 'restore']) expect(personVerbRefusal('map-manager', verb)).toContain('propose')
  })

  test('it runs every other verb, and other roles run these as before', () => {
    for (const verb of ['propose', 'add', undefined]) expect(personVerbRefusal('map-manager', verb)).toBeUndefined()
    for (const role of ['chat', undefined]) expect(personVerbRefusal(role, 'remove')).toBeUndefined()
  })
})
