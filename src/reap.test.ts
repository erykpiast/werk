import { afterAll, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { leftIn, reap, type Proc } from './reap.ts'
import { runHeadless } from './prototype.ts'
import { fakeClaude } from './testing/fixture.ts'
import type { FakeRule } from './testing/fake-claude.ts'

const PATH = process.env.PATH
afterAll(() => {
  process.env.PATH = PATH
  delete process.env.FAKE_CLAUDE_SCRIPT
})

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const until = async (ok: () => boolean, ms = 3000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await Bun.sleep(25)
  return ok()
}

describe('leftIn (#build-agent-reap)', () => {
  const procs: Proc[] = [
    { pid: 1, ppid: 0, command: 'launchd' },
    { pid: 10, ppid: 1, command: 'bun werk run v0', cwd: '/w' },
    { pid: 11, ppid: 10, command: 'bun serve --port 0', cwd: '/t/wt/sub' },
    { pid: 12, ppid: 1, command: 'cp -R /. .', cwd: '/t/tmp/x' },
    { pid: 13, ppid: 1, command: 'bun /t/wt/server/main.ts serve', cwd: '/' },
    { pid: 14, ppid: 1, command: 'sleep 9', cwd: '/t/wt-2' },
  ]

  test('a process whose working folder lies in a folder is the session\'s', () => {
    expect(leftIn(procs, ['/t/tmp'], [10])).toEqual([12])
  })

  test('a process whose command line names a path in a folder is the session\'s', () => {
    expect(leftIn(procs, ['/t/wt'], [99])).toEqual([11, 13])
  })

  test('a folder whose name only starts the same is another folder', () => {
    expect(leftIn(procs, ['/t/wt'], [99])).not.toContain(14)
  })

  test('the runner and every ancestor of it are spared, even inside a folder', () => {
    expect(leftIn(procs, ['/t/wt', '/w'], [11])).toEqual([13])
  })

  test('no folder, or the root folder alone, matches nothing', () => {
    expect(leftIn(procs, [], [99])).toEqual([])
    expect(leftIn(procs, ['/'], [99])).toEqual([])
  })
})

describe('reap (#build-agent-reap)', () => {
  test('kills a process left running in a folder, and leaves one outside it', async () => {
    const inside = mkdtempSync(join(tmpdir(), 'werk-reap-in-'))
    const outside = mkdtempSync(join(tmpdir(), 'werk-reap-out-'))
    const a = spawn('sleep', ['30'], { cwd: inside, detached: true, stdio: 'ignore' })
    const b = spawn('sleep', ['30'], { cwd: outside, detached: true, stdio: 'ignore' })
    a.unref()
    b.unref()
    try {
      await until(() => alive(a.pid!) && alive(b.pid!))
      expect(reap([inside])).toContain(a.pid!)
      expect(await until(() => !alive(a.pid!))).toBe(true)
      expect(alive(b.pid!)).toBe(true)
    } finally {
      process.kill(b.pid!, 'SIGKILL')
      rmSync(inside, { recursive: true, force: true })
      rmSync(outside, { recursive: true, force: true })
    }
  })
})

describe('an agent session ends with nothing of its own left (#build-agent-reap)', () => {
  function use(rules: FakeRule[]) {
    const fake = fakeClaude(rules)
    process.env.PATH = `${fake.bin}:${PATH}`
    process.env.FAKE_CLAUDE_SCRIPT = fake.script
  }
  // The fake's shell lines run as the agent's tool calls: a server in the background, and a
  // scratch folder from the session's temporary directory.
  const LEAVE = ['(sleep 30 > /dev/null 2>&1 &) ; sleep 0.2', 'pgrep -n -f "sleep 30" > pid', 'mktemp -d > scratch']

  test('a session alone in its tree loses what it started there, and its scratch folders', async () => {
    const tree = mkdtempSync(join(tmpdir(), 'werk-reap-tree-'))
    use([{ sh: LEAVE, result: 'done' }])
    const r = await runHeadless(tree, 'x', { role: 'builder', timeoutMs: 10_000, logPath: join(tree, 'e.jsonl'), ownTree: true })
    expect(r.error).toBeUndefined()
    const pid = Number(readFileSync(join(tree, 'pid'), 'utf8'))
    expect(await until(() => !alive(pid))).toBe(true)
    const scratch = readFileSync(join(tree, 'scratch'), 'utf8').trim()
    expect(scratch).toContain('werk-agent-tmp-')
    expect(existsSync(scratch)).toBe(false)
    rmSync(tree, { recursive: true, force: true })
  })

  test('a session that shares its folder leaves what runs there, and still loses its scratch folders', async () => {
    const shared = mkdtempSync(join(tmpdir(), 'werk-reap-shared-'))
    use([{ sh: LEAVE, result: 'done' }])
    await runHeadless(shared, 'x', { role: 'grader', timeoutMs: 10_000, logPath: join(shared, 'e.jsonl') })
    const pid = Number(readFileSync(join(shared, 'pid'), 'utf8'))
    try {
      expect(alive(pid)).toBe(true)
      expect(existsSync(readFileSync(join(shared, 'scratch'), 'utf8').trim())).toBe(false)
    } finally {
      process.kill(pid, 'SIGKILL')
      rmSync(shared, { recursive: true, force: true })
    }
  })
})

describe('a session that ends by timeout or by error loses what it left too (#build-agent-reap)', () => {
  function use(rules: FakeRule[]) {
    const fake = fakeClaude(rules)
    process.env.PATH = `${fake.bin}:${PATH}`
    process.env.FAKE_CLAUDE_SCRIPT = fake.script
  }
  // A server in the tree, a copy that a tool call left running in the session's temp folder,
  // and a scratch folder made without a named place.
  const LEAVE = [
    '(sleep 30 > /dev/null 2>&1 &) ; sleep 0.2',
    'pgrep -n -f "sleep 30" > tree-pid',
    '(cd "$TMPDIR" && (sleep 31 > /dev/null 2>&1 &)) ; sleep 0.2',
    'pgrep -n -f "sleep 31" > tmp-pid',
    'mktemp -d > scratch',
  ]
  const cases: Array<[string, FakeRule, { timeoutMs: number }, string]> = [
    ['the time runs out', { sh: LEAVE, hangMs: 20_000 }, { timeoutMs: 4000 }, '4000'],
    ['the agent fails', { sh: LEAVE, exitCode: 1, result: 'it broke' }, { timeoutMs: 10_000 }, ''],
  ]

  for (const [name, rule, limits, why] of cases) {
    test(`when ${name}, the processes in its tree and its temp folder are killed, and the temp folder is removed`, async () => {
      const tree = mkdtempSync(join(tmpdir(), 'werk-reap-end-'))
      use([rule])
      const r = await runHeadless(tree, 'x', { role: 'builder', ...limits, logPath: join(tree, 'e.jsonl'), ownTree: true })
      const pids = ['tree-pid', 'tmp-pid'].map((f) => Number(readFileSync(join(tree, f), 'utf8')))
      try {
        expect(r.error).toBeDefined()
        expect(r.error).toContain(why)
        for (const pid of pids) expect(await until(() => !alive(pid))).toBe(true)
        const scratch = readFileSync(join(tree, 'scratch'), 'utf8').trim()
        expect(existsSync(scratch)).toBe(false)
        expect(existsSync(dirname(scratch))).toBe(false)
      } finally {
        for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL')
        rmSync(tree, { recursive: true, force: true })
      }
    })
  }
})
