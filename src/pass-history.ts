/**
 * What a builder pass is told about the earlier passes of its ticket: one row per pass, the
 * patterns across them, and an index of the logs they left (#build-stateless). The agent of
 * each pass is still fresh; only its prompt carries the history.
 *
 * A pass told only the last failure cannot see a pattern across passes. A held-out step that
 * goes red, then green, then red again, or a check that passes only on its rerun, marks a fault
 * that comes and goes: the timing, not the feature. These lines state such facts from the pass
 * records and nothing more.
 *
 * Pure: the records, the check events and the folder listings come in as data. The builder loop
 * reads them (src/build.ts).
 */
import type { GateDetail } from './build-prompt.ts'
import type { BuildStepEnded, PassFacts, PipelineEvent } from './pipeline.ts'

/** One earlier pass, as the pipeline log holds it. `flakyTests`: the red tests of the first run
 *  of each check that went green on its rerun. */
export type HistoryPass = PassFacts & { flakyTests?: string[] }

/** One build's own folder of logs, and the files in it, by path relative to the folder. */
export type RunFolder = { loopRun: string; dir: string; files: string[] }

/** A check run of one pass, from its step event: which file holds its whole output. */
export type CheckRun = { build: string; pass: number; cmd: string; file: string; ok: boolean; rerun: boolean }

/** The longest a cell of the table may be, and the most rows the table shows. */
const CELL = 140
const MAX_ROWS = 20

