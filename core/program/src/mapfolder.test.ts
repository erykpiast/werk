import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createFileStore } from '@werk/store-file'
import { createMap, findMapRoot, mapPaths, ProjectSettingsError, resolveMapRoot } from './mapfolder.ts'
import { tmpProject } from './testkit.ts'

const disposers: (() => void)[] = []
const project = (name?: string, options?: { git?: boolean }) => {
  const p = tmpProject(name, options)
  disposers.push(p.dispose)
  return p
}
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
})

test('a map exists at a folder only when its .werk folder holds a log', async () => {
  const { dir } = project()
  expect(findMapRoot(dir)).toBeUndefined()
  mkdirSync(join(dir, '.werk'))
  expect(findMapRoot(dir)).toBeUndefined()
  await createMap(dir)
  expect(findMapRoot(dir)).toBe(dir)
})

test('the map is found from a folder below it', async () => {
  const { dir } = project()
  await createMap(dir)
  const deep = join(dir, 'a', 'b')
  mkdirSync(deep, { recursive: true })
  expect(findMapRoot(deep)).toBe(dir)
})

test('a new map holds the two top cards, titled after the folder, in the log', async () => {
  const { dir } = project('my-shop')
  await createMap(dir, 'tester', new Date('2026-01-02T03:04:05Z'))
  const { events } = await createFileStore(mapPaths(dir).log).read()
  expect(events).toEqual([
    { type: 'map:root-added', at: '2026-01-02T03:04:05.000Z', actor: 'tester', id: 'what', title: 'What my-shop does' },
    { type: 'map:root-added', at: '2026-01-02T03:04:05.000Z', actor: 'tester', id: 'how', title: 'How my-shop is built' },
  ])
})

test('the ignore file keeps every local file of the map folder out of git but the log, the pipeline log and itself', async () => {
  const { dir } = project('proj', { git: true })
  await createMap(dir)
  const paths = mapPaths(dir)
  expect(readFileSync(paths.ignore, 'utf8')).toContain('*')
  const ignored = (file: string) => Bun.spawnSync(['git', 'check-ignore', '-q', join('.werk', file)], { cwd: dir }).exitCode === 0
  expect(ignored('log.jsonl')).toBe(false)
  expect(ignored('pipeline.jsonl')).toBe(false)
  expect(ignored('.gitignore')).toBe(false)
  for (const local of ['core.json', 'chat.jsonl', 'session', 'anything-added-later']) expect(ignored(local)).toBe(true)
  expect(existsSync(join(dir, '.gitignore'))).toBe(false)
})

test('the project settings name the map, all together, and win over the folder the call runs in', async () => {
  const real = project('real')
  const other = project('other')
  await createMap(real.dir)
  await createMap(other.dir)
  const paths = mapPaths(real.dir)
  expect(resolveMapRoot(other.dir, { WERK_LOG: paths.log, WERK_BOARD: paths.board })).toBe(real.dir)
  expect(resolveMapRoot(other.dir, {})).toBe(other.dir)
})

test('a part of the project settings, or settings that name no map, are refused', async () => {
  const real = project('real')
  await createMap(real.dir)
  const paths = mapPaths(real.dir)
  expect(() => resolveMapRoot(real.dir, { WERK_LOG: paths.log })).toThrow(ProjectSettingsError)
  expect(() => resolveMapRoot(real.dir, { WERK_BOARD: paths.board })).toThrow('given together')
  expect(() => resolveMapRoot(real.dir, { WERK_LOG: paths.log, WERK_BOARD: '/elsewhere/board.jsonl' })).toThrow('one map')
  expect(() => resolveMapRoot(real.dir, { WERK_LOG: '/nowhere/.werk/log.jsonl', WERK_BOARD: '/nowhere/.werk/board.jsonl' })).toThrow(
    ProjectSettingsError,
  )
})
