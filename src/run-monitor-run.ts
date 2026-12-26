/**
 * The run monitor's actions: it reads the run's record, has a finding judged by a short agent
 * session, files or rewrites a ticket, and records what a person must hear. See
 * #build-run-monitor; the rules are in run-monitor.ts, the session's words in monitor-judge.ts.
 *
 * It changes no code, check, limit or card, and it stops, moves and archives nothing. Its only
 * writes are a ticket of its own and lines on the board. The session only reads, in a tree of
 * the main line that goes away after it.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { BoardEvent, BoardEventMap, Ticket } from './board.ts'
import { failureLines, redTestsIn } from './failure-record.ts'
import { flakyTicket, testTitle } from './flaky-ticket.ts'
import type { Flake } from './flaky-ticket.ts'
import { fileMonitorTicket, fileRedCheckFollowUp, rewriteTicket } from './follow-up.ts'
import { sessionStep } from './heldout.ts'
import { MAIN_LINE, mainLineTip } from './merge.ts'
import { EVIDENCE_DIR, fitted, flakyPrompt, judged, parseJudgement, rewritePrompt, slowPrompt } from './monitor-judge.ts'
import type { Judged, Judgement } from './monitor-judge.ts'
import { testKey } from './pass-history.ts'
import { foldPasses, readPipeline } from './pipeline.ts'
import type { BuildStepEnded, PipelineEvent } from './pipeline.ts'
import { runGit, runHeadless } from './prototype.ts'
import { reap } from './reap.ts'
import { isStaticCheck } from './rubric.ts'
import { MONITOR_LINE, redMain, slowTicket, watch } from './run-monitor.ts'
import type { Action, CheckRecord, Tell } from './run-monitor.ts'
import { checkTicketFile } from './ticket.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Graph } from './types.ts'

/** The wall-clock cap of one judgement session: it only reads, so it is short. */
export const MONITOR_SESSION_MS = 10 * 60 * 1000
/** The session only reads: it may not change the tree it judges in. */
const JUDGE_TOOLS = ['Read', 'Grep', 'Glob']
/** The most that one red output gives the session. */
const RED_OUTPUT = 20_000

export type Monitor = {
  cwd: string
  run: string
  boardPath: string
  pipelinePath: string
  /** The time limit of a test check in this run. */
  limitMs: number
  graph: () => Graph
  /** The repository of the main line, and its branch. */
  repo?: string
  mainLine?: string
}

/** A problem that the rules give a new ticket: it waits for its judgement. */
export type Finding = Extract<Action, { act: 'file' }>
/** What a ticket of the monitor is made from: a finding, or the news for a waiting ticket. */
type Found = Exclude<Action, Tell>

const ticketsOf = (events: BoardEvent[], run: string): Ticket[] => [...foldBoard(events).tickets.values()].filter((t) => t.run === run)

function tell(m: Monitor, t: Tell): void {
  appendBoard('run.monitor', { run: m.run, key: t.key, text: t.text }, { path: m.boardPath })
  console.error(`  run monitor: ${t.text}`)
}

/** The checks of the passes and merges of the run's tickets, from the pipeline log. */
function checkRecords(log: PipelineEvent[], ids: Set<string>, since: string): CheckRecord[] {
  return log.flatMap((e): CheckRecord[] => {
    if (e.type !== 'step.ended' || e.payload.step !== 'check' || e.at < since) return []
    const p = e.payload as BuildStepEnded
    if (!ids.has(p.ticket) || !p.name) return []
    return [{ cmd: p.name, ticket: p.ticket, limit: p.limit, silent: p.silent, left: p.left }]
  })
}

/** #build-flaky-ticket: each pass of the run's tickets with a check that was red, then green. */
function passFlakes(log: PipelineEvent[], ids: Set<string>, since: string): Flake[] {
  return foldPasses(log).flatMap((p): Flake[] => {
    if (!ids.has(p.ticket) || p.at < since || !p.flakyChecks?.length) return []
    return [{ ticket: p.ticket, at: p.at, cmds: p.flakyChecks, tests: (p.flakyTests as string[] | undefined) ?? [] }]
  })
}

/** Whether the main line's files hold the title of this test. The board's own files quote test
 *  names, so they do not count. */
function onMainLine(m: Monitor, test: string): boolean {
  const args = ['grep', '-q', '-F', '-e', testTitle(test), m.mainLine ?? 'main', '--', '.', ':(exclude).werk']
  return spawnSync('git', args, { cwd: m.repo ?? m.cwd }).status === 0
}

