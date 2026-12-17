import { afterEach, describe, expect, test } from 'bun:test'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

  test('a store over an existing file continues its log', async () => {
    const path = tmp()
    writeFileSync(path, '{"type":"a:b","n":1}\n')
    expect(await createFileStore(path).append([{ type: 'a:b', n: 2 }])).toBe(2)
  })
})