const cut = (s: string, n = CELL): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
/** A table cell: no pipe and no line break. */
const cell = (s: string, n = CELL): string => cut(s.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/'), n)

/** A test's name without its line and column, so one test keeps its name when lines move. */
export const testKey = (name: string): string => name.replace(/:\d+:\d+(?=\s|$)/g, '').trim()

/** The check runs of the given builds, from the pipeline log's check events. */
export function checkRuns(events: PipelineEvent[], builds: Set<string>): CheckRun[] {
  const out: CheckRun[] = []
  for (const e of events) {
    if (e.type !== 'step.ended') continue
    const p = e.payload as BuildStepEnded
    if (p.step !== 'check' || p.pass === undefined || !p.file || !p.name || !builds.has(p.build)) continue
    out.push({ build: p.build, pass: p.pass, cmd: p.name, file: p.file, ok: p.result === 'ok', rerun: !!p.rerun })
  }
  return out
}

/** The files of a pass's first runs of its flaky checks: the red runs whose rerun went green. A
 *  pass recorded before its record held `flakyTests` has its red tests only in these files. */
export function flakyRunFiles(pass: HistoryPass, runs: CheckRun[]): string[] {
  const flaky = pass.flakyChecks ?? []
  return runs
    .filter((r) => r.build === pass.loopRun && r.pass === pass.pass && !r.rerun && !r.ok && flaky.includes(r.cmd))
    .map((r) => r.file)
}

/** The builds in the order of their first pass. */
function buildOrder(passes: HistoryPass[], current?: string): string[] {
  const order = [...new Set(passes.map((p) => p.loopRun))]
  if (current && !order.includes(current)) order.push(current)
  return order
}

/** A pass's name in the history: `pass 3`, or `B2 P3` when the ticket had more than one build. */
function namer(passes: HistoryPass[], current?: string): (p: { loopRun: string; pass: number }) => string {
  const order = buildOrder(passes, current)
  if (order.length < 2) return (p) => `P${p.pass}`
  return (p) => `B${order.indexOf(p.loopRun) + 1} P${p.pass}`
}

const isStep = (name: string) => name.startsWith('held-out step')

/** The gate a red pass failed on, in words, without the detail of its tests. */
export function gateText(p: HistoryPass): string {
  if (p.green) return ''
  const one = (g: GateDetail | undefined): string => {
    if (!g) return p.failure ?? 'unknown'
    switch (g.gate) {
      case 'check':
        return isStep(g.name) ? g.name : `check \`${g.name}\``
      case 'merge':
        return p.failureRecord?.class === 'conflict' ? 'merge conflict with the main line' : `merge \`${g.name}\``
      case 'grader': {
        const grade = Array.isArray(p.grade) ? (p.grade as Array<{ card: string; score: number }>) : []
        return `grader: ${g.cards
          .map((c) => {
            const s = grade.find((l) => l.card === c)?.score
            return s === undefined ? c : `${c} ${s}/5`
          })
          .join(', ')}`
      }
      case 'review':
        return `review: ${g.findings.map((f) => `${f.area} ${f.severity}`).join(', ')}`
      case 'step':
        return `the ${g.name} step could not judge`
      default:
        return g.gate
    }
  }
  const also = Array.isArray(p.alsoFailed) ? (p.alsoFailed as GateDetail[]) : []
  return [one(p.gate), ...also.map(one)].join(' + ')
}

function classText(p: HistoryPass): string {
  if (p.green) return ''
  const r = p.failureRecord
  if (r) return `${r.class}, ${r.charged ? 'charged' : 'free'}`
  if (p.free) return 'spec gap, free'
  if (p.uncounted) return `${p.uncounted}, free`
  return ''
}

function stepsText(p: HistoryPass): string {
  const steps = Array.isArray(p.ownSteps) ? (p.ownSteps as Array<{ id: string; result: string; out?: string; flaky?: boolean }>) : []
  if (!steps.length) return ''
  const note = (s: { out?: string; flaky?: boolean }) => [s.flaky ? 'flaky' : '', s.out ?? ''].filter(Boolean).join(', ')
  const by = (want: (r: string) => boolean) => steps.filter((s) => want(s.result)).map((s) => `${s.id}${note(s) ? ` (${note(s)})` : ''}`)
  const red = by((r) => r === 'fail')
  const green = by((r) => r === 'pass')
  const other = steps.filter((s) => s.result !== 'fail' && s.result !== 'pass').map((s) => `${s.id} ${s.result}`)
  return [red.length ? `red ${red.join(' ')}` : '', green.length ? `green ${green.join(' ')}` : '', ...other].filter(Boolean).join('; ')
}

function flakyText(p: HistoryPass): string {
  const checks = p.flakyChecks ?? []
  const steps = p.flakySteps ?? []
  const tests = p.flakyTests ?? []
  const checkText = checks.length
    ? `${checks.map((c) => `\`${c}\``).join(', ')}${tests.length ? ` (red first: ${tests.map(testKey).join('; ')})` : ''}`
    : ''
  // #val-heldout-own-rerun: a held-out step green only on its second run on the same candidate.
  const stepText = steps.length ? `held-out step ${steps.join(', ')}` : ''
  return [checkText, stepText].filter(Boolean).join('; ')
}

/** One row of the table per pass, oldest first: what it ended with. */
export function historyRows(passes: HistoryPass[], current?: string, name = namer(passes, current)): string[] {
  return passes.map((p) => {
    const red = p.failureRecord?.redTests ?? []
    // The infra words lead, so the cut of a long cell never loses that werk killed the check.
    const gate = [
      typeof p.infra === 'string' ? `infra: ${p.infra}` : '',
      gateText(p),
      red.length ? `red tests: ${red.map(testKey).join('; ')}` : '',
    ]
      .filter(Boolean)
      .join(' — ')
    const cause = p.causeOfLast ? `${p.causeOfLast.cause}: ${p.causeOfLast.why}` : ''
    return `| ${name(p)} | ${p.green ? 'green' : 'red'} | ${cell(gate) || '–'} | ${classText(p) || '–'} | ${cell(cause, 110) || '–'} | ${cell(flakyText(p), 110) || '–'} | ${cell(stepsText(p), 90) || '–'} |`
  })
}

/** Runs of equal results, as `red (P3, P6)`. */
function runsOf(seq: Array<{ at: string; result: string }>): string {
  const groups: Array<{ result: string; at: string[] }> = []
  for (const s of seq) {
    const last = groups.at(-1)
    if (last?.result === s.result) last.at.push(s.at)
    else groups.push({ result: s.result, at: [s.at] })
  }
  return groups.map((g) => `${g.result} (${g.at.join(', ')})`).join(' → ')
}

/**
 * The facts across passes that no single failure shows, one line each: a held-out step whose
 * result changed between passes, a check that passed only on its rerun, a test red in more than
 * one pass, and a gate that failed more than one pass.
 */
export function passSignals(passes: HistoryPass[], current?: string): string[] {
  const name = namer(passes, current)
  const out: string[] = []

  // Held-out steps: the result of every run, in order.
  const steps = new Map<string, Array<{ at: string; result: string }>>()
  for (const p of passes) {
    const own = Array.isArray(p.ownSteps) ? (p.ownSteps as Array<{ id: string; result: string }>) : []
    for (const s of own) {
      const result = s.result === 'fail' ? 'red' : s.result === 'pass' ? 'green' : s.result
      steps.set(s.id, [...(steps.get(s.id) ?? []), { at: name(p), result }])
    }
  }
  for (const [id, seq] of steps) {
    const reds = seq.filter((s) => s.result === 'red').length
    const flips = seq.filter((s, i) => i > 0 && s.result === 'red' && seq[i - 1].result === 'green').length
    if (flips > 0)
      out.push(
        `Held-out step ${id} went red again after a green run ${flips === 1 ? 'once' : `${flips} times`}: ${runsOf(seq)}. Its result changed between passes.`,
      )
    else if (reds >= 2 && seq.every((s) => s.result === 'red'))
      out.push(`Held-out step ${id} was red in every run: ${seq.map((s) => s.at).join(', ')}.`)
  }

  // Checks that went green only on their rerun of the same commit.
  const flaky = new Map<string, string[]>()
  for (const p of passes) for (const c of p.flakyChecks ?? []) flaky.set(c, [...(flaky.get(c) ?? []), name(p)])
  for (const [cmd, at] of flaky) out.push(`Check \`${cmd}\` was red, then green on its rerun of the same commit, in ${at.join(', ')}.`)

  // Held-out steps that went green only on their second run on the same candidate.
  const flakySteps = new Map<string, string[]>()
  for (const p of passes) for (const id of p.flakySteps ?? []) flakySteps.set(id, [...(flakySteps.get(id) ?? []), name(p)])
  for (const [id, at] of flakySteps)
    out.push(
      `Held-out step ${id} was red, then green when its test ran once more on the same candidate, in ${at.join(', ')}: it is flaky. Make the code it tests stable.`,
    )

  // Tests red in more than one pass, counting the red first run of a flaky check.
  const tests = new Map<string, string[]>()
  for (const p of passes) {
    const add = (t: string, how: string) => {
      const k = testKey(t)
      tests.set(k, [...(tests.get(k) ?? []), `${name(p)}${how}`])
    }
    for (const t of p.failureRecord?.redTests ?? []) add(t, '')
    for (const t of p.flakyTests ?? []) add(t, ' (green on rerun)')
  }
  for (const [t, at] of tests) if (at.length >= 2) out.push(`Test \`${cut(t, 200)}\` was red in ${at.join(', ')}.`)

  // The same gate failing more than one pass. A held-out step has its own line above.
  const gates = new Map<string, string[]>()
  for (const p of passes) {
    if (p.green) continue
    const g = gateText(p)
      .split(' + ')
      .map((x) => x.replace(/ \d\/5/g, ''))
    for (const x of new Set(g)) if (x && !isStep(x)) gates.set(x, [...(gates.get(x) ?? []), name(p)])
  }
  for (const [g, at] of gates)
    if (at.length >= 2) out.push(`${g[0].toUpperCase()}${g.slice(1)} failed ${at.length} passes: ${at.join(', ')}.`)
  return out
}