/** What the rules say about the run now. */
function look(m: Monitor): { events: BoardEvent[]; tickets: Ticket[]; actions: Action[] } {
  const events = readBoard(m.boardPath)
  const tickets = ticketsOf(events, m.run)
  const ids = new Set(tickets.map((t) => t.id))
  const since = sinceOf(events, ids)
  const log = readPipeline(m.pipelinePath)
  const actions = watch({
    events,
    tickets,
    checks: checkRecords(log, ids, since),
    flakes: passFlakes(log, ids, since),
    onMain: (test) => onMainLine(m, test),
    run: m.run,
    limitMs: m.limitMs,
  })
  return { events, tickets, actions }
}

/** A ticket id can repeat across boards, so only what came after the run's first ticket counts. */
const sinceOf = (events: BoardEvent[], ids: Set<string>): string =>
  events.find((e) => e.type === 'ticket.planned' && ids.has((e.payload as BoardEventMap['ticket.planned']).id))?.at ?? ''

/**
 * Look at the run and do what needs no session: give what is new to the ticket that waits, and
 * tell the person the rest. Returns the findings that get a new ticket, each for `judgeFinding`.
 * `doneChecks`: the checks of the run's merged tickets, whose static ones a ticket takes with it.
 */
export function lookAtRun(m: Monitor, doneChecks: () => string[]): Finding[] {
  const { events, tickets, actions } = look(m)
  return actions.flatMap((a): Finding[] => {
    if (a.act === 'file') return [a]
    if (a.act === 'tell') tell(m, a)
    else {
      const open = tickets.find((t) => t.id === a.ticket)!
      // The waiting ticket keeps the words of its agent, with the new numbers.
      const { title, text } = ticketOf(m, a, checksOf(a, doneChecks), wordsOf(events, a.ticket))
      rewriteTicket(m.cwd, { open, title, text, ...('tests' in a ? { flaky: a.tests } : {}), boardPath: m.boardPath })
    }
    return []
  })
}

/** The words of the agent that judged the ticket's finding. */
function wordsOf(events: BoardEvent[], ticket: string): Judged | undefined {
  const last = events.findLast((e) => e.type === 'run.judged' && (e.payload as BoardEventMap['run.judged']).ticket === ticket)
  return (last?.payload as BoardEventMap['run.judged'] | undefined)?.judged
}

const checksOf = (a: Found, doneChecks: () => string[]): string[] => [
  ...new Set([...('tests' in a ? a.cmds : [a.cmd]), ...doneChecks().filter(isStaticCheck)]),
]

/** The ticket of a finding, with the agent's words when there are any. */
function ticketOf(m: Monitor, a: Found, checks: string[], words?: Judged): { title: string; text: string; judged?: Judged } {
  const compose = (j?: Judged) =>
    'tests' in a ? flakyTicket({ tests: a.tests, checks, judged: j }) : slowTicket({ ...a, limitMs: m.limitMs, checks, judged: j })
  return words ? fitted(words, compose) : compose()
}

/** Why the ticket checks refuse the agent's words: the failures that the template alone does
 *  not have. */
function refusal(m: Monitor, a: Found, checks: string[], j: Judgement): string | undefined {
  const failed = (t: { text: string }) => checkTicketFile('00.md', t.text).checks.filter((c) => !c.ok)
  const own = new Set(failed(ticketOf(m, a, checks)).map((c) => c.check))
  const why = failed(ticketOf(m, a, checks, judged(j))).filter((c) => !own.has(c.check))
  return why.length ? why.map((c) => `${c.check}: ${c.detail}`).join('; ') : undefined
}

export type JudgeLimits = { timeoutMs?: number; silenceMs: number; signal?: AbortSignal }
type Answer = { judgement: Judgement } | { error: string }

/**
 * Have one finding judged by a short agent session, then act on the answer: file the ticket with
 * the agent's words, or record that no ticket can fix it. A session that fails, times out or
 * gives no answer that can be filed loses nothing: the program files its own template. A stopped
 * session files nothing, and the next run finds the same signal in the record. Returns the cost.
 */
export async function judgeFinding(m: Monitor, finding: Finding, doneChecks: () => string[], o: JudgeLimits): Promise<number> {
  let costUsd = 0
  const answer = await askAgent(m, finding, checksOf(finding, doneChecks), o, (usd) => (costUsd += usd)).catch(
    (e): Answer => ({ error: e instanceof Error ? e.message : String(e) }),
  )
  if (o.signal?.aborted) return costUsd
  // The run went on while the session read, so the ticket takes the finding as it is now.
  const now = look(m).actions.find((a): a is Finding => a.act === 'file' && a.key === finding.key)
  if (now) settle(m, now, answer, checksOf(now, doneChecks))
  return costUsd
}

/** One ticket of the monitor, placed on the board. */
function file(m: Monitor, a: Finding, t: { title: string; text: string }): string {
  const flaky = 'tests' in a ? { of: a.of, flaky: a.tests } : {}
  const id = fileMonitorTicket(m.cwd, {
    g: m.graph(),
    run: m.run,
    key: a.key,
    title: t.title,
    text: t.text,
    ...flaky,
    boardPath: m.boardPath,
  })
  console.error(`  run monitor: \`${a.key}\`: it filed ${id}`)
  return id
}

