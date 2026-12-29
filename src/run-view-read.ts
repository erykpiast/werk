/**
 * The reads behind the run view: the board log, the pipeline log, the held-out evidence, the
 * planner's cards and the session transcripts. See #ui-board. The folds are in run-view.ts.
 *
 * A transcript of an ended session never changes, so its model and its verdict are read once.
 * A log that did not change since the last request is not parsed again.
 */
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { foldBoard, readBoard, type Board, type BoardEvent } from './board.ts'
import { evidenceDir, type EvidenceIndex } from './heldout-evidence.ts'
import { readPipeline, type PipelineEvent } from './pipeline.ts'
import { finalOf, modelOf, overseerVerdict, parseTranscript, type OverseerVerdict, type Transcript } from './run-session.ts'
import {
  factsOf,
  foldRunView,
  foldSessions,
  runsOf,
  stepDetail,
  passesOf,
  passHistory,
  type PlanCard,
  type RunInput,
  type RunView,
  type Session,
  type StepDetail,
  type StepId,
} from './run-view.ts'

/** The init lines of a builder list every tool and subagent before the first model id. */
const HEAD_BYTES = 100_000

export type RunReadOptions = {
  boardPath: string
  pipelinePath: string
  cwd: string
  alive: (pid: number) => boolean
  now?: () => Date
}

/** A session of a step's table, with what its transcript says about it. */
export type SessionRow = Session & { verdict?: OverseerVerdict; wrote?: string[]; findings?: number }

