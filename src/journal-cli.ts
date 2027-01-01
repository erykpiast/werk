/**
 * The journal's record of one `werk` process (#prin-log): the command and its arguments, what
 * it says on stderr, the signals it gets, the error that ends it and its exit code. Each is
 * recorded for every command in one place, so no command can leave it out.
 */
import { fstatSync } from 'node:fs'
import { format } from 'node:util'
import { journal } from './journal.ts'

/** Is stderr a file, such as a run's output file? A person reads it later, so each line
 *  there gets its time. A terminal and a pipe stay as they are. */
function stderrIsFile(): boolean {
  try {
    return fstatSync(2).isFile()
  } catch {
    return false
  }
}

const started = globalThis as { __werkRecorded?: true }

export function recordCommand(argv: string[]): void {
  // `bun --hot` runs the command line again on each edit. That is a reload, not a new command.
  if (started.__werkRecorded) {
    journal('process.reloaded', { argv })
    return
  }
  started.__werkRecorded = true
  const since = Date.now()
  const command = argv[0]
  journal('command.started', { argv, cwd: process.cwd() })

  const stamp = stderrIsFile()
  for (const level of ['error', 'warn'] as const) {
    const print = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      const text = format(...args)
      journal('output', { level, text })
      print(stamp ? `${new Date().toISOString()} ${text}` : text)
    }
  }

  process.on('uncaughtExceptionMonitor', (error) => journal('error', { where: 'process', command, error }))
  process.on('unhandledRejection', (error) => {
    // Under hot reload a rejection is printed and the server goes on, so it stays that way.
    // Anywhere else it ends the process, and the throw below keeps that.
    if (!process.execArgv.includes('--hot')) throw error
    journal('error', { where: 'rejection', command, error })
    process.stderr.write(`${format(error)}\n`)
  })

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    const heard = () => {
      journal('process.signal', { signal, command })
      // With no other listener the signal ends the process, as it did before this one.
      if (process.listenerCount(signal) > 1) return
      process.off(signal, heard)
      process.kill(process.pid, signal)
    }
    process.on(signal, heard)
  }
  process.on('exit', (code) => journal('command.ended', { command, code, ms: Date.now() - since }))
}
