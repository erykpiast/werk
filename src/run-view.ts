/**
 * The run view: one fold of the board log, the pipeline log and the held-out evidence into the
 * map of a run's steps, and into the rows of one step. See #ui-board.
 *
 * Every number the board view shows about a run comes from here, so two views cannot disagree on
 * a cost or a count. Pure: run-view-read.ts reads the files. A value that no record holds is left
 * out, and the view says that it is not recorded.
 */
import type { Board, BoardEvent, BoardEventMap, Plan, RunState, Ticket } from './board.ts'
import type { AgentDecision } from './decisions.ts'
import type { EvidenceIndex, EvidenceState } from './heldout-evidence.ts'
import type { BuildStepEnded, PipelineEvent } from './pipeline.ts'

/** `you`: a person must act. `wait`: its turn comes by itself. */
export type State = 'done' | 'run' | 'fail' | 'you' | 'wait' | 'idle' | 'none' | 'new'
export type Kind = 'agent' | 'program' | 'person'

const step = <I extends string>(id: I, name: string, kind: Kind, about: string) => ({ id, name, kind, about })

/** Every stage of a run and its steps, in order. */
export const STAGES = [
  {
    id: 'plan',
    name: 'Plan',
    about: 'From the decided cards to a set of tickets on the board.',
    steps: [
      step('plan.spec', 'Spec writer', 'agent', 'Reads the decided cards of the subtree and writes the spec.'),
      step('plan.outline', 'Outline writer', 'agent', 'Splits the spec into tickets.'),
      step('plan.bodies', 'Body writers', 'agent', 'Write the ticket texts, some at the same time. After a review they rewrite tickets.'),
      step('plan.review', 'Ticket review', 'agent', 'Reads the whole ticket set and asks for rewrites.'),
      step('plan.checks', 'Ticket checks', 'program', 'Checks each ticket and the set. Then the tickets go on the board.'),
      step('plan.cards', 'Planner cards', 'program', 'The choices that the planner made where the cards were silent.'),
      step('plan.g1', 'G1 plan gate', 'person', 'A person approves the plan before the build.'),
    ],
  },
  {
    id: 'build',
    name: 'Build + Merge',
    about: 'Builds the tickets, merges them and tests the main line.',
    steps: [
      step('build.tickets', 'Tickets', 'agent', 'One build for each ticket: step author, builder, checks, grader, review, own steps.'),
      step('build.overseer', 'Overseer', 'agent', 'Runs beside every builder. It answers permission questions and finds loops.'),
      step('build.merge', 'Merge queue', 'program', 'Merges one green ticket at a time into the main line.'),
      step('build.full', 'Full test run', 'program', 'Runs all tests on the main line after a merge.'),
      step(
        'build.monitor',
        'Run monitor',
        'agent',
        'Finds slow checks, flaky tests and hangs. An agent reads a case and can file a ticket.',
      ),
    ],
  },
  {
    id: 'val',
    name: 'Final held-out run',
    about: 'Tests the merged product against steps that no builder saw.',
    steps: [
      step('val.freshen', 'Freshen steps', 'agent', 'Rewrites the held-out steps whose card changed.'),
      step('val.bind', 'Test writers', 'agent', 'Write the tests that are missing, one writer for each group of tickets.'),
      step('val.run', 'Run the steps', 'program', 'Runs the held-out steps of all tickets on the merged main line.'),
      step('val.rebind', 'Rebind red steps', 'agent', 'Writes one new test for a red step, to remove a bad test as the cause.'),
    ],
  },
  {
    id: 'judge',
    name: 'Validator',
    about: 'Decides what each red step means.',
    steps: [
      step('judge.judge', 'Judge', 'agent', 'Reads each red step against the cards: product, step, question, test or environment.'),
      step('judge.causes', 'Group causes', 'agent', 'Groups the red steps that have one cause. A product group files a follow-up.'),
    ],
  },
  {
    id: 'loop',
    name: 'Follow-up loop',
    about: 'Every ticket that the run or a person filed goes back to Build + Merge.',
    steps: [
      step('loop.final', 'Held-out faults', 'program', 'A red step with a product cause becomes a follow-up ticket.'),
      step('loop.redmain', 'Red main', 'program', 'A red main line becomes a repair ticket. It builds first.'),
      step('loop.flaky', 'Flaky tests', 'program', 'The run monitor files a ticket for a flaky test.'),
      step('loop.slow', 'Slow checks', 'program', 'The run monitor files a ticket for a slow or hung check.'),
      step('loop.gap', 'Small gaps', 'program', 'A small grader gap on the last pass becomes a follow-up ticket.'),
      step('loop.diagnose', 'Diagnosis', 'agent', 'A diagnosis agent reads the red steps of a parked follow-up ticket.'),
      step('loop.person', 'By a person', 'person', 'A person files rework: a rejected decision or a follow-up record.'),
    ],
  },
  {
    id: 'end',
    name: 'Decision review',
    about: 'Turns the decisions of the run into a few proposals.',
    steps: [
      step('end.collect', 'Collect decisions', 'program', 'Keeps every decision that an agent made in the run.'),
      step('end.review', 'Review agent', 'agent', 'Finds the card for each decision before the run digest.'),
      step('end.digest', 'Run digest', 'program', 'One text with all that a person must judge.'),
    ],
  },
  {
    id: 'gates',
    name: 'Gates',
    about: 'The two gates where a person decides: approve the build, then measure the product.',
    steps: [
      step('end.g2', 'G2 approve', 'person', 'A person approves the build.'),
      step('end.g3', 'G3 measure', 'person', 'A person measures the released product. This gate is not built.'),
    ],
  },
] as const

export type StepId = (typeof STAGES)[number]['steps'][number]['id']
export const STEP_IDS: StepId[] = STAGES.flatMap((s) => s.steps.map((x) => x.id))

/** How one agent session ended. `run`: it has no end and its process is alive. `lost`: it has
 *  no end and nothing runs it. */
export type SessionState = 'ok' | 'run' | 'lost' | 'stopped' | 'error'