/** Folders or files that could hold a held-out test. None belongs in a build's folder, and none
 *  is ever named to the builder (#val-heldout-own: it gets the step and what the test saw). */
const HELDOUT = /heldout|held-out|binder|bound/i

/** What each kind of file in a build's folder holds, by its name. */
function describe(file: string): string | undefined {
  const top = file.split('/')[0]
  if (/^pass-\d+\.jsonl$/.test(top)) return 'builder transcripts'
  if (/^resolve-\d+.*\.jsonl$/.test(top)) return 'resolve sessions'
  if (/^check-\d+-\d+-rerun\.txt$/.test(top)) return 'check reruns'
  if (/^check-\d+-\d+\.txt$/.test(top)) return 'check outputs'
  if (/^merge-\d+-\d+\.txt$/.test(file)) return 'merge outputs'
  if (/^grade-\d+.*\.jsonl$/.test(top)) return 'grader sessions'
  if (/^(review|visual)-\d+.*\.jsonl$/.test(top)) return 'review sessions'
  if (/^report-\d+$/.test(top) && file.includes('/')) return 'reports'
  if (/^shots-\d+$/.test(top) && file.includes('/')) return 'screenshots'
  return undefined
}

const KINDS: Array<[string, string]> = [
  ['builder transcripts', 'pass-<n>.jsonl: the builder session of pass n, as stream JSON'],
  ['resolve sessions', 'resolve-<n>.jsonl: the session of pass n that settled a merge conflict'],
  ['check outputs', 'check-<n>-<m>.txt: the whole output of check m (its place in the Checks list of that build) in pass n'],
  ['check reruns', 'check-<n>-<m>-rerun.txt: the same check run again on the same commit after it went red'],
  [
    'merge outputs',
    'merge-<s>-<m>.txt: the whole output of check m, counted from 0, in a try of the merge queue; a larger s is a later try',
  ],
  ['grader sessions', 'grade-<n>.jsonl: the grader session of pass n'],
  ['review sessions', 'review-<n>.jsonl, visual-<n>.jsonl: the code review and the visual judge of pass n'],
  ['reports', 'report-<n>/: the proof-of-work report of pass n and its screenshots'],
  ['screenshots', 'shots-<n>/: the screenshots the checks of pass n took, as the visual judge saw them'],
]

