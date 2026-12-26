/**
 * One ticket's builds as the full view draws them: attempts, each with its passes, each pass
 * with the boxes of its stages — #ui-board-pipeline. Pure: the caller reads the pipeline log
 * (#ms-store) and hands the events of one ticket. Nothing here invents a fact. A detail the log
 * does not hold is left out of the box, and the view says "not recorded".
 *
 * A pass is the builder session and the steps that judge it: checks, the grader, the reviewers.
 * A step that never started because an earlier one was red has no events, so its box is `idle`.
 * The columns of a pass come from the times of its steps (pipeline-layout.ts), not from a fixed
 * list: steps that ran together share a column.
 */
import type { PipelineEvent, BuildStepEnded } from './pipeline.ts'
import { columnTitle, layoutColumns, type Interval, type StepKind } from './pipeline-layout.ts'
import { GRADE_PASS, isStaticCheck, REVIEW_AREAS } from './rubric.ts'

export type BoxState = 'pass' | 'fail' | 'run' | 'idle' | 'wait'

/** What a red box says about itself: which gate it belongs to, what was wrong, and the cause
 *  the next pass named for the failure (#ms-fail-cause). `cause` is unset when no later pass
 *  named one. */
export type BoxFail = { gate: string; why: string; cause?: { cause: string; why: string } }

type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number }

export type BoxDetail =
  | {
      kind: 'impl'
      result?: string
      costUsd?: number
      tokens?: Tokens
      turns?: number
      responses?: number
      subagents?: number
      error?: string
      commit?: string
      decision?: string
      causeOfLast?: { cause: string; why: string }
      transcript?: string
    }
  | { kind: 'check'; cmd: string; code?: number; outputFile?: string; flaky?: boolean; infra?: string; rerun?: boolean }
  | { kind: 'grader'; gate: number; lines: GradeRow[] | null; error?: string; costUsd?: number }
  | { kind: 'review'; area: string; findings: FindingRow[] | null; error?: string; costUsd?: number }
  | { kind: 'heldout'; steps: OwnStepRow[] }

/** One held-out step of the ticket as its run recorded it: `out` says why it left the gate. */
export type OwnStepRow = { id: string; result: string; proven?: boolean; out?: string; flaky?: boolean }

export type GradeRow = { card: string; score: number; gap: string; person?: boolean; regression?: boolean; missing?: boolean }
export type FindingRow = { severity: string; file?: string; line?: number; impact: string; fix?: string; area?: string }

export type Box = {
  key: string
  kind: StepKind
  label: string
  state: BoxState
  /** The step's wall time. Unset while it runs, or when it never ran. */
  ms?: number
  /** When a running step started: the view counts up from it. */
  startedAt?: string
  fail?: BoxFail
  /** Said when the state is a best reading of an incomplete record. */
  note?: string
  detail?: BoxDetail
}

export type PassView = {
  pass: number
  /** The pass's columns, left to right: a title from the kinds of step in it, and the keys of its boxes. */
  columns: { title: string; keys: string[] }[]
  startedAt?: string
  /** The pass's wall time. Unset until the pass ends. */
  ms?: number
  /** Null while the pass runs, or when its record never came. */
  green: boolean | null
  costUsd: number
  commit?: string
  /** The folder of the report the pass wrote, when it wrote one (#build-report-local). */
  report?: string
  /** What failed the pass, in words, for the status line. Set only on a red pass. */
  short?: string
  fail?: BoxFail
  /** Set on a red pass that does not count against the retry cap, and why (#build-retry-cap). */
  uncounted?: 'spec-gap' | 'conflict' | 'infra' | 'offline'
  /** Facts of the pass record that no box carries. */
  notes: string[]
  boxes: Box[]
}

export type AttemptView = {
  build: string
  n: number
  /** The build's result, `running` while a session runs, or `unfinished` for a build with no end and no session. */
  result: string
  startedAt?: string
  endedAt?: string
  costUsd?: number
  error?: string
  cap?: number
  passes: PassView[]
}