export type Session = {
  /** The seq of its first event in the pipeline log: unique, and stable. */
  id: number
  step: StepId
  name: string
  role: string
  ticket?: string
  build: string
  pass?: number
  startedAt?: string
  endedAt?: string
  ms?: number
  state: SessionState
  /** The pipeline's own word for the end: ok, error, silent, looping, offline, stopped. */
  result?: string
  costUsd?: number
  turns?: number
  error?: string
  file?: string
  model?: string
}

export type Facts = {
  start?: string
  end?: string
  ms?: number
  sessions: number
  cost?: number
  models: string[]
}

export type StepView = {
  id: StepId
  name: string
  kind: Kind
  about: string
  state: State
  /** The value on its box of the map. */
  short: string
  /** What the step made, with its unit, for the stage table. */
  result: string
  facts: Facts
}

export type StageView = { id: string; name: string; about: string; state: State; note: string; facts: Facts }

/** One line of "runs now" or "waits for you": what it is, and where a click goes. */
export type Item = { state: State; title: string; sub: string; step?: StepId; ticket?: string }

export type RunView = {
  run: string
  tier?: string
  starts: number
  /** A `werk run` or a plan of the subtree is alive. */
  live: boolean
  takenAt: string
  cost: number
  sessions: number
  stages: StageView[]
  steps: Record<StepId, StepView>
  now: Item[]
  waits: Item[]
}

export type PlanCard = { id: string; title: string; why?: string; body?: string }

export type RunInput = {
  run: string
  board: Board
  boardEvents: BoardEvent[]
  events: PipelineEvent[]
  /** The passes of the final held-out run, oldest first: see passesOf. */
  evidence: EvidenceIndex[]
  planCards: PlanCard[]
  alive: (pid: number) => boolean
  now: string
  /** The model of a session, by its transcript file, as far as the transcripts were read. */
  models?: Map<string, string>
}

// ---------- sessions ----------

const ROLE: Array<[RegExp, StepId | 'author' | null, string]> = [
  [/^(turn|diagram)/, null, ''],
  [/^spec-writer/, 'plan.spec', 'Spec writer'],
  [/^outline-writer/, 'plan.outline', 'Outline writer'],
  [/^body-writer/, 'plan.bodies', 'Body writer'],
  [/^ticket-reviewer/, 'plan.review', 'Ticket reviewer'],
  [/^overseer-/, 'build.overseer', 'Overseer'],
  [/^monitor-judge/, 'build.monitor', 'Run monitor'],
  [/^card-reviewer/, 'end.review', 'Decision review agent'],
  [/^judge-final-.*-causes(-again)?$/, 'judge.causes', 'Cause grouper'],
  [/^heldout-sort-/, 'judge.causes', 'Red-step sorter'],
  [/^judge-final-/, 'judge.judge', 'Judge'],
  [/^judge-/, 'build.tickets', 'Judge'],
  [/^heldout-author-/, 'author', 'Step author'],
  [/^heldout-binder-final-.*-rebind$/, 'val.rebind', 'Test writer (rebind)'],
  [/^heldout-binder-final-/, 'val.bind', 'Test writer'],
  [/^heldout-binder-/, 'build.tickets', 'Test writer'],
  [/^pass-/, 'build.tickets', 'Builder'],
  [/^grade-/, 'build.tickets', 'Grader'],
  [/^review-/, 'build.tickets', 'Reviewer'],
  [/^visual-/, 'build.tickets', 'Visual reviewer'],
  [/^resolve-/, 'build.tickets', 'Conflict resolver'],
  [/^arbiter-/, 'build.tickets', 'Arbiter'],
]

/** The step and the role of a session, from its name and, for the step author, from the name
 *  of its transcript. Null for a session that is not part of a run. */
export function classify(name: string, file = ''): { step: StepId; role: string } | null {
  const hit = ROLE.find(([re]) => re.test(name))
  if (!hit) return { step: 'build.tickets', role: name }
  const [, at, role] = hit
  if (!at) return null
  if (at !== 'author') return { step: at, role }
  const base = file.slice(file.lastIndexOf('/') + 1)
  if (/-rewrite-/.test(base)) return { step: 'val.freshen', role: 'Step author (rewrite)' }
  if (/-judged-/.test(base)) return { step: 'judge.judge', role: 'Step author (rewrite)' }
  if (/-diagnose-/.test(base)) return { step: 'loop.diagnose', role: 'Diagnosis' }
  return { step: 'build.tickets', role: /-(check|review)-/.test(base) ? 'Step author (check)' : role }
}

const ofRun = (run: string, ticket: string | undefined) => ticket === run || !!ticket?.startsWith(`${run}/`)

const runAlive = (input: Pick<RunInput, 'board' | 'run' | 'alive'>): RunState | undefined => {
  const r = input.board.runs.get(input.run)
  return r?.pid !== undefined && input.alive(r.pid) ? r : undefined
}

const planAlive = (input: Pick<RunInput, 'board' | 'run' | 'alive'>): Plan | undefined => {
  const p = input.board.plans.get(input.run)
  return p?.live && (p.pid === undefined || input.alive(p.pid)) ? p : undefined
}

const msBetween = (from: string, to: string) => Math.max(0, Date.parse(to) - Date.parse(from))

/** Every agent session of the run, oldest first. A start with no end runs while its process is
 *  alive. */