/**
 * The folders of the ticket's builds and what is in them, so the builder can read any earlier
 * log with its own tools. A folder that looks like a held-out folder, and any file in a folder
 * whose name could hold a held-out test, is left out.
 */
export function runsIndex(folders: RunFolder[], runs: CheckRun[], name: (p: { loopRun: string; pass: number }) => string): string {
  const safe = folders.filter((f) => !HELDOUT.test(f.loopRun) && !HELDOUT.test(f.dir.split(/[\\/]/).slice(-2).join('/')))
  if (!safe.length) return ''
  const kinds = new Set(
    safe.flatMap((f) =>
      f.files
        .filter((x) => !HELDOUT.test(x))
        .map(describe)
        .filter((k): k is string => !!k),
    ),
  )
  const legend = KINDS.filter(([k]) => kinds.has(k)).map(([, text]) => `- ${text}`)
  const lines = safe.map((f) => {
    const reruns = runs.filter((r) => r.build === f.loopRun && r.rerun)
    const red = runs.filter((r) => r.build === f.loopRun && !r.ok && !r.rerun)
    const file = (p: string) => p.split('/').pop()
    const notes = [
      red.length
        ? `red runs: ${red.map((r) => `${file(r.file)} (${name({ loopRun: f.loopRun, pass: r.pass })}, \`${r.cmd}\`)`).join(', ')}`
        : '',
      reruns.length ? `reruns: ${reruns.map((r) => `${file(r.file)} ${r.ok ? 'green' : 'red'}`).join(', ')}` : '',
    ].filter(Boolean)
    return `- \`${f.dir}\`${notes.length ? ` — ${cut(notes.join('; '), 600)}` : ''}`
  })
  return `The logs of these passes are on disk. Read any of them with your tools when the table is not enough: the whole output of a check, what an earlier builder tried, what a reviewer saw.\n\n${lines.join('\n')}\n\nIn each folder:\n\n${legend.join('\n')}`
}

/** The section of the builder prompt with the history of the ticket's passes. Empty when no
 *  pass ran before this one. */
export function historySection(o: { passes: HistoryPass[]; current?: string; folders?: RunFolder[]; runs?: CheckRun[] }): string {
  if (!o.passes.length) return ''
  const name = namer(o.passes, o.current)
  const signals = passSignals(o.passes, o.current)
  const shown = o.passes.slice(-MAX_ROWS)
  const left = o.passes.length - shown.length
  const builds = buildOrder(o.passes, o.current)
  const legend =
    builds.length > 1
      ? `B<k> is the k-th build of this ticket${o.current ? `; this build is B${builds.indexOf(o.current) + 1}` : ''}. A new build starts after a park or a send-back, from the ticket's earlier branch or from the main line.`
      : ''
  const index = o.folders ? runsIndex(o.folders, o.runs ?? [], name) : ''
  return [
    `## Earlier passes of this ticket

Every pass of this ticket before you, in every build of it. Each line is what the records show. Read the patterns first: a failure that comes and goes across passes points at timing or shared state, not at a missing feature.`,
    signals.length
      ? `### Patterns across passes\n\n${signals.map((s) => `- ${s}`).join('\n')}`
      : '### Patterns across passes\n\nNone: no step, check, test or gate failed in more than one pass, and no check or step passed only on its rerun.',
    `### Passes\n\n${legend ? `${legend} ` : ''}"Cause named" is what that pass recorded as the cause of the failure before it.${left ? ` ${left} older passes are left out.` : ''}

| Pass | Result | Failed on | Class | Cause named | Green only on rerun | Held-out steps |
| --- | --- | --- | --- | --- | --- | --- |
${historyRows(shown, o.current, name).join('\n')}`,
    index ? `### Logs\n\n${index}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}
