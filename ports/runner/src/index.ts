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
  /** Ends the whole process group: a polite stop first, a forced one after the grace period. */
  stop(graceMs?: number): Promise<void>
  /** Resolves with the exit code, or null when a signal ended the process. */
  exited: Promise<number | null>
}

/** The runner port decides where a process runs. */
export interface Runner {
  start(spec: StartSpec): Promise<RunnerProcess>
}
