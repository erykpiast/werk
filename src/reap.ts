/**
 * What the pipeline leaves running, and how it kills it.
 *
 * Two ways find a process. The process tree (#build-check-reap): everything that a check or a
 * session started and that still hangs below it, whatever process group it moved to. The folders
 * (#build-agent-reap, #build-folder-reap): a process that left the tree, such as a detached
 * server, still works in a folder of the pipeline or names it on its command line.
 *
 * Neither way may touch the person's own processes. Both spare this process, its ancestors, and
 * the server of the project with its agents. A folder sweep also takes only folders inside a temp
 * folder, and only processes that started after the folder was made.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync } from 'node:fs'
import { constants, tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { paths } from './project.ts'

export type Proc = { pid: number; ppid: number; command: string; pgid?: number; cwd?: string; startedAt?: number }

/** `ps` counts elapsed time in whole seconds, so a start time is off by up to one. */
const START_SLACK_MS = 2000

/** A folder and its real path: on macOS the temp folder is reached through a symlink. */
function forms(folder: string): string[] {
  const all = [folder]
  try {
    all.push(realpathSync(folder))
  } catch {
    // A folder already gone has only the form it was given.
  }
  return [...new Set(all.map((f) => f.replace(/\/+$/, '')))]
}

const within = (path: string, folder: string) => path === folder || path.startsWith(folder + sep)

function childrenOf(procs: Proc[]): Map<number, number[]> {
  const children = new Map<number, number[]>()
  for (const p of procs) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p.pid])
  return children
}

/** `seeds` and every process below one of them. A pid in `skip` is left out with all below it. */
function below(procs: Proc[], seeds: number[], skip: Set<number> = new Set()): number[] {
  const children = childrenOf(procs)
  const found = new Set<number>()
  const queue = [...seeds]
  for (let pid = queue.pop(); pid !== undefined; pid = queue.pop()) {
    if (found.has(pid) || skip.has(pid)) continue
    found.add(pid)
    queue.push(...(children.get(pid) ?? []))
  }
  return [...found]
}

/** The pids that nothing here may kill: `keep` and every ancestor of a kept process, and the
 *  project's server with its ancestors and everything it started that is not below a kept
 *  process. So a run spawned by the server kills its own processes and no other of the server. */
export function sparedPids(procs: Proc[], keep: number[], server?: number): Set<number> {
  const parent = new Map(procs.map((p) => [p.pid, p.ppid]))
  const spared = new Set<number>([0, 1])
  const withAncestors = (from: number) => {
    const seen = new Set<number>()
    for (let pid: number | undefined = from; pid && !seen.has(pid); pid = parent.get(pid)) {
      seen.add(pid)
      spared.add(pid)
    }
  }
  for (const k of keep) withAncestors(k)
  if (server !== undefined && server > 1) {
    withAncestors(server)
    if (!keep.includes(server)) for (const pid of below(procs, [server], new Set(keep))) spared.add(pid)
  }
  return spared
}

/** The process tree of `root`: the root, the members of the group it leads, and everything below
 *  any of them. A root that `exited` is not taken itself, only what it left in its group. */
export function treeOf(procs: Proc[], root: number, exited = false): number[] {
  const seeds = procs.filter((p) => (p.pid === root && !exited) || (p.pgid === root && p.pid !== root)).map((p) => p.pid)
  return below(procs, seeds)
}

/** The pids a folder sweep kills: each process whose working folder or command line lies in a
 *  folder, and everything below it. A process that started before the folder was made (`born`)
 *  is not the pipeline's, wherever it stands now. */
export function leftIn(
  procs: Proc[],
  folders: string[],
  keep: number[],
  opts: { server?: number; born?: Record<string, number | undefined> } = {},
): number[] {
  const roots = folders.flatMap((f) => forms(f).map((path) => ({ path, born: opts.born?.[f] }))).filter((r) => r.path.length > 1)
  if (!roots.length) return []
  const spared = sparedPids(procs, keep, opts.server)
  const inFolder = (p: Proc) =>
    roots.some(
      (r) =>
        !(r.born !== undefined && p.startedAt !== undefined && p.startedAt < r.born - START_SLACK_MS) &&
        ((p.cwd !== undefined && within(p.cwd, r.path)) ||
          p.command.includes(r.path + sep) ||
          p.command.endsWith(r.path) ||
          p.command.includes(r.path + ' ')),
    )
  const found = new Set(
    below(
      procs,
      procs.filter(inFolder).map((p) => p.pid),
      spared,
    ),
  )
  return procs.map((p) => p.pid).filter((pid) => found.has(pid))
}

/** `[[days-]hours:]minutes:seconds`, the elapsed time `ps` prints, in ms. */
function elapsedMs(etime: string): number {
  const [days, clock] = etime.includes('-') ? etime.split('-') : ['0', etime]
  const seconds = clock.split(':').reduce((all, part) => all * 60 + Number(part), 0)
  return (Number(days) * 86_400 + seconds) * 1000
}

/** Every process of this user. Working folders cost a second call, so a caller that walks only
 *  the tree does without them. An empty list when the system cannot say, for one under a load
 *  that stops a new process. */
export function listProcs(opts: { cwds?: boolean } = {}): Proc[] {
  const ps = spawnSync('ps', ['-axo', 'pid=,ppid=,pgid=,uid=,etime=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (ps.status !== 0) return []
  const now = Date.now()
  const uid = process.getuid?.()
  const procs: Proc[] = []
  for (const line of ps.stdout.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d:-]+)\s+(.*)$/)
    if (!m || (uid !== undefined && Number(m[4]) !== uid)) continue
    procs.push({ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), startedAt: now - elapsedMs(m[5]), command: m[6] })
  }
  if (opts.cwds !== false) {
    const cwds = cwdsOf(procs)
    for (const p of procs) p.cwd = cwds.get(p.pid)
  }
  return procs
}