export type TicketPipeline = { id: string; attempts: AttemptView[] }

type Ended = BuildStepEnded & { name?: string }
type StepEvent = { at: string; seq: number; end?: Ended; start?: string }

/** The name a check box shows: the command without its `make ` prefix. */
export const checkLabel = (cmd: string) => cmd.replace(/^make\s+/, '')

/** When a step ran: from its first start to its last end; open-ended while it runs. */
function intervalOf(evs: StepEvent[]): Interval | undefined {
  const start = evs.find((e) => e.start)
  if (!start) return undefined
  const lastEnd = evs.findLast((e) => e.end)
  const open = evs.at(-1)?.end === undefined
  return { s: Date.parse(start.at), e: open ? Infinity : Date.parse(lastEnd!.at) }
}

type Built = { box: Box; iv?: Interval }

/** How a check's events read: the last end is its verdict, an earlier red end means a rerun. */
function checkBox(cmd: string, evs: StepEvent[], orphan: boolean): Built {
  const ends = evs.filter((e) => e.end)
  const last = ends.at(-1)?.end
  const open = evs.length > 0 && evs.at(-1)?.end === undefined
  const base = { key: `check:${cmd}`, kind: (isStaticCheck(cmd) ? 'static' : 'check') as StepKind, label: checkLabel(cmd) }
  const iv = intervalOf(evs)
  const flaky = !!last && last.result === 'ok' && ends.length > 1 && ends.slice(0, -1).some((e) => e.end?.result === 'red')
  const wall = ends.reduce((sum, e) => sum + (e.end?.ms ?? 0), 0)
  if (open) {
    if (orphan)
      return {
        box: { ...base, state: 'idle', note: 'The log has no end for this check.', detail: { kind: 'check', cmd } },
        iv: iv && { ...iv, e: iv.s },
      }
    return { box: { ...base, state: 'run', startedAt: evs.findLast((e) => e.start)?.start, detail: { kind: 'check', cmd } }, iv }
  }
  if (!last) return { box: { ...base, state: 'idle', detail: { kind: 'check', cmd } } }
  return {
    box: {
      ...base,
      state: last.result === 'ok' ? 'pass' : 'fail',
      ms: wall || undefined,
      ...(flaky ? { note: 'Red at first, green on the rerun: a flaky check.' } : {}),
      detail: { kind: 'check', cmd, code: last.code, outputFile: last.file, flaky, rerun: ends.length > 1 },
    },
    iv,
  }
}

/** A session box: the builder, the grader, a reviewer. `end.result` is how the session itself ended. */
function sessionState(evs: StepEvent[], orphan: boolean): { state: BoxState; end?: Ended; startedAt?: string; iv?: Interval } {
  const end = evs.findLast((e) => e.end)?.end
  const start = evs.find((e) => e.start)
  const iv = intervalOf(evs)
  if (end) return { state: end.result === 'ok' ? 'pass' : 'fail', end, startedAt: start?.start, iv }
  if (start) return { state: orphan ? 'idle' : 'run', startedAt: start.start, iv: iv && orphan ? { ...iv, e: iv.s } : iv }
  return { state: 'idle' }
}

type Cause = { cause: string; why: string }

/** The cards a failed grade named: each line under the gate, or one the reply left out. */
const lowLines = (grade: GradeRow[]) => grade.filter((l) => l.score < GRADE_PASS || l.missing)

function graderWhy(lines: GradeRow[]): string {
  const low = lowLines(lines)
  if (!low.length) return 'The grader failed the row.'
  return low
    .map((l) =>
      l.missing ? `${l.card} had no line in the grader's reply` : `${l.card} scored ${l.score} of 5, under the gate of ${GRADE_PASS}`,
    )
    .join('; ')
}