function settle(m: Monitor, a: Finding, answer: Answer, checks: string[]): void {
  const record = (o: Omit<BoardEventMap['run.judged'], 'run' | 'key'>) =>
    appendBoard('run.judged', { run: m.run, key: a.key, ...o }, { path: m.boardPath })
  if ('error' in answer) {
    const id = file(m, a, ticketOf(m, a, checks))
    tell(m, {
      act: 'tell',
      key: `unjudged:${a.key}`,
      text: `No agent judged \`${a.key}\`: ${answer.error}. The run monitor filed ${id} from its template.`,
    })
    return
  }
  const j = answer.judgement
  const skipped = 'tests' in a ? a.tests.filter((t) => !j.file || j.skip.includes(t)) : []
  const kept = 'tests' in a ? { ...a, tests: a.tests.filter((t) => !skipped.includes(t)) } : a
  const none = !j.file || ('tests' in kept && !kept.tests.length)
  if (none) {
    record({ why: j.why, ...(skipped.length ? { skipped } : { closed: true as const }) })
    tell(m, {
      act: 'tell',
      key: `dropped:${a.key}${skipped.length ? `:${skipped[0]}` : ''}`,
      text: `An agent judged \`${a.key}\` and filed no ticket: ${j.why}`,
    })
    return
  }
  const t = ticketOf(m, kept, checks, judged(j))
  const id = file(m, kept, t)
  record({ why: j.why, ticket: id, judged: t.judged, ...(skipped.length ? { skipped } : {}) })
  if (skipped.length)
    tell(m, {
      act: 'tell',
      key: `dropped:${a.key}:${skipped[0]}`,
      text: `No ticket takes the flaky test(s) ${skipped.join(', ')}: ${j.why}`,
    })
}

/** The session, in a tree of the main line with the evidence beside it. A first answer that
 *  cannot be filed gets one second try, with no tools. */
async function askAgent(m: Monitor, a: Finding, checks: string[], o: JudgeLimits, spent: (usd: number) => void): Promise<Answer> {
  const repo = m.repo ?? m.cwd
  const sessionDir = join(m.cwd, '.werk', 'runs', `${safe(m.run)}-monitor`)
  const tree = mkdtempSync(join(tmpdir(), 'werk-monitor-wt-'))
  try {
    const tip = await mainLineTip(repo, m.mainLine ?? MAIN_LINE)
    const add = await runGit(repo, ['worktree', 'add', '--detach', tree, tip])
    if (add.code !== 0) return { error: `no tree of the main line to read: ${add.stderr.trim()}` }
    mkdirSync(sessionDir, { recursive: true })
    const files = writeEvidence(m, a, join(tree, EVIDENCE_DIR)).map((f) => relative(tree, f))
    const session = async (prompt: string, tools: string[]) => {
      const name = `monitor-judge-${readdirSync(sessionDir).filter((f) => f.endsWith('.jsonl')).length + 1}`
      const transcript = join(sessionDir, `${name}.jsonl`)
      const out = await sessionStep(m.cwd, { sessionDir, ticket: m.run, name, pipelinePath: m.pipelinePath }, transcript, () =>
        runHeadless(tree, prompt, {
          timeoutMs: Math.min(o.timeoutMs ?? MONITOR_SESSION_MS, MONITOR_SESSION_MS),
          silenceMs: o.silenceMs,
          signal: o.signal,
          tools,
          onlyTools: true,
          role: 'monitor-judge',
          logPath: transcript,
        }),
      )
      spent(out.costUsd ?? 0)
      return out
    }
    console.error(`  run monitor: an agent judges \`${a.key}\`...`)
    const prompt =
      'tests' in a
        ? flakyPrompt({ tests: a.tests, cmds: a.cmds, files })
        : slowPrompt({
            cmd: a.cmd,
            medianS: seconds(a.medianMs),
            timesS: a.times.map(seconds),
            lineS: seconds(MONITOR_LINE * m.limitMs),
            limitS: seconds(m.limitMs),
            slow: a.slow.slice(0, 20),
            files,
          })
    let out = await session(prompt, JUDGE_TOOLS)
    for (let second = false; ; second = true) {
      if (out.error) return { error: `the session failed: ${out.error}` }
      const judgement = parseJudgement(out.result ?? '')
      const why = !judgement
        ? 'the answer is not the JSON object with every field'
        : judgement.file
          ? refusal(m, a, checks, judgement)
          : undefined
      if (judgement && !why) return { judgement }
      if (second) return { error: `its answer cannot be filed: ${why}` }
      out = await session(rewritePrompt({ answer: out.result ?? '', why: why! }), [])
    }
  } finally {
    // #build-folder-reap
    reap([tree])
    const removed = await runGit(repo, ['worktree', 'remove', '--force', tree])
    if (removed.code !== 0) {
      rmSync(tree, { recursive: true, force: true })
      await runGit(repo, ['worktree', 'prune'])
    }
  }
}

