export interface StartSpec {
  cmd: string[]
  cwd: string
  /** The whole environment of the process. Nothing is inherited. */
  env: Record<string, string>
  /** The process outlives the caller. Its input and output are not kept, so `output()` ends at once. */
  background?: boolean
  /** When the process exits, for any reason, every process still in its group is killed (#build-check-reap). */
  reapOnExit?: boolean
}

export interface OutputChunk {
  stream: 'stdout' | 'stderr'
  text: string
}

/** One reading of the processes below a placed process: their CPU time together and how many there are. A read that could not run is not a count of zero. */
export type ProcessProbe = { ok: true; cpuMs: number; processes: number } | { ok: false; error: string }

/** A process that a runner placed. The caller never reads a local path to learn more. */
export interface RunnerProcess {
  /** The id of the process on the machine that runs it. A record that another process reads names it, so that the reader can check the process is alive. */
  readonly pid: number
  /** Whether the process still runs. */
  alive(): boolean
  /** Output chunks as they arrive. The stream ends when the process and its pipes close. */
  output(): AsyncIterable<OutputChunk>
  /** Writes text to the process input. */
  write(text: string): void
  /** Closes the process input. */
  closeInput(): void
  /** Reads the process tree below the process, not the process itself. A runner that cannot read one leaves this out (#build-overseer-inflight). */
  probe?(): Promise<ProcessProbe>
  /** Ends every process below the process and leaves the process itself running. */
  stopChildren?(): Promise<void>
  /** Ends the whole process group: a polite stop first, a forced one after the grace period. */
  stop(graceMs?: number): Promise<void>
  /** Resolves with the exit code, or null when a signal ended the process. */
  exited: Promise<number | null>
}

/** The runner port decides where a process runs. */
export interface Runner {
  start(spec: StartSpec): Promise<RunnerProcess>
}
