import { afterEach, describe, expect, test } from 'bun:test'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UNREADABLE_EVENT } from '@werk/store-port'
import { runStoreContract } from '@werk/store-port/contract'
import { createFileStore } from './index.ts'

runStoreContract('file adapter', () => {
  const dir = mkdtempSync(join(tmpdir(), 'werk-store-'))
  const path = join(dir, 'nested', 'log.jsonl')
  return { store: createFileStore(path), reopen: () => createFileStore(path), cleanup: () => rmSync(dir, { recursive: true, force: true }) }
})

describe('file adapter behaviours', () => {
  const dirs: string[] = []
  const tmp = () => {
    const dir = mkdtempSync(join(tmpdir(), 'werk-store-'))
    dirs.push(dir)
    return join(dir, 'log.jsonl')
  }
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  test('one event is one line of JSON in the file', async () => {
    const path = tmp()
    await createFileStore(path).append([{ type: 'a:b', n: 1 }])
    expect(readFileSync(path, 'utf8')).toBe('{"type":"a:b","n":1}\n')
  })

  test('a torn last line from a crash is not read and is cut off by the next append', async () => {
    const path = tmp()
    const store = createFileStore(path)
    await store.append([{ type: 'a:b', n: 1 }])
    appendFileSync(path, '{"type":"a:b","n":')
    expect(await store.read()).toEqual({ events: [{ type: 'a:b', n: 1 }], next: 1 })
    expect(await store.append([{ type: 'a:b', n: 2 }])).toBe(2)
    expect(readFileSync(path, 'utf8')).toBe('{"type":"a:b","n":1}\n{"type":"a:b","n":2}\n')
  })

  test('a line that is not an event reads as an unreadable event at its own position', async () => {
    const path = tmp()
    writeFileSync(path, '{"type":"a:b","n":1}\nnot json\n{"n":2}\n[1]\n{"type":"a:b","n":3}\n')
    const { events, next } = await createFileStore(path).read()
    expect(next).toBe(5)
    expect(events.map((e) => e.type)).toEqual(['a:b', UNREADABLE_EVENT, UNREADABLE_EVENT, UNREADABLE_EVENT, 'a:b'])
    expect(events[1]?.error).toBe('the line is not valid JSON')
    expect(events[2]?.error).toBe('the line is not a JSON object with an event type')
  })

  test('a store over an existing file continues its log', async () => {
    const path = tmp()
    writeFileSync(path, '{"type":"a:b","n":1}\n')
    expect(await createFileStore(path).append([{ type: 'a:b', n: 2 }])).toBe(2)
  })
})