export function foldSessions(input: RunInput): Session[] {
  const run = runAlive(input)
  const plan = planAlive(input)
  const open = new Map<string, Session[]>()
  const out: Session[] = []
  for (const e of input.events) {
    if (e.type !== 'step.started' && e.type !== 'step.ended') continue
    const p = e.payload as BuildStepEnded
    if (p.step !== 'session' || !p.name || !ofRun(input.run, p.ticket)) continue
    const key = `${p.build}\u0000${p.ticket}\u0000${p.name}\u0000${p.pass ?? ''}`
    if (e.type === 'step.started') {
      const kind = classify(p.name, p.file)
      if (!kind) continue
      const s: Session = {
        id: e.seq,
        ...kind,
        name: p.name,
        ...(p.ticket.includes('/') ? { ticket: p.ticket } : {}),
        build: p.build,
        ...(p.pass === undefined ? {} : { pass: p.pass }),
        startedAt: e.at,
        state: 'lost',
        ...(p.file ? { file: p.file } : {}),
      }
      const q = open.get(key)
      if (q) q.push(s)
      else open.set(key, [s])
      out.push(s)
      continue
    }
    let s = open.get(key)?.shift()
    // The end holds the transcript, which says more about a step author than its name does.
    const kind = classify(p.name, p.file)
    if (!kind) continue
    if (!s) {
      s = {
        id: e.seq,
        ...kind,
        name: p.name,
        ...(p.ticket.includes('/') ? { ticket: p.ticket } : {}),
        build: p.build,
        ...(p.pass === undefined ? {} : { pass: p.pass }),
        state: 'ok',
      }
      if (p.ms !== undefined) s.startedAt = new Date(Date.parse(e.at) - p.ms).toISOString()
      out.push(s)
    }
    Object.assign(s, kind, {
      endedAt: e.at,
      ms: p.ms,
      result: p.result,
      state: p.result === 'ok' ? 'ok' : p.result === 'stopped' ? 'stopped' : 'error',
    } satisfies Partial<Session>)
    if (p.costUsd !== undefined) s.costUsd = p.costUsd
    if (p.turns !== undefined) s.turns = p.turns
    if (p.error) s.error = p.error
    if (p.file) s.file = p.file
  }
  for (const s of out) {
    const model = s.file && input.models?.get(s.file)
    if (model) s.model = model
    if (s.endedAt) continue
    const since = s.build.includes('@') ? plan?.startedAt : run?.startedAt
    if (since !== undefined && s.startedAt! >= since) {
      s.state = 'run'
      s.ms = msBetween(s.startedAt!, input.now)
    }
  }
  return out
}

export function factsOf(sessions: Session[]): Facts {
  if (!sessions.length) return { sessions: 0, models: [] }
  const starts = sessions.flatMap((s) => s.startedAt ?? []).sort()
  const ends = sessions.flatMap((s) => s.endedAt ?? []).sort()
  const costs = sessions.filter((s) => s.costUsd !== undefined)
  const times = sessions.filter((s) => s.ms !== undefined)
  const running = sessions.some((s) => s.state === 'run')
  return {
    ...(starts.length ? { start: starts[0] } : {}),
    ...(ends.length && !running ? { end: ends.at(-1) } : {}),
    ...(times.length ? { ms: times.reduce((a, s) => a + s.ms!, 0) } : {}),
    sessions: sessions.length,
    ...(costs.length ? { cost: costs.reduce((a, s) => a + s.costUsd!, 0) } : {}),
    models: [...new Set(sessions.flatMap((s) => s.model ?? []))].sort(),
  }
}

/** The facts of a program step from the times of its runs. */
function programFacts(list: Array<{ at: string; ms?: number }>): Facts {
  if (!list.length) return { sessions: 0, models: [] }
  const starts = list.map((x) => (x.ms === undefined ? x.at : new Date(Date.parse(x.at) - x.ms).toISOString())).sort()
  const timed = list.filter((x) => x.ms !== undefined)
  return {
    start: starts[0],
    end: list
      .map((x) => x.at)
      .sort()
      .at(-1),
    ...(timed.length ? { ms: timed.reduce((a, x) => a + x.ms!, 0) } : {}),
    sessions: 0,
    models: [],
  }
}

/** The facts of a whole stage: the span of its steps and their sums. */
export function sumFacts(list: Facts[]): Facts {
  const starts = list.flatMap((f) => f.start ?? []).sort()
  const running = list.some((f) => f.start && !f.end)
  const ends = list.flatMap((f) => f.end ?? []).sort()
  const times = list.filter((f) => f.ms !== undefined)
  const costs = list.filter((f) => f.cost !== undefined)
  return {
    ...(starts.length ? { start: starts[0] } : {}),
    ...(ends.length && !running ? { end: ends.at(-1) } : {}),
    ...(times.length ? { ms: times.reduce((a, f) => a + f.ms!, 0) } : {}),
    sessions: list.reduce((a, f) => a + f.sessions, 0),
    ...(costs.length ? { cost: costs.reduce((a, f) => a + f.cost!, 0) } : {}),
    models: [...new Set(list.flatMap((f) => f.models))].sort(),
  }
}

// ---------- the rows of the other records ----------

export type TicketRow = {
  id: string
  title: string
  column: string
  /** `parked`: a person must act. `waits`: a blocker is not done yet. */
  standing: 'merged' | 'building' | 'merging' | 'parked' | 'waits' | 'ready' | 'archived'
  passes: number
  costUsd: number
  followUpOf?: string
  filedAt?: string
  reason?: string
}

export function standingOf(t: Ticket): TicketRow['standing'] {
  if (t.archived) return 'archived'
  if (t.column === 'done') return 'merged'
  if (t.column === 'blocked') return t.heldBy || !t.openBlockers.length ? 'parked' : 'waits'
  return t.column
}

export type MergeRow = {
  id: number
  at: string
  ticket: string
  green: boolean
  ms?: number
  commit?: string
  cmd?: string
  code?: number
  detail?: string
  branch?: string
  conflict?: boolean
}

export type FullRow = BoardEventMap['run.full-suite'] & { id: number; at: string; running?: true }

export type NoteRow = {
  id: number
  at: string
  type: 'note' | 'ticket' | 'closed'
  key: string
  text: string
  why?: string
  ticket?: string
}

export type DecisionRow = AgentDecision & { card?: string; noCard?: string }

/** How the result of a step in one pass differs from its last result before that pass. */
export type Change = 'new-red' | 'fixed' | 'still-red' | 'not-run'

/** A step in one pass. `rewritten`: its text is not the text of its last result, so a change of
 *  the result is not progress of the product. */
export type PassStep = { state: EvidenceState; change?: Change; rewritten?: true }

/** For each step, one entry for each pass, oldest first. Null: the pass does not hold the step. */
export type PassHistory = Record<string, Array<PassStep | null>>

/** One full pass of the held-out steps. */
export type PassRow = {
  label: string
  n: number
  startedAt: string
  endedAt?: string
  counts: Record<EvidenceState, number>
  total: number
  state: State
  /** The changes against the passes before. Unset on the first pass. */
  since?: { fixed: number; fixedByText: number; newRed: number; stillRed: number; rewritten: number }
}

export type FollowUpKind = 'final' | 'redmain' | 'flaky' | 'slow' | 'gap' | 'person'

