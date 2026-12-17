import { afterEach, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRecords } from '@werk/fake-agent'
import { mapPaths } from './mapfolder.ts'
import { reply, result, runProject, ticketText } from './run-testkit.ts'

type Project = Awaited<ReturnType<typeof runProject>>
const projects: Project[] = []
afterEach(async () => {
  for (const p of projects.splice(0)) await p.cleanup()
})
const open = async (options: Parameters<typeof runProject>[0]) => {
  const p = await runProject(options)
  projects.push(p)
  return p
}
const lines = (path: string) => readFileSync(path, 'utf8').split('\n').filter(Boolean)
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A check that leaves a background process, and prints what its environment holds. It is red until the builder writes good.txt. */
const PROBE = 'sleep 300 >/dev/null 2>&1 & echo BG=$$!; echo ENV=[$$WERK_LOG][$$WERK_BOARD][$$WERK_PORT_FIRST-$$WERK_PORT_LAST]; test -f good.txt'

test('a check starts with no setting that names the project and with the port range of its tree, and a process it leaves behind is killed when it exits', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: PROBE },
    replies: [reply({ 'bad.txt': 'x\n' }), reply({ 'good.txt': 'y\n' })],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  const prompt = readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === 'builder')[1]?.text ?? ''
  const range = /ENV=\[\]\[\]\[(\d+)-(\d+)\]/.exec(prompt)
  expect(range).not.toBeNull()
  const [first, last] = [Number(range?.[1]), Number(range?.[2])]
  expect(last - first).toBe(9)
  expect(first).toBeGreaterThanOrEqual(Number(process.env.WERK_PORT_FIRST ?? 41000))
  expect(last).toBeLessThanOrEqual(Number(process.env.WERK_PORT_LAST ?? 41099))

  const background = Number(/BG=(\d+)/.exec(prompt)?.[1])
  expect(background).toBeGreaterThan(0)
  expect(alive(background)).toBe(false)
  // The merge check ran too, in a tree of its own, with the same clean settings.
  const outputs = readdirSync(mapPaths(p.dir).checks).map((name) => readFileSync(join(mapPaths(p.dir).checks, name), 'utf8'))
  expect(outputs.length).toBeGreaterThan(0)
  for (const text of outputs) {
    expect(text).toContain('ENV=[][][')
    expect(alive(Number(/BG=(\d+)/.exec(text)?.[1]))).toBe(false)
  }
})

test('a builder gets every setting of its project and the range of its tree, and its tree gives the range back when the build ends', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: { test: 'true' }, replies: [reply({ 'one.txt': '1\n' })] })
  await p.run(['run', 'app', '--wait'])
  const launch = readRecords(p.scriptPath).find((r) => r.kind === 'launch' && r.role === 'builder')
  expect(launch?.env).toMatchObject({ WERK_LOG: mapPaths(p.dir).log, WERK_BOARD: mapPaths(p.dir).board, WERK_ROLE: 'builder' })
  expect(Number(launch?.env?.WERK_PORT_LAST) - Number(launch?.env?.WERK_PORT_FIRST)).toBe(9)
  const prompt = readRecords(p.scriptPath).find((r) => r.kind === 'message' && r.role === 'builder')?.text ?? ''
  expect(prompt).toContain(`${launch?.env?.WERK_PORT_FIRST} to ${launch?.env?.WERK_PORT_LAST}`)
  expect(prompt).toContain('Never fix one port')
  // Every range is free again: no record of a held range is left.
  expect(readdirSync(p.portsDir)).toEqual([])
})

test("a builder's scratch werk lands in its scratch map, and the real map's log does not grow", async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'true' },
    replies: [
      [
        { run: 'werk add scratch-card --title "A scratch card" --why "w" --parent what --who me' },
        { run: 'werk show scratch-card' },
        { run: 'WERK_REAL_MAP=1 werk show scratch-card' },
        { edit: { path: 'one.txt', content: '1\n' } },
        result(),
      ],
    ],
  })
  const before = lines(mapPaths(p.dir).log).length
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  const runs = readRecords(p.scriptPath).filter((r) => r.kind === 'run')
  expect(runs.map((r) => r.code)).toEqual([0, 0, 1])
  expect(runs[1]?.text).toContain('scratch-card')
  expect(lines(mapPaths(p.dir).log).length).toBe(before)
  expect(lines(mapPaths(p.dir).log).join('\n')).not.toContain('scratch-card')
})
