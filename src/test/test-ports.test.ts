import { describe, expect, test } from 'bun:test'
import { testPort } from './test-ports.ts'

describe('the ports of werk\'s own tests (#build-tree-ports)', () => {
  test('with no range the old fixed ports hold', () => {
    expect(testPort(0, {})).toBe(4941)
    expect(testPort(1, {})).toBe(4942)
    expect(testPort(4, { WERK_PORT_FIRST: undefined })).toBe(4945)
  })

  test('with a range every port is counted from its first one', () => {
    const env = { WERK_PORT_FIRST: '41300' }
    expect(testPort(0, env)).toBe(41300)
    expect(testPort(4, env)).toBe(41304)
  })

  test('a value that is not a port number counts as no range', () => {
    expect(testPort(1, { WERK_PORT_FIRST: 'x' })).toBe(4942)
    expect(testPort(1, { WERK_PORT_FIRST: '' })).toBe(4942)
  })
})