/** Which loop step filed a ticket, or undefined for a planned one. */
export function followUpKind(t: Ticket): FollowUpKind | undefined {
  if (t.monitor?.startsWith('flaky')) return 'flaky'
  if (t.redMain || t.monitor?.startsWith('red-main')) return 'redmain'
  if (t.monitor) return 'slow'
  if (t.rework) return 'person'
  if (t.followUpOf) return t.steps?.length ? 'final' : 'gap'
  return undefined
}

/** Every record of the run that is not a session, read once from the board log. */
function records(input: RunInput) {
  const tickets = [...input.board.tickets.values()].filter((t) => t.run === input.run)
  const live = tickets.filter((t) => !t.archived)
  const ids = new Set(tickets.map((t) => t.id))
  const filed = new Map<string, string>()
  const merges: MergeRow[] = []
  const fulls: FullRow[] = []
  let suiteStarted: { id: number; at: string; ticket: string; commit: string } | undefined
  const notes: NoteRow[] = []
  const followups: Array<{ ticket: string; at: string; why: string; class: string }> = []
  const judged: Array<BoardEventMap['ticket.step-judged'] & { at: string }> = []
  const heldout: Array<BoardEventMap['ticket.heldout'] & { at: string }> = []
  const checksAt: string[] = []
  let starts = 0
  let planStarted: string | undefined
  let planEnded: string | undefined
  let digestAt: string | undefined
  const gates: Record<string, { waiting?: string; passed?: string }> = {}
  for (const e of input.boardEvents) {
    const p = e.payload as { id?: string; run?: string }
    if (e.type.startsWith('ticket.') ? !ids.has(p.id!) : p.run !== input.run) continue
    if (e.type === 'ticket.planned') filed.set(p.id!, e.at)
    else if (e.type === 'ticket.merge') {
      const m = e.payload as BoardEventMap['ticket.merge']
      const { id, commit, cmd, code, detail, branch, conflict } = m
      merges.push({
        id: e.seq,
        at: e.at,
        ticket: id,
        green: m.green,
        ...(commit ? { commit } : {}),
        ...(cmd ? { cmd } : {}),
        ...(code === undefined ? {} : { code }),
        ...(detail ? { detail } : {}),
        ...(branch ? { branch } : {}),
        ...(conflict ? { conflict } : {}),
      })
    } else if (e.type === 'run.full-suite') {
      fulls.push({ ...(e.payload as BoardEventMap['run.full-suite']), id: e.seq, at: e.at })
      suiteStarted = undefined
    } else if (e.type === 'run.full-suite.started') {
      suiteStarted = { id: e.seq, at: e.at, ...(e.payload as { ticket: string; commit: string }) }
    } else if (e.type === 'run.monitor') {
      const n = e.payload as BoardEventMap['run.monitor']
      notes.push({ id: e.seq, at: e.at, type: 'note', key: n.key, text: n.text })
    } else if (e.type === 'run.judged') {
      const n = e.payload as BoardEventMap['run.judged']
      notes.push({
        id: e.seq,
        at: e.at,
        type: n.ticket ? 'ticket' : 'closed',
        key: n.key,
        text: n.judged?.title ?? n.why,
        why: n.why,
        ...(n.ticket ? { ticket: n.ticket } : {}),
      })
    } else if (e.type === 'ticket.followup') {
      const f = e.payload as BoardEventMap['ticket.followup']
      followups.push({ ticket: f.id, at: e.at, why: f.why, class: f.class })
    } else if (e.type === 'ticket.step-judged') judged.push({ ...(e.payload as BoardEventMap['ticket.step-judged']), at: e.at })
    else if (e.type === 'ticket.heldout') heldout.push({ ...(e.payload as BoardEventMap['ticket.heldout']), at: e.at })
    else if (e.type === 'run.started') {
      starts++
      suiteStarted = undefined
    } else if (e.type === 'plan.started') {
      planStarted = e.at
      planEnded = undefined
      checksAt.length = 0
    } else if (e.type === 'plan.step' && (e.payload as BoardEventMap['plan.step']).step === 'checks') checksAt.push(e.at)
    else if (e.type === 'plan.ended') planEnded = e.at
    else if (e.type === 'run.digest') digestAt = e.at
    else if (e.type === 'gate.waiting' || e.type === 'gate.passed') {
      const g = (e.payload as BoardEventMap['gate.waiting']).gate
      gates[g] = { ...gates[g], [e.type === 'gate.waiting' ? 'waiting' : 'passed']: e.at }
    }
  }
  // The pipeline log holds the time each merge try took.
  const mergeSteps: Array<{ ticket: string; at: number; ms: number }> = []
  for (const e of input.events) {
    if (e.type !== 'step.ended') continue
    const p = e.payload as BuildStepEnded
    if (p.step === 'merge' && ofRun(input.run, p.ticket)) mergeSteps.push({ ticket: p.ticket, at: Date.parse(e.at), ms: p.ms })
  }
  for (const m of merges) {
    const at = Date.parse(m.at)
    const near = mergeSteps
      .filter((s) => s.ticket === m.ticket && Math.abs(s.at - at) < 60_000)
      .sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0]
    if (near) m.ms = near.ms
  }
  if (suiteStarted && runAlive(input))
    fulls.push({
      run: input.run,
      ticket: suiteStarted.ticket,
      commit: suiteStarted.commit,
      ms: msBetween(suiteStarted.at, input.now),
      failed: [],
      id: suiteStarted.id,
      at: suiteStarted.at,
      running: true,
    })
  const decisions: DecisionRow[] = tickets
    .flatMap((t) => t.decisions ?? [])
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
  const filedBy = (kind: FollowUpKind) => tickets.filter((t) => followUpKind(t) === kind)
  return {
    tickets,
    live,
    filed,
    merges,
    fulls,
    notes,
    followups,
    judged,
    heldout,
    checksAt,
    starts,
    planStarted,
    planEnded,
    digestAt,
    gates,
    decisions,
    filedBy,
  }
}

type Records = ReturnType<typeof records>