type Rec = { [k: string]: unknown } | undefined
type GateRec = { gate: string; name?: string; cards?: string[]; findings?: { area: string; severity: string }[] }

const asGrade = (v: unknown): GradeRow[] | null | undefined => (Array.isArray(v) ? (v as GradeRow[]) : v === null ? null : undefined)

/** A pass before its columns are known: they need the other passes of the ticket. */
type Draft = {
  view: PassView
  times: Map<string, Interval>
  failures: { box: Box; why: string; short: string }[]
  next?: Cause
  freed?: number
}

function draftPass(
  n: number,
  evs: PipelineEvent[],
  planned: readonly string[],
  opts: { orphan: boolean; next?: Cause; perArea?: boolean },
): Draft {
  const steps = new Map<string, StepEvent[]>()
  const add = (k: string, e: StepEvent) => steps.set(k, [...(steps.get(k) ?? []), e])
  let passEnd: BuildStepEnded | undefined
  let startedAt: string | undefined
  for (const e of evs) {
    const p = e.payload as Ended & { step: string }
    if (p.step === 'pass') {
      if (e.type === 'step.started') startedAt = e.at
      else passEnd = p
      continue
    }
    const key = p.step === 'check' ? `check:${p.name}` : p.step === 'session' ? `session:${p.name}` : undefined
    if (!key) continue
    add(key, e.type === 'step.started' ? { at: e.at, seq: e.seq, start: e.at } : { at: e.at, seq: e.seq, end: p })
  }
  const rec: Rec = passEnd?.pass_end
  const gates: GateRec[] = rec?.gate ? [rec.gate as GateRec, ...((rec.alsoFailed as GateRec[]) ?? [])] : []
  const grade = asGrade(rec?.grade)
  const review = (rec?.review as (FindingRow & { area: string })[] | undefined) ?? undefined
  const reviewErrors = (rec?.reviewErrors as { area: string; error: string }[] | undefined) ?? []
  const boxes: Box[] = []
  const times = new Map<string, Interval>()
  const put = (b: Built | { box: Box; iv?: Interval }) => {
    boxes.push(b.box)
    if (b.iv) times.set(b.box.key, b.iv)
  }

  // The builder.
  const impl = sessionState(steps.get(`session:pass-${n}`) ?? [], opts.orphan)
  const implBox: Box = {
    key: 'impl',
    kind: 'implement',
    label: 'Implement',
    state: impl.state,
    ms: impl.end?.ms,
    startedAt: impl.state === 'run' ? impl.startedAt : undefined,
    detail: {
      kind: 'impl',
      result: impl.end?.result,
      costUsd: impl.end?.costUsd,
      tokens: impl.end?.tokens,
      turns: impl.end?.turns,
      responses: impl.end?.responses,
      subagents: impl.end?.subagents,
      error: impl.end?.error ?? (rec?.agentError as string | undefined),
      commit: rec?.commit as string | undefined,
      decision: rec?.decision as string | undefined,
      causeOfLast: rec?.causeOfLast as Cause | undefined,
      transcript: impl.end?.file,
    },
  }
  // The resolve session of a merge conflict (#build-conflict-agent). A pass that only settled one has
  // no builder, so the resolve box takes the builder's key and place.
  const resolving = [...steps].filter(([k]) => k.startsWith(`session:resolve-${n}`)).flatMap(([, evs]) => evs)
  const only = resolving.length > 0 && !steps.has(`session:pass-${n}`)
  let builderBox = implBox
  if (!only) put({ box: implBox, iv: impl.iv })
  if (resolving.length) {
    resolving.sort((a, b) => a.seq - b.seq)
    const rs = sessionState(resolving, opts.orphan)
    const ends = resolving.flatMap((e) => (e.end ? [e.end] : []))
    const settled = rec?.resolve as { ok: boolean; why?: string } | undefined
    const box: Box = {
      key: only ? 'impl' : 'resolve',
      kind: 'resolve',
      label: 'Resolve',
      state: rs.state,
      ms: ends.reduce((sum, e) => sum + (e.ms ?? 0), 0) || undefined,
      startedAt: rs.state === 'run' ? rs.startedAt : undefined,
      ...(settled?.ok === false ? { note: 'It did not settle the merge, so the builder took the work.' } : {}),
      detail: {
        kind: 'impl',
        result: rs.end?.result,
        costUsd: ends.reduce((sum, e) => sum + (e.costUsd ?? 0), 0),
        tokens: rs.end?.tokens,
        turns: rs.end?.turns,
        error: settled?.why ?? rs.end?.error,
        commit: only ? (rec?.commit as string | undefined) : undefined,
        causeOfLast: only ? (rec?.causeOfLast as Cause | undefined) : undefined,
        transcript: rs.end?.file,
      },
    }
    if (only) builderBox = box
    put({ box, iv: rs.iv })
  }

  // The checks: the ones the log saw, then the ticket's planned ones that never started.
  const seen: string[] = []
  for (const k of steps.keys()) if (k.startsWith('check:')) seen.push(k.slice(6))
  for (const cmd of [...seen, ...planned.filter((c) => !seen.includes(c))]) put(checkBox(cmd, steps.get(`check:${cmd}`) ?? [], opts.orphan))

  // The grader. A grader with nothing to grade writes no session and a grade of [].
  const gs = sessionState(steps.get(`session:grade-${n}`) ?? [], opts.orphan)
  const graderFailed = gates.some((g) => g.gate === 'grader')
  let gState: BoxState = gs.state
  let gNote: string | undefined
  if (gs.state === 'idle' && Array.isArray(grade) && grade.length === 0) {
    gState = 'pass'
    gNote = 'Nothing to grade: the ticket has no criteria and cites no card.'
  } else if (gs.end && passEnd?.pass_end) {
    // The session result says the session ended; the verdict is in the pass record.
    gState = graderFailed || grade === null || gs.state === 'fail' ? 'fail' : 'pass'
  } else if (gs.end) {
    gState = gs.state === 'pass' ? 'wait' : 'fail'
    if (gState === 'wait') gNote = 'The session ended. The scores are written when the row ends.'
  }
  put({
    box: {
      key: 'grader',
      kind: 'grader',
      label: 'Grader',
      state: gState,
      ms: gs.end?.ms,
      startedAt: gs.state === 'run' ? gs.startedAt : undefined,
      ...(gNote ? { note: gNote } : {}),
      detail: { kind: 'grader', gate: GRADE_PASS, lines: grade ?? null, error: gs.end?.error, costUsd: gs.end?.costUsd },
    },
    iv: gs.iv,
  })

  // The review. A build now runs one review session for every area, after the grader (#build-ticket).
  // Older builds ran one session per area, side by side: `opts.perArea` says this one did.
  if (!opts.perArea) {
    const rs = sessionState(steps.get(`session:review-${n}`) ?? [], opts.orphan)
    const blocked = gates.some((g) => g.gate === 'review' && g.findings?.some((f) => f.area !== 'visual'))
    let state: BoxState = rs.state
    let note: string | undefined
    if (rs.end && passEnd?.pass_end) state = blocked || review === null || rs.state === 'fail' ? 'fail' : 'pass'
    else if (rs.end) {
      state = rs.state === 'pass' ? 'wait' : 'fail'
      if (state === 'wait') note = 'The session ended. The findings are written when the row ends.'
    }
    put({
      box: {
        key: 'review:review',
        kind: 'review',
        label: 'Review',
        state,
        ms: rs.end?.ms,
        startedAt: rs.state === 'run' ? rs.startedAt : undefined,
        ...(note ? { note } : {}),
        detail: {
          kind: 'review',
          area: 'review',
          findings: review ?? null,
          error: rs.end?.error,
          costUsd: rs.end?.costUsd,
        },
      },
      iv: rs.iv,
    })
  }

  // The reviewers of an older build: one session per area.
  for (const area of opts.perArea ? REVIEW_AREAS : []) {
    const rs = sessionState(steps.get(`session:review-${area.key}-${n}`) ?? [], opts.orphan)
    const blocked = gates.some((g) => g.gate === 'review' && g.findings?.some((f) => f.area === area.key))
    const broken = reviewErrors.find((e) => e.area === area.key)
    let state: BoxState = rs.state
    let note: string | undefined
    if (rs.end && passEnd?.pass_end) state = blocked || broken || rs.state === 'fail' ? 'fail' : 'pass'
    else if (rs.end) {
      state = rs.state === 'pass' ? 'wait' : 'fail'
      if (state === 'wait') note = 'The session ended. The findings are written when the row ends.'
    }
    put({
      box: {
        key: `review:${area.key}`,
        kind: 'review',
        label: area.title.replace(/ and dependencies$/, ''),
        state,
        ms: rs.end?.ms,
        startedAt: rs.state === 'run' ? rs.startedAt : undefined,
        ...(note ? { note } : {}),
        detail: {
          kind: 'review',
          area: area.key,
          findings: review ? review.filter((f) => f.area === area.key).map(({ area: _a, ...f }) => f) : null,
          error: broken?.error ?? rs.end?.error,
          costUsd: rs.end?.costUsd,
        },
      },
      iv: rs.iv,
    })
  }

  // The visual judge, after the review. A pass with no changed screen runs none, and shows none.
  const vs = sessionState(steps.get(`session:visual-${n}`) ?? [], opts.orphan)
  const visual = rec?.visual as FindingRow[] | null | undefined
  if (vs.state !== 'idle' || visual !== undefined) {
    const blocked = gates.some((g) => g.gate === 'review' && g.findings?.some((f) => f.area === 'visual'))
    let state: BoxState = vs.state
    if (vs.end && passEnd?.pass_end) state = blocked || visual === null || vs.state === 'fail' ? 'fail' : 'pass'
    else if (vs.end) state = vs.state === 'pass' ? 'wait' : 'fail'
    put({
      box: {
        key: 'review:visual',
        kind: 'review',
        label: 'Visual',
        state,
        ms: vs.end?.ms,
        startedAt: vs.state === 'run' ? vs.startedAt : undefined,
        detail: {
          kind: 'review',
          area: 'visual',
          findings: visual ? visual.map(({ area: _a, ...f }: FindingRow & { area?: string }) => f) : null,
          error: vs.end?.error,
          costUsd: vs.end?.costUsd,
        },
      },
      iv: vs.iv,
    })
  }

  // The ticket's own held-out steps, which run on a candidate after its review. A pass whose
  // earlier gates were red ran none, and shows none.
  const own = (Array.isArray(rec?.ownSteps) ? rec.ownSteps : []) as OwnStepRow[]
  if (own.length) {
    const red = own.filter((s) => s.result === 'fail').length
    put({
      box: {
        key: 'heldout',
        kind: 'heldout',
        label: 'Held-out',
        state: red ? 'fail' : 'pass',
        detail: { kind: 'heldout', steps: own },
      },
    })
  }

  // What failed the pass, and the box that carries it (#ms-fail).
  const green = passEnd?.pass_end ? passEnd.pass_end.green === true : null
  const failures: Draft['failures'] = []
  if (green === false) {
    const hit = (box: Box | undefined, why: string, short: string) => failures.push({ box: box ?? builderBox, why, short })
    for (const g of gates) {
      if (g.gate === 'check') {
        // A red held-out step is a check gate whose name lists the steps; its box is the held-out box.
        const box = g.name?.startsWith('held-out step')
          ? boxes.find((b) => b.key === 'heldout')
          : boxes.find((b) => b.key === `check:${g.name}`)
        const code = box?.detail?.kind === 'check' ? box.detail.code : undefined
        hit(box, `${g.name} failed${code !== undefined ? ` with exit code ${code}` : ''}`, `${checkLabel(g.name ?? 'check')} red`)
      } else if (g.gate === 'grader') {
        const lines = grade ?? []
        const low = lowLines(lines)
        const cards = low.length ? low.map((l) => `#${l.card}`) : (g.cards ?? []).map((c) => `#${c}`)
        hit(
          boxes.find((b) => b.key === 'grader'),
          low.length ? graderWhy(lines) : `The grader failed these cards: ${cards.join(', ')}`,
          `grader gap on ${cards.join(', ') || 'a card'}`,
        )
      } else if (g.gate === 'review') {
        for (const area of new Set((g.findings ?? []).map((f) => f.area))) {
          const count = (g.findings ?? []).filter((f) => f.area === area).length
          hit(
            // The one review of a build names its finding's area, and shows it in one box.
            boxes.find((b) => b.key === `review:${area}`) ?? (area === 'visual' ? undefined : boxes.find((b) => b.key === 'review:review')),
            `${count} blocking finding${count === 1 ? '' : 's'} in ${area}`,
            `review blocked on ${area}`,
          )
        }
      } else if (g.gate === 'step') {
        // A broken grader or reviewer: its box is red already, with the step's reason.
        const box =
          g.name === 'grader'
            ? boxes.find((b) => b.key === 'grader')
            : boxes.find((b) => b.kind === 'review' && g.name?.startsWith('review'))
        hit(box, `The step ${g.name} failed`, `${g.name} failed`)
      } else {
        // merge clash, looping, silence, died: the pass stopped before or inside the builder.
        const why =
          g.gate === 'merge'
            ? `${g.name ?? 'The merge of the main line'} clashed with the ticket's branch`
            : g.gate === 'looping'
              ? 'The overseer stopped a looping session'
              : g.gate === 'silence'
                ? 'The session went silent and was cancelled'
                : g.gate === 'offline'
                  ? 'The connection to the model provider was down'
                  : g.gate === 'timeout'
                    ? 'The session reached its wall-clock cap'
                    : 'The build process died'
        const own = g.gate === 'merge' ? boxes.find((b) => b.kind === 'resolve') : undefined
        hit(own ?? builderBox, why, g.gate === 'merge' ? 'merge clash with the main line' : `builder ${g.gate}`)
      }
    }
  }
  const notes: string[] = []
  if (rec?.flakyChecks && (rec.flakyChecks as string[]).length)
    notes.push(`Flaky: ${(rec.flakyChecks as string[]).join(', ')} was red, then green on the rerun.`)
  if (Array.isArray(rec?.flakySteps) && rec.flakySteps.length)
    notes.push(`Flaky: held-out step ${(rec.flakySteps as string[]).join(', ')} was red, then green on its second run.`)
  if (rec?.infra) notes.push(`Check infrastructure: ${rec.infra}`)
  if (rec?.uncounted === 'infra') notes.push('This row failed because a check could not judge the code. It does not count against the cap.')
  if (rec?.uncounted === 'offline')
    notes.push('This row ended on a lost connection to the model provider. It does not count against the cap.')
  if (rec?.uncounted === 'conflict') notes.push('This row failed on a clash with the main line. It does not count against the cap.')
  if (rec?.free) notes.push('This row ended on a spec gap and does not count against the cap.')
  if (rec?.freed) notes.push(`This row named an earlier row (${rec.freed}) a spec gap; that row does not count against the cap.`)
  if (rec?.deferred && (rec.deferred as string[]).length)
    notes.push(`Small gaps deferred to a follow-up: ${(rec.deferred as string[]).map((c) => `#${c}`).join(', ')}.`)
  if (rec?.gateOfLast) notes.push('This row started from a red merge.')
  const merged = rec?.resolve as { ok: boolean; files: string[] } | undefined
  if (merged?.ok)
    notes.push(
      `A resolve session settled a merge conflict in: ${merged.files.join(', ')}.${only ? ' This row ran no builder and no new review.' : ''}`,
    )
  if (rec?.silent) notes.push('The builder session went silent.')
  // #build-failure-record: the class of a red pass, from facts, and whether it was charged.
  const fr = rec?.failureRecord as { class: string; charged: boolean; why: string } | undefined
  if (fr) notes.push(`Failure record: ${fr.class}, ${fr.charged ? 'counts against the cap' : 'does not count against the cap'}. ${fr.why}`)
  if (rec?.rung === 'fresh') notes.push('This row repeated an earlier row: the same tree and the same failure. The next row is told so.')
  if (rec?.rung === 'stop') notes.push('This row repeated an earlier row a second time, so the build stopped.')
  if (Array.isArray(rec?.masked) && (rec.masked as string[]).length)
    notes.push(`Red on the base commit too, so masked: ${(rec.masked as string[]).join(', ')}.`)
  if (Array.isArray(rec?.waived) && (rec.waived as string[]).length)
    notes.push(`The arbiter waived the grader's line on ${(rec.waived as string[]).map((c) => `#${c}`).join(', ')}.`)
  const costUsd = evs.reduce(
    (sum, e) => sum + (e.type === 'step.ended' && (e.payload as Ended).step === 'session' ? ((e.payload as Ended).costUsd ?? 0) : 0),
    0,
  )
  const noGate = green === false && gates.length === 0 ? { short: `failed: ${rec?.failure ?? 'no gate recorded'}` } : {}
  const notCharged =
    fr && !fr.charged
      ? fr.class === 'conflict' || fr.class === 'offline'
        ? fr.class
        : fr.class === 'person-gap'
          ? 'spec-gap'
          : 'infra'
      : undefined
  const uncounted =
    green === false ? ((rec?.uncounted as PassView['uncounted']) ?? notCharged ?? (rec?.free ? 'spec-gap' : undefined)) : undefined
  return {
    view: {
      pass: n,
      columns: [],
      startedAt,
      ms: passEnd?.ms,
      green,
      costUsd,
      commit: rec?.commit as string | undefined,
      ...(typeof rec?.report === 'string' ? { report: rec.report } : {}),
      ...noGate,
      ...(uncounted ? { uncounted } : {}),
      notes,
      boxes,
    },
    times,
    failures,
    next: opts.next,
    ...(typeof rec?.freed === 'number' ? { freed: rec.freed } : {}),
  }
}

/** Put each pass's boxes in columns, and name the gate of each red box by its column. */
function finishPasses(drafts: Draft[]): PassView[] {
  const steps = (d: Draft) => d.view.boxes.map((b) => ({ key: b.key, kind: b.kind }))
  // The reference layout: the pass of the ticket that recorded the most steps; the latest on a tie.
  let ref: string[][] = []
  let most = 0
  for (const d of drafts) {
    if (d.times.size >= most && d.times.size > 0) {
      most = d.times.size
      ref = layoutColumns(
        steps(d).filter((s) => d.times.has(s.key)),
        d.times,
      )
    }
  }
  return drafts.map((d) => {
    const cols = layoutColumns(steps(d), d.times, ref)
    const byKey = new Map(d.view.boxes.map((b) => [b.key, b]))
    const columns = cols.map((keys) => ({ title: columnTitle(keys.map((k) => byKey.get(k)!.kind)), keys }))
    const titleOf = (box: Box) => columns.find((c) => c.keys.includes(box.key))!.title.toLowerCase()
    let first: { fail: BoxFail; short: string } | undefined
    for (const f of d.failures) {
      const fail: BoxFail = { gate: titleOf(f.box), why: f.why, ...(d.next ? { cause: d.next } : {}) }
      f.box.state = 'fail'
      f.box.fail = f.box.fail ? { ...f.box.fail, why: `${f.box.fail.why}; ${f.why}` } : fail
      first ??= { fail, short: f.short }
    }
    return { ...d.view, columns, ...(first ? { short: first.short, fail: first.fail } : {}) }
  })
}

/**
 * The attempts of one ticket. `events` are the pipeline events of that ticket, in log order.
 * `planned` is the ticket's own check list, so a check that never started still has its dashed
 * box. `live` says a builder session runs now: with it unset, a step that has a start and no
 * end is not drawn as running.
 */
export function foldTicketPipeline(
  id: string,
  events: PipelineEvent[],
  opts: { planned?: readonly string[]; live?: boolean } = {},
): TicketPipeline {
  const planned = opts.planned ?? []
  const byBuild = new Map<string, PipelineEvent[]>()
  for (const e of events) {
    const p = e.payload as { build?: string; step?: string; ticket?: string }
    if (p.ticket !== id || !p.build || p.step === 'turn' || p.step === 'plan') continue
    byBuild.set(p.build, [...(byBuild.get(p.build) ?? []), e])
  }
  const found: { build: string; evs: PipelineEvent[]; drafts: Draft[] }[] = []
  const meta = new Map<string, Omit<AttemptView, 'passes' | 'n'>>()
  for (const [build, evs] of byBuild) {
    const buildEvs = evs.filter((e) => (e.payload as { step: string }).step === 'build')
    if (!buildEvs.length) continue // a held-out session or a merge check: not a build attempt
    const start = buildEvs.find((e) => e.type === 'step.started')
    const endEv = buildEvs.findLast((e) => e.type === 'step.ended')
    const end = endEv?.payload as Ended | undefined
    const running = !end && opts.live === true
    const numbers = [
      ...new Set(evs.map((e) => (e.payload as { pass?: number }).pass).filter((x): x is number => typeof x === 'number')),
    ].sort((a, b) => a - b)
    const causes = new Map<number, Cause | undefined>()
    for (const e of evs) {
      const p = e.payload as BuildStepEnded
      if (e.type === 'step.ended' && p.step === 'pass' && p.pass !== undefined)
        causes.set(p.pass, p.pass_end?.causeOfLast as Cause | undefined)
    }
    // An older build ran one reviewer session for each area: `review-design-3`, not `review-3`.
    const perArea = evs.some((e) => /^review-[a-z]+-\d+$/.test((e.payload as { name?: string }).name ?? ''))
    const drafts = numbers.map((n) =>
      draftPass(
        n,
        evs.filter((e) => (e.payload as { pass?: number }).pass === n),
        planned,
        { orphan: !running, next: causes.get(n + 1), perArea },
      ),
    )
    found.push({ build, evs, drafts })
    meta.set(build, {
      build,
      result: end?.result ?? (running ? 'running' : 'unfinished'),
      startedAt: start?.at,
      endedAt: endEv?.at,
      costUsd: end?.costUsd,
      error: end?.error,
      cap: (start?.payload as { cap?: number } | undefined)?.cap,
    })
  }
  // A pass that a later pass of the same build named a spec gap does not count either.
  for (const f of found)
    for (const d of f.drafts) if (d.freed) for (const e of f.drafts) if (e.view.pass === d.freed) e.view.uncounted ??= 'spec-gap'
  // One reference layout for the whole ticket, so a step that never ran sits where it sat before.
  const all = finishPasses(found.flatMap((f) => f.drafts))
  const attempts: AttemptView[] = []
  let at = 0
  for (const f of found) {
    const passes = all.slice(at, at + f.drafts.length)
    at += f.drafts.length
    attempts.push({ ...meta.get(f.build)!, n: 0, passes })
  }
  attempts.sort((a, b) => (a.startedAt ?? '').localeCompare(b.startedAt ?? ''))
  attempts.forEach((a, i) => {
    a.n = i + 1
  })
  return { id, attempts }
}