const safe = (run: string) => run.replace(/[^A-Za-z0-9_.-]+/g, '-')
const seconds = (ms: number) => Math.round(ms / 1000)

/** Copy what the run has on record about the finding into `dir`, and return the files. A slow
 *  check: its last green output. Flaky tests: for each, the latest red output that names it. */
function writeEvidence(m: Monitor, a: Finding, dir: string): string[] {
  mkdirSync(dir, { recursive: true })
  const events = readBoard(m.boardPath)
  const ids = new Set(ticketsOf(events, m.run).map((t) => t.id))
  const since = sinceOf(events, ids)
  const checks = readPipeline(m.pipelinePath).flatMap((e) =>
    e.type === 'step.ended' && e.payload.step === 'check' && e.at >= since && ids.has((e.payload as BuildStepEnded).ticket)
      ? [e.payload as BuildStepEnded]
      : [],
  )
  const onDisk = (file: string | undefined) => (file && existsSync(join(m.cwd, file)) ? [join(m.cwd, file)] : [])
  if (!('tests' in a)) {
    const full = events.flatMap((e) => {
      const p = e.payload as BoardEventMap['run.full-suite']
      if (e.type !== 'run.full-suite' || p.run !== m.run) return []
      return (p.checks ?? []).flatMap((c) => (c.cmd === a.cmd && c.ok ? onDisk(c.file) : []))
    })
    // A record with no full-run output still has the outputs of the passes and merges.
    const green = full.at(-1) ?? checks.flatMap((c) => (c.name === a.cmd && c.result === 'ok' ? onDisk(c.file) : [])).at(-1)
    if (!green) return []
    copyFileSync(green, join(dir, 'green-run.txt'))
    return [join(dir, 'green-run.txt')]
  }
  const mainDir = join(m.cwd, '.werk', 'runs', `${safe(m.run)}-main`)
  const red = [
    ...(existsSync(mainDir) ? readdirSync(mainDir).map((f) => join(mainDir, f)) : []),
    ...checks.flatMap((c) => (c.result === 'red' ? onDisk(c.file) : [])),
  ].reverse()
  const left = new Set(a.tests)
  const written: string[] = []
  for (const source of red) {
    if (!left.size) break
    const output = readFileSync(source, 'utf8')
    const here = redTestsIn(output)
      .map(testKey)
      .filter((t) => left.has(t))
    if (!here.length) continue
    for (const t of here) left.delete(t)
    const file = join(dir, `red-${written.length + 1}.txt`)
    writeFileSync(file, (failureLines(output) ?? output).slice(-RED_OUTPUT))
    written.push(file)
  }
  return written
}

/**
 * #build-run-monitor: a full run on the main line was red. File one ticket for the red main line,
 * or give the new failures to the one that waits. `full`: the event of this run, before it is on
 * the board. `covered`: the tickets whose merges this run is the first to test. Returns the id
 * of a new ticket.
 */
export function repairRedMain(
  m: Monitor,
  o: {
    full: BoardEventMap['run.full-suite']
    failed: Array<{ cmd: string; tail: string; output?: string; limit?: true }>
    covered: string[]
    ticket: Pick<ParsedTicket, 'cites' | 'touches'>
  },
): string | undefined {
  const past = readBoard(m.boardPath)
  const events: BoardEvent[] = [
    ...past,
    { seq: past.length + 1, at: new Date().toISOString(), actor: 'agent', type: 'run.full-suite', payload: o.full },
  ]
  const tickets = ticketsOf(events, m.run)
  const verdict = redMain({ events, tickets, run: m.run, limitMs: m.limitMs, commit: o.full.commit, failed: o.failed, covered: o.covered })
  if (verdict.act === 'none') return undefined
  if (verdict.act === 'tell') {
    if (!past.some((e) => e.type === 'run.monitor' && (e.payload as BoardEventMap['run.monitor']).key === verdict.key)) tell(m, verdict)
    return undefined
  }
  const open = verdict.act === 'evidence' ? tickets.find((t) => t.id === verdict.ticket) : undefined
  const id = fileRedCheckFollowUp(m.cwd, {
    g: m.graph(),
    of: open?.followUpOf ?? o.full.ticket,
    run: m.run,
    failed: o.failed.filter((c) => verdict.cmds.includes(c.cmd)),
    ticket: o.ticket,
    boardPath: m.boardPath,
    ...(open ? { open } : {}),
  })
  return open ? undefined : id
}
