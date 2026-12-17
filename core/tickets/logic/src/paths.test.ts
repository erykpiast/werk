import { describe, expect, test } from 'bun:test'
import { looksLikePath, nameReadsAsPath, namesPath } from './paths.ts'

describe('looksLikePath', () => {
  test('flags rooted, folder and file-name paths', () => {
    for (const word of ['./a', '../a/b', '~/x', '/etc/hosts', 'src/a.ts', 'a/b/c', '`core/x.json`,', 'index.ts.', 'foo.test.ts']) {
      expect(looksLikePath(word)).toBe(true)
    }
  })
  test('passes prose and ids', () => {
    for (const word of ['and/or', '/', 'v0/09', 'http://x.dev/a.ts', 'map', '', '4.5', 'e.g.', '`make']) {
      expect(looksLikePath(word)).toBe(false)
    }
  })
})

test('namesPath scans every word of a line', () => {
  expect(namesPath('Edit `core/a.ts`, then run')).toBe(true)
  expect(namesPath('a person reopens a card')).toBe(false)
})

test('nameReadsAsPath flags separators and extensions', () => {
  expect(nameReadsAsPath('core/map')).toBe(true)
  expect(nameReadsAsPath('a\\b')).toBe(true)
  expect(nameReadsAsPath('map.ts')).toBe(true)
  expect(nameReadsAsPath('map view')).toBe(false)
})
