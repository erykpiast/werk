import type { DrawerBuild, DrawerStep } from '@werk/wire'

/** The pass that a step belongs to inside its build: the number its started event carries, else the number in its id, else the latest pass that started at or before it, else the first (#ui-board-pass-number). */
export function passOf(step: DrawerStep, passStarts: Map<number, number>): number {
  if (step.pass !== undefined) return step.pass
  const inId = /\.p(\d+)(\.|$)/.exec(step.id)
  if (inId?.[1] !== undefined) return Number(inId[1])
  const at = Date.parse(step.startedAt)
  let found: number | undefined
  for (const [pass, started] of passStarts) if (started <= at && (found === undefined || pass > found)) found = pass
  return found ?? (passStarts.size === 0 ? 1 : Math.min(...passStarts.keys()))
}

/** The start time of each pass of a build, read from its pass steps. */
export function passStarts(build: DrawerBuild): Map<number, number> {
  const starts = new Map<number, number>()
  for (const step of build.steps) {
    if (step.kind !== 'pass') continue
    const number = /\.p(\d+)$/.exec(step.id)?.[1]
    if (number !== undefined) starts.set(Number(number), Date.parse(step.startedAt))
  }
  return starts
}

/** What a box says it is: the stage of the pass that its step stands for. */
export function stageName(step: DrawerStep): string {
  switch (step.kind) {
    case 'agent':
      return 'Implement'
    case 'grade':
      return 'Grader'
    case 'review':
      return 'Review'
    case 'visual':
      return 'Visual judge'
    case 'held-out':
      return 'Held-out steps'
    case 'check':
      return step.label.replace(/^make /, '')
    default:
      return step.label
  }
}

/**
 * The steps of a build that the picture of a pass draws as boxes: the stages that a pass runs, not the pass itself and not the sessions and reruns inside a stage.
 * The author of the held-out steps runs beside the build, in no pass.
 */
export function stagesOf(build: DrawerBuild): DrawerStep[] {
  const kinds = new Map(build.steps.map((step) => [step.id, step.kind]))
  return build.steps.filter(
    (step) =>
      step.kind !== 'pass' &&
      step.kind !== 'step-author' &&
      (step.parent === undefined || kinds.get(step.parent) === 'pass' || !kinds.has(step.parent)),
  )
}

export type BoxState = 'running' | 'passed' | 'failed' | 'never-started'

/** One box of a pass: the step it draws, or no step when an earlier pass ran the stage and this one did not. */
export interface Box {
  name: string
  state: BoxState
  step?: DrawerStep
}

const stateOf = (step: DrawerStep): BoxState => (step.endedAt === undefined ? 'running' : step.result === 'green' ? 'passed' : 'failed')

interface Timed {
  name: string
  start: number
  end: number
  step: DrawerStep
}

const timed = (step: DrawerStep): Timed => ({
  name: stageName(step),
  start: Date.parse(step.startedAt),
  // A step that has not ended has no end yet: every step that starts after it joins its column (#ui-board-box-columns).
  end: step.endedAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(step.endedAt),
  step,
})

/** Puts steps in columns by their run times: a step that starts before the latest end in the last column joins it, and any other step opens a column to its right (#ui-board-box-columns). */
function overlapColumns(steps: Timed[]): Timed[][] {
  const columns: { items: Timed[]; latestEnd: number }[] = []
  for (const item of [...steps].sort((a, b) => a.start - b.start)) {
    const last = columns.at(-1)
    if (last && item.start < last.latestEnd) {
      last.items.push(item)
      last.latestEnd = Math.max(last.latestEnd, item.end)
    } else columns.push({ items: [item], latestEnd: item.end })
  }
  return columns.map((column) => column.items)
}

/**
 * The columns of one pass of a build. The pass's own steps come first, by the overlap rule. A stage that an earlier pass of the build ran and this pass did not goes to the
 * right as a box that never started, with its columns from its times in that earlier pass. The newest earlier pass counts first, and an older pass adds only the stages no
 * newer pass had (#ui-board-box-columns).
 */
export function passColumns(build: DrawerBuild, pass: number): Box[][] {
  const starts = passStarts(build)
  const byPass = new Map<number, DrawerStep[]>()
  for (const step of stagesOf(build)) {
    const number = passOf(step, starts)
    byPass.set(number, [...(byPass.get(number) ?? []), step])
  }
  const own = (byPass.get(pass) ?? []).map(timed)
  const columns: Box[][] = overlapColumns(own).map((column) =>
    column.map((item) => ({ name: item.name, state: stateOf(item.step), step: item.step })),
  )
  const seen = new Set(own.map((item) => item.name))
  const earlier = [...byPass.keys()].filter((number) => number < pass).sort((a, b) => b - a)
  for (const number of earlier) {
    const missing = (byPass.get(number) ?? []).map(timed).filter((item) => !seen.has(item.name))
    for (const item of missing) seen.add(item.name)
    for (const column of overlapColumns(missing)) columns.push(column.map((item): Box => ({ name: item.name, state: 'never-started' })))
  }
  return columns
}
