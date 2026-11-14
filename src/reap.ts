/**
 * #build-agent-reap: what a pipeline agent session left running, found by its paths.
 *
 * An agent starts servers in the background, and a command whose tool call timed out keeps
 * running after the session. Neither stays in the agent's process group, so the runner finds
 * them by where they run: a process whose working folder or command line lies in one of the
 * session's folders is the session's, and it goes when the session ends.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readlinkSync, realpathSync } from 'node:fs'
import { sep } from 'node:path'

export type Proc = { pid: number; ppid: number; command: string; cwd?: string }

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

/** The pids to kill: each process whose working folder or command line lies in a folder,
 *  except `keep` and every ancestor of a kept process, so the runner never kills itself. */
export function leftIn(procs: Proc[], folders: string[], keep: number[]): number[] {
  const roots = folders.flatMap(forms).filter((f) => f.length > 1)
  if (!roots.length) return []
  const parent = new Map(procs.map((p) => [p.pid, p.ppid]))
  const spared = new Set<number>()
  for (const k of keep) {
    for (let pid: number | undefined = k; pid && !spared.has(pid); pid = parent.get(pid)) spared.add(pid)
  }
  return procs
    .filter((p) => !spared.has(p.pid))
    .filter((p) => roots.some((r) => (p.cwd !== undefined && within(p.cwd, r)) || p.command.includes(r + sep) || p.command.endsWith(r) || p.command.includes(r + ' ')))
    .map((p) => p.pid)
}

/** Every process of this user, with its command line and, where the system tells, its
 *  working folder. */
export function listProcs(): Proc[] {
  const ps = spawnSync('ps', ['-axo', 'pid=,ppid=,uid=,command='], { encoding: 'utf8' })
  if (ps.status !== 0) return []
  const uid = process.getuid?.()
  const procs: Proc[] = []
  for (const line of ps.stdout.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)
    if (!m || (uid !== undefined && Number(m[3]) !== uid)) continue
    procs.push({ pid: Number(m[1]), ppid: Number(m[2]), command: m[4] })
  }
  const cwds = cwdsOf(procs)
  for (const p of procs) p.cwd = cwds.get(p.pid)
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
  const lsof = spawnSync('lsof', ['-a', '-d', 'cwd', ...(uid !== undefined ? ['-u', String(uid)] : []), '-Fpn'], { encoding: 'utf8' })
  let pid = 0
  for (const line of (lsof.stdout ?? '').split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && pid) cwds.set(pid, line.slice(1))
  }
  return cwds
}

/** Kill what the session left in its folders. Returns the pids it signalled. */
export function reap(folders: string[], keep: number[] = [process.pid]): number[] {
  const pids = leftIn(listProcs(), folders, keep)
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // Gone already.
    }
  }
  return pids
}
