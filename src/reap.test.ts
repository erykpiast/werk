import { afterAll, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { inTemp, killTree, leftIn, reap, removeScratch, sparedPids, treeOf, type Proc } from './reap.ts'
import { runCheck } from './loop.ts'
import { runWatched } from './heldout-scratch.ts'
import { mergeTicket } from './merge.ts'
import { runHeadless } from './prototype.ts'
import { fakeClaude, git, makeRepo, startCli } from './testing/fixture.ts'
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

  test("a process whose working folder lies in a folder is the session's", () => {
    expect(leftIn(procs, ['/t/tmp'], [10])).toEqual([12])
  })

  test("a process whose command line names a path in a folder is the session's", () => {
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

describe('the tree, the spared and the folder sweep (#build-check-reap, #build-folder-reap)', () => {
  // A run that the server (20) spawned: the server has an agent (21) and the agent a shell (22).
  const procs: Proc[] = [
    { pid: 20, ppid: 1, command: 'bun werk serve', cwd: '/p' },
    { pid: 21, ppid: 20, command: 'claude', cwd: '/t/wt' },
    { pid: 22, ppid: 21, command: 'sh -c ls /t/wt/a', cwd: '/t/wt' },
    { pid: 30, ppid: 20, command: 'bun werk run r', cwd: '/p' },
    { pid: 31, ppid: 30, pgid: 31, command: 'sh -c make test', cwd: '/t/wt' },
    { pid: 32, ppid: 31, pgid: 32, command: 'bun test --test-worker', cwd: '/t/wt' },
    { pid: 40, ppid: 1, pgid: 31, command: 'node watcher', cwd: '/' },
    { pid: 41, ppid: 40, pgid: 41, command: 'node moved-on', cwd: '/' },
    { pid: 50, ppid: 1, command: 'bun serve', cwd: '/t/wt' },
    { pid: 51, ppid: 50, command: 'worker', cwd: '/' },
  ]

  test('a tree holds the root, its group, and what they started in other groups', () => {
    expect(treeOf(procs, 31).sort()).toEqual([31, 32, 40, 41])
  })

  test('a root that exited leaves only what stayed in its group, with what that started', () => {
    expect(treeOf(procs, 31, true).sort()).toEqual([40, 41])
  })

  test('the server, its agents and what they run are spared, and the run of the server is not', () => {
    const spared = sparedPids(procs, [30], 20)
    for (const pid of [20, 21, 22, 30]) expect(spared.has(pid)).toBe(true)
    for (const pid of [31, 32, 40, 50]) expect(spared.has(pid)).toBe(false)
  })

  test('a sweep takes what started in the folder with all below it, and never the server or its agents', () => {
    expect(leftIn(procs, ['/t/wt'], [30], { server: 20 }).sort()).toEqual([31, 32, 50, 51])
  })

  test("a process that started before the folder was made is not the pipeline's", () => {
    const at: Proc[] = [
      { pid: 60, ppid: 1, command: 'fish', cwd: '/t/wt', startedAt: 1_000 },
      { pid: 61, ppid: 1, command: 'bun serve', cwd: '/t/wt', startedAt: 100_000 },
    ]
    expect(leftIn(at, ['/t/wt'], [99], { born: { '/t/wt': 50_000 } })).toEqual([61])
  })

  test('only a folder below a temp folder can be swept', () => {
    expect(inTemp('/t/wt', ['/t'])).toBe(true)
    expect(inTemp('/t', ['/t'])).toBe(false)
    expect(inTemp('/home/me/project', ['/t'])).toBe(false)
    expect(inTemp('/t-2/wt', ['/t'])).toBe(false)
  })
})

/** A shell command that starts `sleep` in a group of its own and writes its pid to `file`.
 *  With `stay`, the starter lives on, so the sleep stays in its tree. */
const detach = (file: string, o: { stay?: boolean; cwd?: string } = {}) =>
  `"${process.execPath}" -e "const c=require('node:child_process').spawn('sleep',['43'],{detached:true,stdio:'ignore'${o.cwd ? `,cwd:'${o.cwd}'` : ''}});require('node:fs').writeFileSync('${file}',String(c.pid));c.unref()${o.stay ? ';setInterval(()=>{},1000)' : ''}"`

const pidIn = (file: string) => (existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0)
const dies = async (pid: number) => pid > 0 && (await until(() => !alive(pid), 5000))
const end = (...pids: number[]) => {
  for (const pid of pids) if (pid > 0 && alive(pid)) process.kill(pid, 'SIGKILL')
}
const temp = (name: string) => mkdtempSync(join(tmpdir(), `werk-reap-${name}-`))

describe("a sweep spares what is not the run's (#build-folder-reap)", () => {
  test('the server named by the lock, and what it started, live on inside a swept folder', async () => {
    const folder = temp('server')
    const map = temp('map')
    const pids = join(folder, 'pids')
    // A stand-in for `werk serve` with one agent below it, both working in the folder.
    const server = spawn('sh', ['-c', 'sleep 44 & echo $! > pids; wait'], { cwd: folder, detached: true, stdio: 'ignore' })
    const orphan = spawn('sleep', ['45'], { cwd: folder, detached: true, stdio: 'ignore' })
    server.unref()
    orphan.unref()
    const log = process.env.WERK_LOG
    mkdirSync(map, { recursive: true })
    writeFileSync(join(map, 'serve.lock'), JSON.stringify({ pid: server.pid, port: 0 }))
    process.env.WERK_LOG = join(map, 'log.jsonl')
    let agent = 0
    try {
      expect(await until(() => pidIn(pids) > 0)).toBe(true)
      agent = pidIn(pids)
      const killed = reap([folder])
      expect(killed).toContain(orphan.pid!)
      expect(await dies(orphan.pid!)).toBe(true)
      expect(alive(server.pid!)).toBe(true)
      expect(alive(agent)).toBe(true)
      // The same two processes are not safe by their folder: with no lock they would go.
      expect(leftIn([{ pid: server.pid!, ppid: 1, command: 'x', cwd: folder }], [folder], [process.pid])).toEqual([server.pid!])
    } finally {
      if (log === undefined) delete process.env.WERK_LOG
      else process.env.WERK_LOG = log
      end(agent, server.pid!, orphan.pid!)
      rmSync(folder, { recursive: true, force: true })
      rmSync(map, { recursive: true, force: true })
    }
  })

  test('a process older than the folder that walks into it lives on', async () => {
    const elsewhere = temp('before')
    const old = spawn('sh', ['-c', 'read dir; cd "$dir" && exec sleep 46'], {
      cwd: elsewhere,
      detached: true,
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    old.unref()
    let folder = ''
    try {
      await Bun.sleep(3500)
      folder = temp('after')
      old.stdin!.end(`${folder}\n`)
      await Bun.sleep(300)
      expect(reap([folder])).not.toContain(old.pid!)
      expect(alive(old.pid!)).toBe(true)
    } finally {
      end(old.pid!)
      rmSync(elsewhere, { recursive: true, force: true })
      if (folder) rmSync(folder, { recursive: true, force: true })
    }
  })

  test('a folder outside the temp folders is not swept', async () => {
    const folder = temp('outside')
    const other = temp('temps')
    const p = spawn('sleep', ['47'], { cwd: folder, detached: true, stdio: 'ignore' })
    p.unref()
    try {
      await until(() => alive(p.pid!))
      expect(reap([folder], { temps: [other] })).toEqual([])
      expect(alive(p.pid!)).toBe(true)
    } finally {
      end(p.pid!)
      rmSync(folder, { recursive: true, force: true })
      rmSync(other, { recursive: true, force: true })
    }
  })

  test('a tree kill never takes this process or the system', () => {
    expect(killTree(process.pid)).toEqual([])
    expect(killTree(1)).toEqual([])
    expect(killTree(undefined)).toEqual([])
  })
})

describe('a check ends with its whole process tree (#build-check-reap)', () => {
  const quiet = () => 0

  test('at the time limit, a child in another group dies too', async () => {
    const cwd = temp('limit')
    let pid = 0
    try {
      // The child works in `/` and names no path, so only the tree can find it.
      const r = await runCheck(cwd, detach(join(cwd, 'pid'), { stay: true, cwd: '/' }), 2000, undefined, {}, quiet)
      pid = pidIn(join(cwd, 'pid'))
      expect(r.ok).toBe(false)
      expect(r.infra).toBe('killed after 2000ms')
      expect(await dies(pid)).toBe(true)
    } finally {
      end(pid)
      rmSync(cwd, { recursive: true, force: true })
    }
  })

  test('at a stop, a child in another group dies too', async () => {
    const cwd = temp('stop')
    const file = join(cwd, 'pid')
    const stop = new AbortController()
    let pid = 0
    try {
      const running = runCheck(cwd, detach(file, { stay: true, cwd: '/' }), 30_000, stop.signal, {}, quiet)
      expect(await until(() => pidIn(file) > 0, 10_000)).toBe(true)
      pid = pidIn(file)
      stop.abort()
      expect((await running).ok).toBe(false)
      expect(await dies(pid)).toBe(true)
    } finally {
      end(pid)
      rmSync(cwd, { recursive: true, force: true })
    }
  })

  test('at a normal exit, what a member of the group started in another group dies too', async () => {
    const cwd = temp('exit')
    const file = join(cwd, 'pid')
    let pid = 0
    try {
      const cmd = `(${detach(file, { stay: true, cwd: '/' })} > /dev/null 2>&1 &) ; while [ ! -s "${file}" ]; do sleep 0.05; done`
      const r = await runCheck(cwd, cmd, 30_000, undefined, {}, quiet)
      pid = pidIn(file)
      expect(r.ok).toBe(true)
      expect(await dies(pid)).toBe(true)
    } finally {
      end(pid)
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})

describe('a folder is swept before it goes (#build-folder-reap)', () => {
  test('a held-out step loses the server that left its tree', async () => {
    const cwd = temp('step')
    const file = join(cwd, 'pid')
    let pid = 0
    try {
      // The starter exits at once, so the server is in no tree. Its folder is the step's own.
      const r = await runWatched(cwd, `cd "$TMPDIR" && ${detach(file)}`, {})
      pid = pidIn(file)
      expect(r.ok).toBe(true)
      expect(await dies(pid)).toBe(true)
    } finally {
      end(pid)
      rmSync(cwd, { recursive: true, force: true })
    }
  })

  test('the merge tree loses what a check left in it', async () => {
    const repo = makeRepo()
    git(repo, 'branch', 'werk-build/B1')
    const out = temp('merge')
    const file = join(out, 'pid')
    let pid = 0
    try {
      const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: [detach(file)] })
      pid = pidIn(file)
      expect(m.green).toBe(true)
      expect(await dies(pid)).toBe(true)
    } finally {
      end(pid)
      rmSync(out, { recursive: true, force: true })
    }
  })

  test('a session that werk ends loses the tool call that left its group', async () => {
    const tree = temp('session')
    const file = join(tree, 'pid')
    const fake = fakeClaude([{ toolSh: detach(file, { stay: true, cwd: '/' }) }])
    process.env.PATH = `${fake.bin}:${PATH}`
    process.env.FAKE_CLAUDE_SCRIPT = fake.script
    let pid = 0
    try {
      // A session that shares its folder: no sweep of the tree, and the child names no path.
      const r = await runHeadless(tree, 'x', { role: 'grader', timeoutMs: 4000, logPath: join(tree, 'e.jsonl') })
      pid = pidIn(file)
      expect(r.timedOut).toBe(true)
      expect(await dies(pid)).toBe(true)
    } finally {
      end(pid)
      rmSync(tree, { recursive: true, force: true })
    }
  })
})

describe('a command that a signal ends takes its checks with it (#build-check-reap)', () => {
  test('werk loop, stopped during a check, leaves nothing of the check running', async () => {
    const repo = makeRepo()
    const out = temp('signal')
    const file = join(out, 'pid')
    const fake = fakeClaude([{ result: 'done' }])
    // The loop names its worktree after the run, and a stopped loop leaves it.
    const run = `signal-${process.pid}-${Date.now()}`
    const { proc, done } = startCli(repo, fake, ['loop', 'x', '--check', detach(file, { stay: true, cwd: '/' }), '--run', run])
    let pid = 0
    try {
      expect(await until(() => pidIn(file) > 0, 10_000)).toBe(true)
      pid = pidIn(file)
      proc.kill('SIGTERM')
      expect((await done).code).toBe(143)
      expect(await dies(pid)).toBe(true)
    } finally {
      proc.kill('SIGKILL')
      end(pid)
      rmSync(out, { recursive: true, force: true })
      rmSync(join(tmpdir(), `werk-loop-wt-${run}`), { recursive: true, force: true })
    }
  })
})

describe('a temporary folder that cannot go (#build-folder-reap)', () => {
  test('a folder that fills again during its removal never ends the caller', () => {
    const full = () => {
      throw Object.assign(new Error("ENOTEMPTY: directory not empty, rm '/tmp/x'"), { code: 'ENOTEMPTY' })
    }
    expect(() => removeScratch('/tmp/x', full)).not.toThrow()
  })

  test('a folder with files in it goes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'werk-scratch-test-'))
    writeFileSync(join(dir, 'left'), 'x')
    removeScratch(dir)
    expect(existsSync(dir)).toBe(false)
  })
})
