import { afterEach, expect, test } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MapState } from '@werk/map'
import { agentLaunch, readShipped, SHIPPED_INSTRUCTIONS_PATH, writeLauncher } from './agent-launch.ts'
import { tmpProject } from './testkit.ts'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})
const project = () => {
  const made = tmpProject('shop')
  cleanups.push(made.dispose)
  return made.dir
}
const card = (id: string, parent: string | null, status: string) => ({ id, kind: 'card', title: `Rule ${id}`, status, ghost: false, parent })
const map = {
  cards: new Map(Object.entries({ how: card('how', null, 'decided'), b: card('b', 'how', 'decided'), d: card('d', 'how', 'open') })),
  order: ['how', 'b', 'd'],
} as unknown as MapState

test('the shipped text covers v0 and names no prototype command, plan operation or card of werk', () => {
  const { instructions, subagents } = readShipped()
  expect(instructions).not.toMatch(/prototype/i)
  expect(instructions).not.toMatch(/werk plan\b|\bplan stage|follow-?up/i)
  expect(instructions).not.toMatch(/#(?!checkout-retry|mail|digest|<id>)[a-z]+-[a-z-]+/)
  expect(Object.keys(subagents)).toEqual(['test-scope'])
  expect(subagents['test-scope']?.tools).toEqual(['Read', 'Grep', 'Glob', 'Bash'])
})

test('a project without the file gets the text, the decided build-rule titles and the subagent', () => {
  const root = project()
  const launch = agentLaunch(root, map, '/launcher')
  const text = launch.appendSystemPrompt as string
  expect(text.startsWith(readShipped().instructions.trimEnd())).toBe(true)
  expect(text.indexOf('# werk: working with the decision map')).toBeLessThan(text.indexOf('- #b — Rule b'))
  expect(text).not.toContain('#d —')
  expect(Object.keys(launch.agents ?? {})).toEqual(['test-scope'])
})

test('a project whose file at the shipped path equals the text gets no second copy and no subagent, and the titles', () => {
  const root = project()
  mkdirSync(join(root, 'core/program/agents'), { recursive: true })
  writeFileSync(join(root, SHIPPED_INSTRUCTIONS_PATH), readShipped().instructions)
  const launch = agentLaunch(root, map, '/launcher')
  expect(launch.appendSystemPrompt).not.toContain('# werk: working with the decision map')
  expect(launch.appendSystemPrompt).toContain('- #b — Rule b')
  expect(launch.agents).toBeUndefined()
  writeFileSync(join(root, SHIPPED_INSTRUCTIONS_PATH), `${readShipped().instructions}\n`)
  expect(agentLaunch(root, map, '/launcher').appendSystemPrompt).toContain('# werk: working with the decision map')
})

test('the launcher is an executable werk that runs the checkout of the running code, and goes first on the search list', () => {
  const root = project()
  const dir = writeLauncher(root)
  const file = join(dir, 'werk')
  const text = readFileSync(file, 'utf8')
  expect(text).toContain(join(import.meta.dir, 'cli.ts'))
  expect(text).toContain(process.execPath)
  expect(Bun.spawnSync([file, 'help'], { cwd: root }).stdout.toString()).toContain('werk verbs')
  expect(agentLaunch(root, map, dir).env?.PATH?.split(':')[0]).toBe(dir)
  // A second call leaves a launcher that is current alone.
  chmodSync(file, 0o644)
  expect(writeLauncher(root)).toBe(dir)
  expect(existsSync(file)).toBe(true)
})
