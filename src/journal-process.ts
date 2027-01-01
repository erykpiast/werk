/**
 * The journal's record of a process werk starts (#prin-log): its command and arguments, its
 * stderr while it runs, and its exit code or signal. A start with no end means the process
 * that started it was gone first.
 */
import { detailStream, journal, type JournalOptions } from './journal.ts'
import { paths } from './project.ts'

type Stream = { on(event: 'data' | 'end', cb: (chunk?: unknown) => void): unknown }

/** The parts of a child process that are read here, so a test's stand-in serves too. */
type Child = {
  pid?: number
  stdout?: Stream | null
  stderr?: Stream | null
  on(event: 'error', cb: (err: Error) => void): unknown
  on(event: 'exit', cb: (code: number | null, signal: NodeJS.Signals | null) => void): unknown
}

export type TrackOptions = JournalOptions & {
  /** What the process is for, such as `check` or `chat-agent`. */
  what: string
  cmd: string
  args?: readonly string[]
  cwd?: string
  /** Keep the output too. For a process whose output no other file holds. */
  stdout?: boolean
  /** More fields for the start line. */
  more?: Record<string, unknown>
}

/** The cost a `claude` process reports in its JSON output. */
export function costIn(output: string): number | undefined {
  const found = [...output.matchAll(/"total_cost_usd"\s*:\s*([0-9.eE+-]+)/g)].at(-1)
  const n = found ? Number(found[1]) : Number.NaN
  return Number.isFinite(n) ? n : undefined
}

/** Record a started child. It changes nothing about how the child runs, and never throws. */
export function trackProcess<P>(proc: P, o: TrackOptions): P {
  try {
    const child = proc as unknown as Child
    const at = { werk: o.werk ?? paths.werk }
    const since = Date.now()
    const err = child.stderr ? detailStream(`${o.what}-stderr`, at) : undefined
    const out = o.stdout && child.stdout ? detailStream(`${o.what}-stdout`, at) : undefined
    let tail = ''
    journal(
      'process.started',
      { what: o.what, child: child.pid, cmd: o.cmd, args: o.args, cwd: o.cwd, ...o.more, stderr: err?.file, stdout: out?.file },
      at,
    )
    child.stderr?.on('data', (d) => err?.write(d))
    child.stderr?.on('end', () => err?.end())
    if (out) {
      child.stdout?.on('data', (d) => {
        out.write(d)
        tail = (tail + String(d)).slice(-65_536)
      })
      child.stdout?.on('end', () => out.end())
    }
    child.on('error', (error) => journal('process.failed', { what: o.what, child: child.pid, error }, at))
    child.on('exit', (code, signal) => {
      journal(
        'process.ended',
        {
          what: o.what,
          child: child.pid,
          code,
          signal: signal ?? undefined,
          ms: Date.now() - since,
          stderrChars: err?.end()?.chars,
          stdoutChars: out?.end()?.chars,
          costUsd: out ? costIn(tail) : undefined,
        },
        at,
      )
    })
  } catch (error) {
    journal('journal.track-failed', { what: o.what, error })
  }
  return proc
}
