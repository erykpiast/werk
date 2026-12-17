import type { OutputChunk, Runner, RunnerProcess, StartSpec } from '@werk/runner-port'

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
