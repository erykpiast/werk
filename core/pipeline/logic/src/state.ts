import type { Cost } from './events.ts'

/** One step of a run or a build, folded from its started event, its ended event and any cost correction. */
export interface Step {
  run: string
  id: string
  kind: string
  label?: string
  /** The step that this one belongs to in the same run, such as a check inside a pass. */
  parent?: string
  /** The number of the builder pass that started the step, from 1 within its build. Only a step that a pass starts carries it (#ui-board-pass-number). */
  pass?: number
  startedAt: string
  /** The rest is set once the step has ended. */
  endedAt?: string
  wallMs?: number
  cost?: Cost
  result?: string
  gate?: string
  cause?: string
  exitCode?: number
  /** The detail file of the step: its path from the map folder. */
  detail?: string
}

/** The pipeline code that ran a run or a build (#pipe-stamp). */
export interface Stamp {
  run: string
  commit: string
  /** The hash of uncommitted changes. The patch that holds them is kept under it. */
  changes?: string
}

/** A pipeline log line that the fold read and refused, with its position and a plain reason. */
export interface SetAside {
  line: number
  type: string
  why: string
}

export interface PipelineState {
  /** Steps by `run/step`. */
  steps: Map<string, Step>
  /** Step keys in the order they started. */
  order: string[]
  /** The latest stamp of each run. */
  stamps: Map<string, Stamp>
  setAside: SetAside[]
  /** How many log lines have a type that no rule knows. The fold keeps them in the log and passes over them. */
  passedOver: number
}

/** The folded log as plain JSON, for the wire: steps in the order they started. */
export interface PipelineView {
  steps: Step[]
  stamps: Stamp[]
  setAside: SetAside[]
}
