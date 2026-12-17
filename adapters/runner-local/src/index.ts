import type { OutputChunk, ProcessProbe, Runner, RunnerProcess, StartSpec } from '@werk/runner-port'
import { descendants, parsePs } from './ps.ts'

/** Turns pushed values into an async iterable that ends when `end` is called. */
function channel<T>() {
  const queue: T[] = []
  let wake: (() => void) | undefined
  let done = false
  return {
    push(value: T) {
      queue.push(value)
      wake?.()
    },
    end() {
      done = true
      wake?.()
    },
    async *iterate(): AsyncGenerator<T> {
      for (;;) {
        const next = queue.shift()
        if (next !== undefined) yield next
        else if (done) return
        else await new Promise<void>((resolve) => (wake = resolve))
      }
    },
  }
}

async function pump(stream: ReadableStream<Uint8Array> | null | undefined, name: OutputChunk['stream'], out: (chunk: OutputChunk) => void) {
  if (!stream) return
  const decoder = new TextDecoder()
  for await (const bytes of stream) {
    const text = decoder.decode(bytes, { stream: true })
    if (text) out({ stream: name, text })
  }
}

/** Reads the whole process table, which is the only way to find the children of a process. */
async function readTable(): Promise<ReturnType<typeof parsePs>> {
  const ps = Bun.spawn(['ps', '-A', '-o', 'pid=,ppid=,time='], { stdout: 'pipe', stderr: 'pipe' })
  const [text, code] = await Promise.all([new Response(ps.stdout).text(), ps.exited])
  if (code !== 0) throw new Error(`ps exited with code ${code}`)
  const rows = parsePs(text)
  if (rows.length === 0) throw new Error('ps printed no process')
  return rows
}

/** The local runner starts each process as the leader of a new process group, so a stop reaches its children too. */
export function createLocalRunner(): Runner {
  return {
    async start(spec: StartSpec): Promise<RunnerProcess> {
      const stdio = spec.background ? 'ignore' : 'pipe'
      const proc = Bun.spawn(spec.cmd, { cwd: spec.cwd, env: spec.env, stdin: stdio, stdout: stdio, stderr: stdio, detached: true })
      if (spec.background) proc.unref()
      const chunks = channel<OutputChunk>()
      const done = Promise.all([pump(proc.stdout, 'stdout', chunks.push), pump(proc.stderr, 'stderr', chunks.push)]).then(chunks.end)
      let finished = false
      const signalGroup = (signal: NodeJS.Signals) => {
        try {
          process.kill(-proc.pid, signal)
        } catch {
          // The group is already gone.
        }
      }
      const exited = proc.exited.then(async (code) => {
        finished = true
        // A process left behind holds the pipes open, so the group is killed before the output is read to its end.
        if (spec.reapOnExit) signalGroup('SIGKILL')
        await done
        return proc.signalCode ? null : code
      })

      return {
        pid: proc.pid,
        alive: () => !finished && proc.exitCode === null && proc.signalCode === null,
        output: () => chunks.iterate(),
        write: (text) => {
          if (typeof proc.stdin === 'number' || !proc.stdin) return
          proc.stdin.write(text)
          proc.stdin.flush()
        },
        closeInput: () => {
          if (typeof proc.stdin === 'number' || !proc.stdin) return
          proc.stdin.end()
        },
        async probe(): Promise<ProcessProbe> {
          try {
            const tree = descendants(await readTable(), proc.pid)
            return { ok: true, cpuMs: tree.reduce((sum, row) => sum + row.cpuMs, 0), processes: tree.length }
          } catch (error) {
            return { ok: false, error: (error as Error).message }
          }
        },
        async stopChildren() {
          try {
            for (const row of descendants(await readTable(), proc.pid)) {
              try {
                process.kill(row.pid, 'SIGKILL')
              } catch {
                // The process is already gone.
              }
            }
          } catch {
            // No table to read: nothing is ended.
          }
        },
        async stop(graceMs = 2000) {
          signalGroup('SIGTERM')
          const timer = setTimeout(() => signalGroup('SIGKILL'), graceMs)
          await proc.exited
          clearTimeout(timer)
          // A child that ignored the polite stop may outlive its leader.
          signalGroup('SIGKILL')
          await exited
        },
        exited,
      }
    },
  }
}