const rowOf = (r: Records, t: Ticket): TicketRow => ({
  id: t.id,
  title: t.title,
  column: t.column,
  standing: standingOf(t),
  passes: t.passes,
  costUsd: t.costUsd,
  ...(t.followUpOf ? { followUpOf: t.followUpOf } : {}),
  ...(r.filed.has(t.id) ? { filedAt: r.filed.get(t.id) } : {}),
  ...(t.reason ? { reason: t.reason } : {}),
})

/** #val-heldout-final-sort: the judge runs the steps it rewrote again, and writes wrong tests
 *  again (#val-heldout-judge-wrong-test), each in an evidence folder of their own. Those are
 *  parts of the same pass, not more passes: each such step takes the place of its earlier
 *  result, and names its folder. */
const PARTS = ['-judged', '-repair']

function withJudged(indexes: EvidenceIndex[]): EvidenceIndex[] {
  const byLabel = new Map(indexes.map((ix) => [ix.label, ix]))
  const partOfAnother = (ix: EvidenceIndex) => PARTS.some((p) => ix.label.endsWith(p) && byLabel.has(ix.label.slice(0, -p.length)))
  return indexes
    .filter((ix) => !partOfAnother(ix))
    .map((ix) =>
      PARTS.reduce((whole, part) => {
        const again = byLabel.get(`${ix.label}${part}`)
        if (!again) return whole
        const next = new Map(again.steps.map((s) => [s.id, { ...s, label: again.label }]))
        const { endedAt: first, ...rest } = whole
        const endedAt = first && again.endedAt
        return { ...rest, ...(endedAt ? { endedAt } : {}), steps: whole.steps.map((s) => next.get(s.id) ?? s) }
      }, ix),
    )
}

/** The full passes of the held-out steps, from their evidence folders oldest first. A pass that
 *  ran nothing is not one: every step is not run, or a later pass started before any result. */
export function passesOf(indexes: EvidenceIndex[]): EvidenceIndex[] {
  const ran = withJudged(indexes).filter((ix) => !ix.steps.length || ix.steps.some((s) => s.state !== 'not-run'))
  const gave = (ix: EvidenceIndex) => !ix.steps.length || ix.steps.some((s) => s.state === 'pass' || s.state === 'fail')
  return ran.filter((ix, i) => i === ran.length - 1 || gave(ix))
}

export function passHistory(passes: EvidenceIndex[]): PassHistory {
  const out: PassHistory = {}
  const last = new Map<string, { state?: 'pass' | 'fail'; text: string }>()
  passes.forEach((ix, n) => {
    for (const s of ix.steps) {
      const before = last.get(s.id)
      const change: Change | undefined = !n
        ? undefined
        : s.state === 'fail'
          ? before?.state === 'fail'
            ? 'still-red'
            : 'new-red'
          : s.state === 'pass' && before?.state === 'fail'
            ? 'fixed'
            : s.state === 'not-run'
              ? 'not-run'
              : undefined
      out[s.id] ??= passes.map(() => null)
      out[s.id]![n] = { state: s.state, ...(change ? { change } : {}), ...(before && before.text !== s.text ? { rewritten: true } : {}) }
      // The text that a later pass compares with is the text of the last result.
      if (s.state === 'pass' || s.state === 'fail') last.set(s.id, { state: s.state, text: s.text })
      else if (!before) last.set(s.id, { text: s.text })
    }
  })
  return out
}

/** The counts of each pass, and how it differs from the passes before. Only the newest pass can
 *  still run: an older one with no end stopped. */
export function passRows(passes: EvidenceIndex[], alive: boolean): PassRow[] {
  const history = Object.values(passHistory(passes))
  return passes.map((ix, i) => {
    const counts: Record<EvidenceState, number> = { waiting: 0, running: 0, pass: 0, fail: 0, 'not-run': 0 }
    for (const s of ix.steps) counts[s.state]++
    const here = history.flatMap((h) => h[i] ?? [])
    const count = (is: (s: PassStep) => unknown) => here.filter(is).length
    const running = alive && i === passes.length - 1
    return {
      label: ix.label,
      n: i + 1,
      startedAt: ix.startedAt,
      ...(ix.endedAt ? { endedAt: ix.endedAt } : {}),
      counts,
      total: ix.steps.length,
      state: ix.endedAt ? (counts.fail ? 'fail' : 'done') : running ? 'run' : 'fail',
      ...(i
        ? {
            since: {
              fixed: count((s) => s.change === 'fixed'),
              fixedByText: count((s) => s.change === 'fixed' && s.rewritten),
              newRed: count((s) => s.change === 'new-red'),
              stillRed: count((s) => s.change === 'still-red'),
              rewritten: count((s) => s.rewritten),
            },
          }
        : {}),
    }
  })
}

// ---------- the map ----------

const ORDER: State[] = ['run', 'you', 'fail']

/** The state of a stage from its steps: what needs a look wins, then what is left to do. */
export function stageState(states: State[]): State {
  const loud = ORDER.find((s) => states.includes(s))
  if (loud) return loud
  const real = states.filter((s) => s !== 'none' && s !== 'new')
  if (!real.length) return states.includes('new') ? 'new' : 'none'
  if (real.every((s) => s === 'done')) return 'done'
  return real.includes('done') || real.includes('wait') ? 'wait' : 'idle'
}

const nf = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const many = (n: number, one: string, more = `${one}s`) => `${nf(n)} ${n === 1 ? one : more}`

/** The state of a step that agents do: running, failed when its last session failed, done. */
function agentState(list: Session[], else_: State = 'idle'): State {
  if (list.some((s) => s.state === 'run')) return 'run'
  if (!list.length) return else_
  const last = list.at(-1)!
  return last.state === 'ok' ? 'done' : 'fail'
}

