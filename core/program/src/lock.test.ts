import { afterEach, expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { acquireLock, acquireLockWaiting, isAlive, readLock, releaseLock, setLockPort } from './lock.ts'
import { createMap, mapPaths } from './mapfolder.ts'
import { tmpProject } from './testkit.ts'

const disposers: (() => void)[] = []
const mapFolder = async () => {
  const p = tmpProject()
  disposers.push(p.dispose)
  await createMap(p.dir)
  return p.dir
}
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
})

async function deadPid(): Promise<number> {
  const proc = Bun.spawn(['true'])
  await proc.exited
  return proc.pid
}

test('a lock names the holder and gets its port once the holder listens', async () => {
  const root = await mapFolder()
  expect(acquireLock(root, process.pid)).toEqual({ ok: true })
  expect(readLock(root)).toEqual({ pid: process.pid, port: null })
  setLockPort(root, process.pid, 4100)
  expect(readLock(root)).toEqual({ pid: process.pid, port: 4100 })
})

test('a second start is refused while the holder is alive and the refusal names the holder', async () => {
  const root = await mapFolder()
  acquireLock(root, process.pid)
  setLockPort(root, process.pid, 4100)
  expect(acquireLock(root, process.pid)).toEqual({ ok: false, holder: { pid: process.pid, port: 4100 } })
})

test('a lock of a dead process is removed and taken', async () => {
  const root = await mapFolder()
  writeFileSync(mapPaths(root).lock, JSON.stringify({ pid: await deadPid(), port: 4100 }))
  expect(acquireLock(root, process.pid)).toEqual({ ok: true })
  expect(readLock(root)?.pid).toBe(process.pid)
})

test('a lock that does not parse counts as stale', async () => {
  const root = await mapFolder()
  writeFileSync(mapPaths(root).lock, 'not json')
  expect(readLock(root)).toBeUndefined()
  expect(acquireLock(root, process.pid)).toEqual({ ok: true })
})

test('only the holder releases the lock', async () => {
  const root = await mapFolder()
  acquireLock(root, process.pid)
  releaseLock(root, process.pid + 1)
  expect(readLock(root)).toBeDefined()
  releaseLock(root, process.pid)
  expect(readLock(root)).toBeUndefined()
})

test('a process id is alive only while its process runs', async () => {
  expect(isAlive(process.pid)).toBe(true)
  expect(isAlive(await deadPid())).toBe(false)
})

test('a start waits for a live holder, takes the lock once it goes, and refuses after the wait', async () => {
  const root = await mapFolder()
  const holder = Bun.spawn(['sleep', '30'])
  try {
    writeFileSync(mapPaths(root).lock, JSON.stringify({ pid: holder.pid, port: 4100 }))
    const started = Date.now()
    expect(await acquireLockWaiting(root, process.pid, 200, 20)).toEqual({ ok: false, holder: { pid: holder.pid, port: 4100 } })
    expect(Date.now() - started).toBeGreaterThanOrEqual(190)

    setTimeout(() => releaseLock(root, holder.pid), 80)
    expect(await acquireLockWaiting(root, process.pid, 2000, 20)).toEqual({ ok: true })
  } finally {
    holder.kill()
  }
})

test('a lock that does not parse is held during the wait and stale after it', async () => {
  const root = await mapFolder()
  writeFileSync(mapPaths(root).lock, 'not json')
  expect(acquireLock(root, process.pid, false)).toEqual({ ok: false, holder: { pid: 0, port: null } })
  const started = Date.now()
  expect(await acquireLockWaiting(root, process.pid, 150, 20)).toEqual({ ok: true })
  expect(Date.now() - started).toBeGreaterThanOrEqual(140)
})