/** Working folders: /proc where it exists, lsof otherwise. A process the system does not
 *  tell about is matched by its command line alone. */
function cwdsOf(procs: Proc[]): Map<number, string> {
  const cwds = new Map<number, string>()
  if (existsSync('/proc/self/cwd')) {
    for (const p of procs) {
      try {
        cwds.set(p.pid, readlinkSync(`/proc/${p.pid}/cwd`))
      } catch {
        // Gone, or not ours to read.
      }
    }
    return cwds
  }
  const uid = process.getuid?.()
  const lsof = spawnSync('lsof', ['-a', '-d', 'cwd', ...(uid !== undefined ? ['-u', String(uid)] : []), '-Fpn'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  let pid = 0
  for (const line of (lsof.stdout ?? '').split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && pid) cwds.set(pid, line.slice(1))
  }
  return cwds
}

/** The server that holds this project's map, from its lock file (#proj-locks). */
function serverPid(): number | undefined {
  try {
    const pid = Number(JSON.parse(readFileSync(join(paths.werk, 'serve.lock'), 'utf8')).pid)
    return pid > 1 ? pid : undefined
  } catch {
    return undefined
  }
}

function signal(pid: number, name: 'SIGSTOP' | 'SIGKILL'): void {
  try {
    process.kill(pid, name)
  } catch {
    // Gone already.
  }
}

/** Stop what `find` names, look again until nothing new shows, then kill it all. A stopped
 *  process starts no child and does not hand its children to the system by exiting. */
function killAll(find: () => number[]): number[] {
  const stopped = new Set<number>()
  for (let round = 0; round < 5; round++) {
    const found = find().filter((pid) => !stopped.has(pid))
    if (!found.length) break
    for (const pid of found) {
      signal(pid, 'SIGSTOP')
      stopped.add(pid)
    }
  }
  for (const pid of stopped) signal(pid, 'SIGKILL')
  return [...stopped]
}

/** Kill the process tree of a child that this process started (#build-check-reap), also what
 *  moved to another group. Pass `exited` when the child is gone and its group may not be. */
export function killTree(root: number | undefined, opts: { exited?: boolean; server?: number } = {}): number[] {
  if (!root || root <= 1 || root === process.pid) return []
  const server = opts.server ?? serverPid()
  const killed = killAll(() => {
    const procs = listProcs({ cwds: false })
    const spared = sparedPids(procs, [process.pid], server)
    return treeOf(procs, root, opts.exited).filter((pid) => !spared.has(pid))
  })
  // With no process list, the child and its group still go.
  if (!opts.exited) signal(root, 'SIGKILL')
  signal(-root, 'SIGKILL')
  return killed
}

/** A sweep takes a folder of the pipeline's own, which is always below a temp folder. Any other
 *  folder, the project's above all, holds the person's processes. */
export function inTemp(folder: string, temps: string[] = [tmpdir(), '/tmp']): boolean {
  const roots = temps.flatMap(forms)
  return forms(folder).some((f) => roots.some((t) => f !== t && within(f, t)))
}

function madeAt(folder: string): number | undefined {
  try {
    return statSync(folder).birthtimeMs || undefined
  } catch {
    return undefined
  }
}

/** Kill what runs in the folders (#build-agent-reap), before they are removed
 *  (#build-folder-reap). Returns the pids it killed. */
export function reap(folders: string[], opts: { keep?: number[]; server?: number; temps?: string[] } = {}): number[] {
  const swept = folders.filter((f) => inTemp(f, opts.temps))
  if (!swept.length) return []
  const born = Object.fromEntries(swept.map((f) => [f, madeAt(f)]))
  const server = opts.server ?? serverPid()
  return killAll(() => leftIn(listProcs(), swept, opts.keep ?? [process.pid], { server, born }))
}

/** What runs now and must not outlive this process. Kept on the global object, so a module that
 *  a reload brings in again shares it. */
const LIVE = Symbol.for('werk.live-trees')
function live(): Set<() => void> {
  const holder = globalThis as { [LIVE]?: Set<() => void> }
  if (!holder[LIVE]) {
    holder[LIVE] = new Set()
    process.on('exit', endLive)
  }
  return holder[LIVE]!
}

/** Run `end` when this process ends before the work does. Returns the call that drops it. */
export function atEnd(end: () => void): () => void {
  const all = live()
  all.add(end)
  return () => void all.delete(end)
}

export function endLive(): void {
  const all = live()
  for (const end of [...all]) {
    all.delete(end)
    try {
      end()
    } catch {
      // One that fails must not keep the others alive.
    }
  }
}

/** For a command with no stop of its own: a signal kills what it started, then ends it. */
export function endOnSignal(): void {
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.once(name, () => {
      endLive()
      process.exit(128 + constants.signals[name])
    })
}

/** #build-folder-reap: removes a session's or a step's temporary folder after its sweep. A
 *  process that still writes there makes the removal fail (ENOTEMPTY), so it is tried again. A
 *  folder that stays costs disk. An error here would replace the result of the session, end the
 *  build and park its ticket, so it is only said. */
export function removeScratch(dir: string, rm: typeof rmSync = rmSync): void {
  try {
    rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch (e) {
    console.error(`the temporary folder ${dir} stays: ${e instanceof Error ? e.message : String(e)}`)
  }
}