export function foldRunView(input: RunInput): RunView {
  const r = records(input)
  const sessions = foldSessions(input)
  const by = new Map<StepId, Session[]>()
  for (const s of sessions) {
    const q = by.get(s.step)
    if (q) q.push(s)
    else by.set(s.step, [s])
  }
  const of = (id: StepId) => by.get(id) ?? []
  const run = runAlive(input)
  const plan = planAlive(input)
  const recorded = input.board.plans.get(input.run)
  const last = input.evidence.at(-1)
  const lastRow = passRows(input.evidence, !!run).at(-1)
  const reds = lastRow?.counts.fail ?? 0
  const gate = input.board.runs.get(input.run)?.gates
  const g2 = gate?.G2
  const g2Passed = !!g2?.passed && (!g2.waiting || g2.passed === g2.waiting)

  const view = {} as Record<StepId, Omit<StepView, 'id' | 'name' | 'kind' | 'about'>>
  const set = (id: StepId, state: State, short: string, result: string, facts: Facts = factsOf(of(id))) => {
    view[id] = { state, short, result, facts }
  }

  // Plan.
  const planned = recorded?.planned.length || r.live.filter((t) => !followUpKind(t)).length
  const noPlan: State = recorded?.startedAt ? (recorded.live ? 'idle' : 'none') : 'none'
  const written = (id: StepId, result: string) =>
    set(id, agentState(of(id), noPlan), of(id).length ? many(of(id).length, 'session') : 'no record', of(id).length ? result : '')
  written('plan.spec', '1 spec')
  written('plan.outline', many(planned, 'ticket'))
  set(
    'plan.bodies',
    agentState(of('plan.bodies'), noPlan),
    of('plan.bodies').length ? many(of('plan.bodies').length, 'writer') : 'no record',
    of('plan.bodies').length ? many(planned, 'ticket text') : '',
  )
  set(
    'plan.review',
    agentState(of('plan.review'), noPlan),
    of('plan.review').length ? many(of('plan.review').length, 'review') : 'no record',
    of('plan.review').length ? many(of('plan.review').length, 'review') : '',
  )
  const checksState: State =
    plan && recorded?.step === 'checks'
      ? 'run'
      : recorded?.result === 'ok'
        ? 'done'
        : recorded?.result
          ? 'fail'
          : recorded?.live
            ? 'idle'
            : 'none'
  const checksFacts: Facts = r.checksAt.length
    ? {
        start: r.checksAt.at(-1),
        ...(r.planEnded ? { end: r.planEnded, ms: msBetween(r.checksAt.at(-1)!, r.planEnded) } : {}),
        sessions: 0,
        models: [],
      }
    : { sessions: 0, models: [] }
  set('plan.checks', checksState, many(planned, 'ticket'), many(planned, 'ticket'), checksFacts)
  set('plan.cards', input.planCards.length ? 'done' : 'none', many(input.planCards.length, 'card'), many(input.planCards.length, 'card'))
  const g1 = gate?.G1
  set(
    'plan.g1',
    g1?.passed ? 'done' : g1?.waiting ? 'you' : 'none',
    g1?.passed ? 'passed' : g1?.waiting ? 'waits for you' : 'not used',
    '',
    gateFacts(r, 'G1'),
  )

  // Build + Merge.
  const merged = r.live.filter((t) => t.column === 'done').length
  const parked = r.live.filter((t) => standingOf(t) === 'parked')
  const building = r.live.filter((t) => t.column === 'building')
  const ticketState: State =
    building.some((t) => t.live) && run
      ? 'run'
      : parked.length
        ? 'you'
        : !r.live.length
          ? 'idle'
          : merged === r.live.length
            ? 'done'
            : 'wait'
  set(
    'build.tickets',
    ticketState,
    `${nf(merged)}/${nf(r.live.length)}`,
    `${nf(merged)} merged${parked.length ? `, ${nf(parked.length)} parked` : ''}`,
  )
  set(
    'build.overseer',
    agentState(of('build.overseer')) === 'run' ? 'run' : of('build.overseer').length ? 'done' : 'idle',
    many(of('build.overseer').length, 'call'),
    many(of('build.overseer').length, 'call'),
  )
  const merging = r.live.some((t) => t.column === 'merging') && !!run
  set(
    'build.merge',
    merging ? 'run' : r.merges.length ? 'done' : 'idle',
    many(r.merges.length, 'try', 'tries'),
    many(r.merges.length, 'try', 'tries'),
    programFacts(r.merges),
  )
  const full = r.fulls.at(-1)
  set(
    'build.full',
    full?.running ? 'run' : !full ? 'idle' : full.failed.length || full.error ? 'fail' : 'done',
    many(r.fulls.length, 'run'),
    many(r.fulls.length, 'run'),
    programFacts(r.fulls.filter((f) => !f.running)),
  )
  const told = r.notes.filter((n) => n.type === 'note')
  set(
    'build.monitor',
    of('build.monitor').some((s) => s.state === 'run') ? 'run' : told.length && !g2Passed ? 'you' : r.notes.length ? 'done' : 'idle',
    many(told.length, 'note'),
    `${many(told.length, 'note')}, ${many(r.notes.filter((n) => n.type === 'ticket').length, 'ticket')}`,
  )

  // Final held-out run.
  const ran = lastRow ? lastRow.total - lastRow.counts.waiting - lastRow.counts.running : 0
  const inRun = (list: Session[]) => (last ? list.filter((s) => (s.startedAt ?? '') >= last.startedAt) : [])
  set(
    'val.freshen',
    agentState(of('val.freshen'), 'none'),
    of('val.freshen').length ? many(of('val.freshen').length, 'session') : 'no rewrite',
    of('val.freshen').length ? many(of('val.freshen').length, 'step rewrite') : '',
  )
  set(
    'val.bind',
    agentState(of('val.bind'), last ? 'none' : 'idle'),
    of('val.bind').length ? many(of('val.bind').length, 'session') : last ? 'none needed' : 'not started',
    of('val.bind').length ? many(of('val.bind').length, 'session') : '',
  )
  set(
    'val.run',
    lastRow?.state ?? 'idle',
    lastRow ? `${nf(ran)}/${nf(lastRow.total)}` : 'not started',
    lastRow ? `${nf(ran)} of ${nf(lastRow.total)} ran, ${nf(reds)} red` : '',
    last
      ? {
          start: last.startedAt,
          ...(last.endedAt ? { end: last.endedAt } : {}),
          ...(last.endedAt || run ? { ms: msBetween(last.startedAt, last.endedAt ?? input.now) } : {}),
          sessions: 0,
          models: [],
        }
      : { sessions: 0, models: [] },
  )
  set(
    'val.rebind',
    agentState(of('val.rebind'), last ? 'none' : 'idle'),
    of('val.rebind').length ? many(of('val.rebind').length, 'session') : 'none',
    of('val.rebind').length ? many(of('val.rebind').length, 'session') : '',
  )

  // Validator.
  const nothingRed: State = lastRow?.endedAt && !reds ? 'none' : 'idle'
  const groups = r.heldout.flatMap((h) => h.groups ?? [])
  for (const id of ['judge.judge', 'judge.causes'] as const) {
    const list = of(id)
    const current = inRun(list)
    const state: State = list.some((s) => s.state === 'run')
      ? 'run'
      : current.length
        ? agentState(current)
        : lastRow && !lastRow.endedAt && run
          ? 'wait'
          : reds
            ? 'idle'
            : list.length
              ? 'done'
              : nothingRed
    const short = list.length ? many(list.length, 'session') : reds ? `${nf(reds)} to judge` : 'nothing red'
    set(id, state, short, id === 'judge.causes' ? (groups.length ? many(groups.length, 'group') : '') : list.length ? short : '')
  }

  // Follow-up loop.
  const loop = (id: StepId, kind: FollowUpKind, extra: Array<{ at: string }> = []) => {
    const list = r.filedBy(kind).filter((t) => !t.archived)
    const state: State = list.some((t) => t.live && t.column === 'building')
      ? 'run'
      : list.some((t) => standingOf(t) === 'parked')
        ? 'you'
        : list.some((t) => t.column !== 'done')
          ? 'wait'
          : list.length || extra.length
            ? 'done'
            : 'none'
    const n = list.length + extra.length
    set(
      id,
      state,
      nf(n),
      many(n, 'ticket'),
      programFacts([...list.flatMap((t) => (r.filed.has(t.id) ? [{ at: r.filed.get(t.id)! }] : [])), ...extra]),
    )
  }
  loop('loop.final', 'final')
  loop('loop.redmain', 'redmain')
  loop('loop.flaky', 'flaky')
  loop('loop.slow', 'slow')
  loop('loop.gap', 'gap')
  loop('loop.person', 'person', r.followups)
  const parkedFollowUps = parked.filter((t) => followUpKind(t) === 'final')
  set(
    'loop.diagnose',
    agentState(of('loop.diagnose'), parkedFollowUps.length ? 'wait' : 'none'),
    of('loop.diagnose').length
      ? many(of('loop.diagnose').length, 'session')
      : parkedFollowUps.length
        ? `${parkedFollowUps.length} parked`
        : '0',
    of('loop.diagnose').length ? many(of('loop.diagnose').length, 'session') : '',
  )

  // Decision review.
  const decisions = r.decisions.length
  set(
    'end.collect',
    decisions ? 'done' : run ? 'idle' : 'none',
    nf(decisions),
    many(decisions, 'decision'),
    decisions ? { start: r.decisions.at(-1)!.at, end: r.decisions[0]!.at, sessions: 0, models: [] } : { sessions: 0, models: [] },
  )
  const reviewState = agentState(of('end.review'), decisions ? 'idle' : 'none')
  set(
    'end.review',
    reviewState,
    of('end.review').length ? many(of('end.review').length, 'session') : decisions ? 'not started' : 'nothing',
    of('end.review').length ? many(r.decisions.filter((d) => d.card).length, 'decision') + ' on a card' : '',
  )
  const digest = input.board.runs.get(input.run)?.digest
  set(
    'end.digest',
    digest && !run ? 'done' : 'idle',
    digest && !run ? 'written' : 'not written',
    digest ? '1 digest' : '',
    r.digestAt ? { start: r.digestAt, end: r.digestAt, sessions: 0, models: [] } : { sessions: 0, models: [] },
  )

  // Gates.
  set(
    'end.g2',
    g2Passed ? 'done' : g2?.waiting ? 'you' : 'wait',
    g2Passed ? 'passed' : g2?.waiting ? 'waits for you' : 'not yet',
    '',
    gateFacts(r, 'G2'),
  )
  set('end.g3', 'new', 'not built', '', { sessions: 0, models: [] })

  const steps = {} as Record<StepId, StepView>
  const stages: StageView[] = STAGES.map((stage) => {
    for (const def of stage.steps) steps[def.id] = { ...def, ...view[def.id]! }
    const mine = stage.steps.map((s) => steps[s.id]!)
    const filed = r.live.filter((t) => followUpKind(t)).length
    const note: Record<string, string> = {
      plan: many(planned, 'ticket'),
      build: `${nf(merged)} of ${nf(r.live.length)} merged`,
      val: many(input.evidence.length, 'pass', 'passes'),
      judge: reds ? `${nf(reds)} red` : 'nothing red',
      loop: `${many(filed, 'ticket')} filed`,
      end: many(decisions, 'decision'),
      gates: 'a person decides',
    }
    return {
      id: stage.id,
      name: stage.name,
      about: stage.about,
      state: stageState(mine.map((s) => s.state)),
      note: note[stage.id]!,
      facts: sumFacts(mine.map((s) => s.facts)),
    }
  })

  return {
    run: input.run,
    ...(input.board.runs.get(input.run)?.tier ? { tier: input.board.runs.get(input.run)!.tier } : {}),
    starts: r.starts,
    live: !!(run || plan),
    takenAt: input.now,
    cost: sessions.reduce((a, s) => a + (s.costUsd ?? 0), 0),
    sessions: sessions.length,
    stages,
    steps,
    now: nowItems(input, r, sessions, lastRow),
    waits: waitItems(input, r, g2Passed),
  }
}