export function runReader(o: RunReadOptions) {
  const cached = new Map<string, { stamp: string; value: unknown }>()
  const stamp = (path: string) => {
    try {
      const s = statSync(path)
      return `${s.size}:${s.mtimeMs}`
    } catch {
      return ''
    }
  }
  const read = <T>(path: string, load: () => T): T => {
    const at = stamp(path)
    const hit = cached.get(path)
    if (hit && hit.stamp === at) return hit.value as T
    const value = load()
    cached.set(path, { stamp: at, value })
    return value
  }
  const boardOf = () =>
    read<{ board: Board; events: BoardEvent[] }>(o.boardPath, () => {
      const events = readBoard(o.boardPath)
      return { board: foldBoard(events), events }
    })
  const pipelineOf = () => read<PipelineEvent[]>(o.pipelinePath, () => readPipeline(o.pipelinePath))

  /** The path of a transcript, only when it lies inside the project. */
  const inside = (file: string | undefined) => {
    if (!file) return undefined
    const path = isAbsolute(file) ? file : resolve(o.cwd, file)
    return path.startsWith(`${resolve(o.cwd)}${sep}`) && existsSync(path) ? path : undefined
  }

  /** The model of each ended or running transcript, by the file name its events give. A file
   *  with no model yet is read again. */
  const models = new Map<string, string>()
  const verdicts = new Map<string, OverseerVerdict>()
  const head = (path: string) => {
    const fd = openSync(path, 'r')
    try {
      const buf = Buffer.alloc(HEAD_BYTES)
      return buf.toString('utf8', 0, readSync(fd, buf, 0, HEAD_BYTES, 0))
    } finally {
      closeSync(fd)
    }
  }
  function modelsOf(events: PipelineEvent[]) {
    for (const e of events) {
      if (e.type !== 'step.ended') continue
      const p = e.payload as { step?: string; file?: string }
      if (p.step !== 'session' || !p.file || models.has(p.file)) continue
      const path = inside(p.file)
      if (path) models.set(p.file, modelOf(head(path)) ?? '')
    }
    return models
  }

  const planCards = (run: string): PlanCard[] => {
    const out: PlanCard[] = []
    const seen = new Set<string>()
    for (const name of [`${run}.decisions.json`, `${run}.ticket-decisions.json`]) {
      const path = join(o.cwd, '.werk', 'specs', name)
      if (!existsSync(path)) continue
      let list: unknown
      try {
        list = JSON.parse(readFileSync(path, 'utf8'))
      } catch {
        continue
      }
      for (const c of Array.isArray(list) ? list : []) {
        const id = String(c?.id ?? c?.decision ?? '')
        const title = String(c?.title ?? c?.rule ?? c?.question ?? '')
        if (!title || seen.has(id || title)) continue
        seen.add(id || title)
        out.push({
          id,
          title,
          ...(c.why || c.reason ? { why: String(c.why ?? c.reason) } : {}),
          ...(c.body ? { body: String(c.body) } : {}),
        })
      }
    }
    return out
  }

  /** The passes of the final held-out run, oldest first. */
  const evidence = (run: string): EvidenceIndex[] => {
    const dir = evidenceDir(o.cwd, run)
    if (!existsSync(dir)) return []
    const all = readdirSync(dir)
      .filter((label) => label.startsWith('final-'))
      .flatMap((label) => {
        const file = join(dir, label, 'index.json')
        if (!existsSync(file)) return []
        try {
          return [read<EvidenceIndex>(file, () => JSON.parse(readFileSync(file, 'utf8')) as EvidenceIndex)]
        } catch {
          return []
        }
      })
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    return passesOf(all)
  }

  const input = (run: string): RunInput => {
    const { board, events } = boardOf()
    const pipeline = pipelineOf()
    return {
      run,
      board,
      boardEvents: events,
      events: pipeline,
      evidence: evidence(run),
      planCards: planCards(run),
      alive: o.alive,
      now: (o.now?.() ?? new Date()).toISOString(),
      models: modelsOf(pipeline),
    }
  }

  const verdictOf = (s: Session): OverseerVerdict | undefined => {
    const path = inside(s.file)
    if (!path) return undefined
    let v = verdicts.get(path)
    if (!v) {
      v = overseerVerdict(s.file!, finalOf(readFileSync(path, 'utf8').split('\n')))
      if (s.state !== 'run') verdicts.set(path, v)
    }
    return v
  }

  const writes = new Map<string, { wrote: string[]; findings?: number }>()
  const writesOf = (s: Session, run: string) => {
    const path = inside(s.file)
    if (!path) return undefined
    let v = writes.get(path)
    if (!v) {
      const t = parseTranscript(readFileSync(path, 'utf8'), { run, keep: 0, findings: s.step === 'plan.review' })
      v = { wrote: t.wrote, ...(t.findings ? { findings: t.findings.length } : {}) }
      if (s.state !== 'run') writes.set(path, v)
    }
    return v
  }

  return {
    runs: () => runsOf(boardOf().board),

    /** The newest pass of the final held-out run of `run`, and each step's result in every pass. */
    heldout(run: string) {
      const passes = evidence(run)
      const last = passes.at(-1)
      return last ? { ...last, history: passHistory(passes) } : undefined
    },

    map: (run: string): RunView => foldRunView(input(run)),

    step(run: string, step: StepId): Omit<StepDetail, 'sessions'> & { sessions?: SessionRow[] } {
      const out = stepDetail(input(run), step)
      const sessions = out.sessions?.map((s): SessionRow => {
        if (step === 'build.overseer') {
          const verdict = verdictOf(s)
          return verdict ? { ...s, verdict } : s
        }
        if (step === 'plan.bodies' || step === 'plan.review') return { ...s, ...writesOf(s, run) }
        return s
      })
      return { ...out, ...(sessions ? { sessions } : {}) }
    },

    /** The sessions of one ticket: what its builds spent, apart from the overseer calls. */
    ticketSessions(run: string, ticket: string) {
      const all = foldSessions(input(run)).filter((s) => s.ticket === ticket)
      return {
        facts: factsOf(all),
        sessions: all.filter((s) => s.step !== 'build.overseer'),
        overseer: {
          calls: all.filter((s) => s.step === 'build.overseer').length,
          costUsd: all.filter((s) => s.step === 'build.overseer').reduce((a, s) => a + (s.costUsd ?? 0), 0),
        },
      }
    },

    /** One session with its log. */
    session(run: string, id: number): { session: Session; transcript?: Transcript; verdict?: OverseerVerdict } | undefined {
      const session = foldSessions(input(run)).find((s) => s.id === id)
      if (!session) return undefined
      // A running builder has no transcript named yet: its lines are in the live log.
      const path = inside(session.file)
      if (!path) return { session }
      const transcript = parseTranscript(readFileSync(path, 'utf8'), { run, keep: 300, findings: session.step === 'plan.review' })
      return {
        session: transcript.model ? { ...session, model: transcript.model } : session,
        transcript,
        ...(session.step === 'build.overseer' ? { verdict: overseerVerdict(session.file!, transcript.final) } : {}),
      }
    },
  }
}