function gateFacts(r: Records, gate: string): Facts {
  const g = r.gates[gate]
  return {
    ...(g?.waiting ? { start: g.waiting } : {}),
    ...(g?.passed ? { end: g.passed } : {}),
    sessions: 0,
    models: [],
  }
}

function nowItems(input: RunInput, r: Records, sessions: Session[], lastPass: PassRow | undefined): Item[] {
  const out: Item[] = []
  const running = sessions.filter((s) => s.state === 'run')
  const builders = [...new Set(r.live.filter((t) => t.column === 'building' && t.live).map((t) => t.id))]
  if (builders.length && runAlive(input))
    out.push({ state: 'run', title: `${many(builders.length, 'ticket')} building`, sub: builders.join(', '), step: 'build.tickets' })
  const full = r.fulls.at(-1)
  if (full?.running) out.push({ state: 'run', title: 'Full test run', sub: `after ${full.ticket}`, step: 'build.full' })
  if (lastPass?.state === 'run')
    out.push({
      state: 'run',
      title: `Final held-out run, pass ${lastPass.n}`,
      sub: `${nf(lastPass.total - lastPass.counts.waiting - lastPass.counts.running)} of ${nf(lastPass.total)} steps ran, ${nf(lastPass.counts.fail)} red`,
      step: 'val.run',
    })
  const others = new Map<StepId, Session[]>()
  for (const s of running) {
    if (s.step === 'build.tickets') continue
    others.set(s.step, [...(others.get(s.step) ?? []), s])
  }
  const name = new Map(STAGES.flatMap((g) => g.steps.map((s) => [s.id, s.name] as const)))
  for (const [id, list] of others)
    out.push({ state: 'run', title: name.get(id)!, sub: `${many(list.length, 'session')} running`, step: id })
  return out
}

function waitItems(input: RunInput, r: Records, g2Passed: boolean): Item[] {
  const out: Item[] = []
  const g2 = input.board.runs.get(input.run)?.gates.G2
  if (g2?.waiting && !g2Passed) out.push({ state: 'you', title: 'G2 waits for you', sub: g2.reason ?? 'approve the build', step: 'end.g2' })
  for (const t of r.live.filter((t) => standingOf(t) === 'parked'))
    out.push({ state: 'you', title: `${t.id} is parked`, sub: t.title, ticket: t.id })
  const open = r.decisions.filter((d) => d.blocking && !d.card && d.superseded === undefined)
  if (open.length) out.push({ state: 'you', title: many(open.length, 'question') + ' for you', sub: open[0]!.rule, step: 'end.collect' })
  const told = r.notes.filter((n) => n.type === 'note')
  if (told.length && !g2Passed)
    out.push({ state: 'you', title: many(told.length, 'note') + ' of the run monitor', sub: told.at(-1)!.text, step: 'build.monitor' })
  return out
}

// ---------- one step ----------

export type StepDetail = {
  step: StepId
  sessions?: Session[]
  tickets?: TicketRow[]
  report?: string
  cards?: PlanCard[]
  merges?: MergeRow[]
  fulls?: FullRow[]
  notes?: NoteRow[]
  decisions?: DecisionRow[]
  passes?: PassRow[]
  judged?: Array<BoardEventMap['ticket.step-judged'] & { at: string }>
  groups?: Array<NonNullable<BoardEventMap['ticket.heldout']['groups']>[number] & { at: string }>
  followups?: Array<{ ticket: string; at: string; why: string; class: string }>
  digest?: string
  gate?: { waiting?: string; passed?: string; reason?: string }
  counts?: { red: number; parked: number; notes: number; open: number }
}

export function stepDetail(input: RunInput, id: StepId): StepDetail {
  const r = records(input)
  const sessions = () => foldSessions(input).filter((s) => s.step === id)
  const out: StepDetail = { step: id }
  const kinds: Partial<Record<StepId, FollowUpKind>> = {
    'loop.final': 'final',
    'loop.redmain': 'redmain',
    'loop.flaky': 'flaky',
    'loop.slow': 'slow',
    'loop.gap': 'gap',
    'loop.person': 'person',
  }
  const last = input.evidence.at(-1)
  const counts = () => ({
    red: last ? last.steps.filter((s) => s.state === 'fail').length : 0,
    parked: r.live.filter((t) => standingOf(t) === 'parked').length,
    notes: r.notes.filter((n) => n.type === 'note').length,
    open: r.decisions.filter((d) => !d.card).length,
  })
  const agent = STAGES.flatMap((g) => [...g.steps]).find((s) => s.id === id)?.kind === 'agent'
  if (agent && id !== 'build.tickets') out.sessions = sessions()
  // A ticket's cost is the sum of its sessions, the same sum the map and the ticket drawer show.
  let spent: Map<string, number> | undefined
  const row = (t: Ticket): TicketRow => {
    if (!spent) {
      spent = new Map()
      for (const s of foldSessions(input)) if (s.ticket) spent.set(s.ticket, (spent.get(s.ticket) ?? 0) + (s.costUsd ?? 0))
    }
    return { ...rowOf(r, t), costUsd: spent.get(t.id) ?? 0 }
  }
  if (kinds[id]) out.tickets = r.filedBy(kinds[id]!).map(row)
  if (id === 'loop.person') out.followups = r.followups
  if (id === 'loop.diagnose') out.tickets = r.live.filter((t) => followUpKind(t) === 'final' && standingOf(t) === 'parked').map(row)
  if (id === 'plan.checks') {
    const plan = input.board.plans.get(input.run)
    const ids = new Set(plan?.planned ?? [])
    out.tickets = r.tickets.filter((t) => (ids.size ? ids.has(t.id) : !followUpKind(t))).map(row)
    if (plan?.detail) out.report = plan.detail
  }
  if (id === 'plan.cards') out.cards = input.planCards
  if (id === 'build.merge') out.merges = [...r.merges].reverse()
  if (id === 'build.full') out.fulls = [...r.fulls].reverse()
  if (id === 'build.monitor') out.notes = [...r.notes].reverse()
  if (id === 'val.run') out.passes = passRows(input.evidence, !!runAlive(input))
  if (id === 'judge.judge') out.judged = [...r.judged].reverse()
  if (id === 'judge.causes') out.groups = r.heldout.flatMap((h) => (h.groups ?? []).map((g) => ({ ...g, at: h.at }))).reverse()
  if (id === 'end.collect' || id === 'end.review') out.decisions = r.decisions
  if (id === 'end.digest' || id === 'end.g2') {
    out.counts = counts()
    const digest = input.board.runs.get(input.run)?.digest
    if (digest) out.digest = digest.text
  }
  if (id === 'end.g2') out.gate = input.board.runs.get(input.run)?.gates.G2 ?? {}
  return out
}

/** Every run the board knows: each planned subtree, and each run that has tickets. */
export function runsOf(board: Board): string[] {
  return [...new Set([...board.plans.keys(), ...[...board.tickets.values()].map((t) => t.run)])]
}
