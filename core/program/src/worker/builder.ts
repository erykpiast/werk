import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FREE_PASS_CAP, type Grade, REPEAT_STOP, RETRY_CAP } from '@werk/board'
import {
  agentProjectEnv,
  branchName,
  builderPrompt,
  CONFLICT_LIMIT,
  classifyFailure,
  endedOffline,
  factsOfStep,
  failureText,
  fingerprintOf,
  moneyVerdict,
  OUTSIDE_LIMIT,
  overseerFailure,
  redIds,
  runSteps,
  sameAreaTwice,
  sameElsewhere,
  sessionTag,
  ticketWord,
  usd,
  withRepeatWarning,
} from '@werk/build'
import { agentEnv } from '../launcher.ts'
import { mapPaths } from '../mapfolder.ts'
import { runAgent } from './agent.ts'
import { CoreGone, withPass } from './client.ts'
import type { WorkerContext } from './context.ts'
import './grade-step.ts'
import './review-step.ts'
import './visual-step.ts'
import './held-step.ts'
import { startAuthor } from './held-author.ts'
import { type PassContext, passSteps } from './pass-steps.ts'
import type { HeldRange } from './ports.ts'
import { overseerFor } from './overseer.ts'
import { createScratch, projectSettings, type Scratch } from './scratch.ts'
import {
  branchExists,
  commitAll,
  freeBranch,
  GitFailure,
  gitMust,
  isAncestor,
  mergeIn,
  removeWorktree,
  tipOf,
  worktreeFrom,
  worktreeOnBranch,
} from './repo.ts'

/**
 * How a build ended, and so which column the ticket is in: merging for a green build, ready for a broken one, blocked for a stuck one. Archived and stopped leave it where it is.
 * A build that ended outside its code, on free passes at their ceiling or on git under load, leaves the ticket in ready and makes the run wait for a healthy machine (#build-watchdog).
 */
export type BuildEnd = 'merging' | 'ready' | 'blocked' | 'outside' | 'archived' | 'stopped'

/** The class of a pass that the overseer ended. A silent or frozen session is free, and a loop or a session that reached its cap counts against the cap (#build-retry-cap). */
const overseenClass = (why: 'silent' | 'frozen' | 'cap' | 'looping'): string => (why === 'silent' || why === 'frozen' ? 'silent' : 'looping')

/** A ticket whose build broke twice in one run of the loop is parked, so a break that repeats cannot loop for ever. */
const BREAK_LIMIT = 2

/**
 * The builder loop for one ticket (#build-ticket): one worktree, then fresh passes until the checks are green, the cap is spent or the build ends another way.
 * Each pass starts a fresh agent, commits what it left, and runs the steps in rank order (#build-stateless).
 */
export async function buildTicket(ctx: WorkerContext, id: string): Promise<BuildEnd> {
  const { client } = ctx
  const before = await client.ticket(id)
  const brief = await client.brief(id)
  const branch = branchName(id)
  // A build whose process died continues: the same build, with its obligation and its cap, from the pass after the dead one (#build-died).
  const died = before.died
  const build = died ? before.builds : before.builds + 1
  const word = ticketWord(id)
  const buildStep = `${word}.b${build}`
  const worktree = mkdtempSync(join(tmpdir(), 'werk-wt-'))
  // Each pass of the build gets an empty folder of its own for the screenshots of its browser tests, outside the worktree (#pipe-visual-shots).
  const shotsRoot = mkdtempSync(join(tmpdir(), 'werk-shots-'))
  // The tree has its own range of ports, and the builder has a map of its own for scratch runs of werk. Both go when the build ends.
  let held: HeldRange | undefined
  let scratch: Scratch | undefined
  // The step author starts with the builder and writes the ticket's held-out steps while the builder builds (#val-heldout-steps).
  const authorStop = new AbortController()
  let steps: ReturnType<typeof startAuthor> | undefined
  const started = Date.now()

  const abort = new AbortController()
  let ended: 'archived' | 'stopped' | undefined
  const onStop = () => {
    ended ??= 'stopped'
    abort.abort()
  }
  if (ctx.signal.aborted) onStop()
  abort.signal.addEventListener('abort', () => authorStop.abort(), { once: true })
  ctx.signal.addEventListener('abort', onStop, { once: true })
  // The loop reads the board about once a second, and an archive of its ticket ends the build (#build-archive-ends).
  const watcher = setInterval(() => {
    client
      .ticket(id)
      .then((ticket) => {
        if (ticket.archived && ended === undefined) {
          ended = 'archived'
          abort.abort()
        }
      })
      .catch(() => {})
  }, 1000)

  const move = (to: string, maker: string, reason: string, extra: Record<string, unknown> = {}) =>
    client.record({ type: 'board:moved', id, to, maker, reason, ...extra })
  const finish = async (end: BuildEnd, result: string, cause?: string) => {
    await client.stepEnd(buildStep, {
      wallMs: Date.now() - started,
      result,
      ...(result === 'red' ? { gate: 'build', cause: cause ?? 'code' } : {}),
    })
    return end
  }
  const park = async (reason: string) => {
    await move('blocked', 'builder-loop', reason)
    return finish('blocked', 'red', 'code')
  }
  // A build that ends outside its code goes back to ready and the run waits for a healthy machine. The third such end parks the ticket (#build-watchdog).
  const outside = async (reason: string): Promise<BuildEnd> => {
    const count = (ctx.outside.get(id) ?? 0) + 1
    ctx.outside.set(id, count)
    if (count >= OUTSIDE_LIMIT) return park(`stuck: ${count} builds ended outside the ticket's code, the last on ${reason}`)
    await move('ready', 'builder-loop', `ended outside its code: ${reason}`)
    await finish('outside', 'red', 'env')
    return 'outside'
  }

  try {
    const ports = ctx.ports.claim(`build of ${id}`)
    held = ports
    const scratchMap = await createScratch()
    scratch = scratchMap
    // A ticket that came back from the merge queue is in building already.
    if (before.column === 'ready') await move('building', 'trigger', 'the run builds it')
    try {
      const tip = tipOf(ctx.repo, ctx.main)
      const hasBranch = branchExists(ctx.repo, branch)
      let failure = ctx.returned.get(id) ?? died?.failure
      ctx.returned.delete(id)
      // The worktree of the dead process still holds the branch: it goes, and what it did not commit with it.
      if (died && hasBranch) freeBranch(ctx.repo, branch)
      if (hasBranch && isAncestor(ctx.repo, tip, branch)) worktreeOnBranch(ctx.repo, worktree, branch)
      else if (hasBranch && failure !== undefined) {
        // The branch came back from the merge queue: the main line's tip is merged into it, and a conflict is left open for the pass to resolve (#build-conflict).
        worktreeOnBranch(ctx.repo, worktree, branch)
        const merged = mergeIn(worktree, tip, `werk: merge the main line into ${id}`)
        if (!merged.clean) {
          ctx.conflicts.set(id, (ctx.conflicts.get(id) ?? 0) + 1)
          failure = failureText('the merge of the main line into the branch', `conflict in ${merged.files.join(', ')}\n${merged.output}`)
        }
      } else worktreeFrom(ctx.repo, worktree, branch, tip)

      // The first grade of a build starts from the ticket's last grade, and each later grade of the build from the one before it (#build-findings-ledger).
      const ledger: { grade?: Grade } = before.lastGrade ? { grade: before.lastGrade } : {}
      // A build reviews twice at most (#pipe-review-limit).
      const reviews = { done: 0, advice: '' }
      // The start of a build opens its card obligation, before any code is written. Each build opens its own (#build-card-obligation). A build that continues after a death keeps both.
      let obligation = `build-${word}-${Date.now()}`
      if (died) {
        obligation = died.obligation ?? obligation
        // The steps that the dead process left open end red, with no time and no cost (#build-died).
        for (const open of [`${buildStep}.p${died.pass}.agent`, `${buildStep}.p${died.pass}`])
          await client.stepEnd(open, { wallMs: 0, result: 'red', gate: 'agent', cause: 'died' }).catch((error) => {
            if (error instanceof CoreGone) throw error
          })
      } else {
        await client.record({ type: 'board:build-started', id, branch, cap: RETRY_CAP })
        await client.record({ type: 'board:obligation-opened', id, obligation, cards: brief.cards.map((card) => card.id) })
        await client.stepStart(buildStep, 'build', `build ${build} of ${id}`)
      }
      steps = startAuthor({
        client,
        harness: ctx.harness,
        runner: ctx.runner,
        root: ctx.root,
        word,
        ticket: id,
        brief,
        buildStep,
        range: ports,
        logBase: join(mapPaths(ctx.root).folder, 'transcripts', `${ctx.run}.${word}.b${build}`),
        signal: authorStop.signal,
      })

      // A decision pass follows a spec gap that a builder named, or findings in one area in two passes in a row (#build-missing-decision).
      let decisionPass: { question?: string } | undefined
      let lastLines: string[] = []
      for (let pass = died ? died.pass + 1 : 1; ; pass++) {
        const now = await client.ticket(id)
        if (now.spent >= now.cap) return await park(`stuck: ${now.cap} failed passes use the retry cap`)
        if (now.repeat >= REPEAT_STOP) return await park('stuck: no progress, the same code and the same failures again after a warning')
        if ((ctx.conflicts.get(id) ?? 0) >= CONFLICT_LIMIT) return await park(`stuck: the merge conflicted ${CONFLICT_LIMIT} times in a row`)
        if (now.free >= FREE_PASS_CAP) return await outside(`${FREE_PASS_CAP} passes that failed for causes outside the ticket's code`)
        if (ended) break

        const tag = sessionTag(ctx.run, id, build, pass)
        const passStep = `${buildStep}.p${pass}`
        const passStarted = Date.now()
        // Every step that this pass starts carries its number.
        const passClient = withPass(client, pass)
        await passClient.stepStart(passStep, 'pass', `pass ${pass}`, buildStep)

        // The first repeat of a failure tells the pass to take a different approach (#build-no-progress).
        const failureForPass = withRepeatWarning(failure, now.repeat)
        const log = join('transcripts', `${tag}.jsonl`)
        await client.record({ type: 'board:session-started', id, session: tag, pid: process.pid, log })
        const agentStep = `${passStep}.agent`
        await passClient.stepStart(agentStep, 'agent', `builder pass ${pass}`, passStep)
        const agentStarted = Date.now()
        // Every decision that a builder of the run recorded binds this pass and its grader (#build-agent-decisions).
        const decisions = (await client.board()).decisions.filter((decision) => decision.run === ctx.run)
        const builderEnv = agentProjectEnv({
          base: agentEnv(process.env, scratchMap.bin),
          project: projectSettings(ctx.root),
          inProject: true,
          range: ports,
        })
        const transcript = join(mapPaths(ctx.root).folder, 'transcripts', `${tag}`)
        const overseer = overseerFor({
          harness: ctx.harness,
          runner: ctx.runner,
          cwd: worktree,
          env: builderEnv,
          brief: brief.text,
          logBase: transcript,
        })
        const agent = await runAgent({
          overseer,
          harness: ctx.harness,
          runner: ctx.runner,
          cwd: worktree,
          env: builderEnv,
          prompt: builderPrompt({
            ticket: brief.text,
            stories: brief.stories,
            cards: brief.cards,
            checks: brief.checks,
            ports,
            ticketId: id,
            obligation,
            decisions,
            index: brief.index,
            pass,
            ...(decisionPass === undefined ? {} : { decisionPass }),
            ...(failureForPass === undefined ? {} : { failure: failureForPass }),
          }),
          tag,
          log: join(mapPaths(ctx.root).folder, log),
          signal: abort.signal,
        })
        await client.record({ type: 'board:session-ended', id, session: tag })
        // A session that ends on a connection error while the status says down is offline, and its pass is free (#build-offline-class).
        const agentOffline =
          !agent.ok &&
          !agent.aborted &&
          endedOffline(ctx.connection(), {
            ...(agent.error === undefined ? {} : { error: agent.error }),
            silent: agent.ended?.why === 'silent' || agent.ended?.why === 'frozen',
          })
        await client.stepEnd(agentStep, {
          wallMs: Date.now() - agentStarted,
          result: agent.ok ? 'green' : 'red',
          ...(agent.ok ? {} : { gate: 'agent', cause: agentOffline ? 'offline' : agent.ended ? overseenClass(agent.ended.why) : 'infra' }),
          cost: { usd: agent.costUsd, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
        })
        // An archive commits nothing of the pass. A stop keeps the work on the branch for the next build (#build-ticket).
        if (ended === 'archived') break
        commitAll(worktree, `werk build ${id}: pass ${pass}`)
        if (ended) break

        let red:
          | { failure: string; class: string; gate: string; lines?: string[]; ids?: string[]; exhausted?: boolean; offline?: boolean; name: string }
          | undefined
        const record: PassContext['record'] = { flaky: [], masked: [], deferred: [] }
        // The main line's current tip goes into the branch before any check, so the checks and judges see the tree the merge queue will check (#build-tip-in).
        const tipNow = tipOf(ctx.repo, ctx.main)
        const tipIn =
          agent.ok && !agent.ended && !isAncestor(worktree, tipNow, 'HEAD')
            ? mergeIn(worktree, tipNow, `werk: merge the main line into ${id}`)
            : undefined
        // A pass that the overseer ended commits its edits and skips the checks (#build-overseer-silence, #build-overseer-loop).
        // A silent session while the status says down is offline, not silent (#build-offline-class).
        if (agent.ended && !agentOffline)
          red = { failure: overseerFailure(agent.ended.why, agent.ended.detail), class: overseenClass(agent.ended.why), gate: 'agent', name: 'agent' }
        else if (tipIn && !tipIn.clean) {
          ctx.conflicts.set(id, (ctx.conflicts.get(id) ?? 0) + 1)
          red = {
            failure: failureText('the merge of the main line into the branch', `conflict in ${tipIn.files.join(', ')}\n${tipIn.output}`),
            class: 'conflict',
            gate: 'merge',
            name: 'merge',
          }
        } else if (!agent.ok)
          red = {
            failure: failureText('the agent', agent.error ?? 'it ended without a result'),
            class: 'infra',
            gate: 'check',
            name: 'agent',
            ...(agentOffline ? { offline: true } : {}),
          }
        else {
          const shots = join(shotsRoot, `p${pass}`)
          mkdirSync(shots)
          const outcome = await runSteps(passSteps.list(), {
            client: passClient,
            runner: ctx.runner,
            cwd: worktree,
            checks: brief.checks,
            step: passStep,
            signal: abort.signal,
            range: ports,
            harness: ctx.harness,
            repo: ctx.repo,
            main: ctx.main,
            ticket: id,
            pass,
            brief,
            env: builderEnv,
            overseer: overseerFor({
              harness: ctx.harness,
              runner: ctx.runner,
              cwd: worktree,
              env: builderEnv,
              brief: brief.text,
              logBase: join(mapPaths(ctx.root).folder, 'transcripts', `${tag}.grader`),
              role: 'grader',
            }),
            logBase: join(mapPaths(ctx.root).folder, 'transcripts', `${tag}.grader`),
            ledger,
            reviews,
            shots,
            baseline: ctx.baseline,
            connection: ctx.connection,
            record,
            lastCounted: now.spent + 1 >= now.cap,
            held: { root: ctx.root, word, steps: () => steps ?? Promise.resolve([]) },
            decisions,
          })
          if (ended) break
          red = outcome.red && { ...outcome.red, gate: outcome.red.name }
        }

        // The class is set from facts: the first that fits, in the order of the failure record (#build-failure-record).
        let classed: { class: string; fingerprint: string; ids: string[] } | undefined
        if (red) {
          const ids = redIds({
            step: red.name,
            ...(red.ids === undefined ? {} : { ids: red.ids }),
            ...(red.lines === undefined ? {} : { lines: red.lines }),
          })
          const others = (await client.board()).tickets
            .filter((t) => t.id !== id && t.lastRed !== undefined)
            .map((t) => t.lastRed as { at: string; ids: string[] })
          const tree = gitMust(worktree, ['rev-parse', 'HEAD^{tree}'])
          classed = {
            class: classifyFailure({
              ...factsOfStep(red.class),
              ...(red.exhausted ? { exhausted: true } : {}),
              ...(red.offline ? { offline: true } : {}),
              elsewhere: sameElsewhere(ids, others, Date.now()),
            }),
            fingerprint: fingerprintOf(tree, ids),
            ids,
          }
        }

        // The cause that the builder of this pass named is kept as a hint on the pass. It never decides the class and never makes the pass free (#build-dispute-no-record-keeps-class).
        const after = await client.ticket(id)
        const namedNow = after.named !== undefined && after.named.passes === after.passes ? after.named : undefined
        await client.record({
          type: 'board:pass-ended',
          id,
          pass,
          result: red ? 'red' : 'green',
          cost: agent.costUsd,
          ...(namedNow ? { hint: namedNow.cause } : {}),
          ...(classed ? { class: classed.class, fingerprint: classed.fingerprint, ids: classed.ids } : {}),
          ...(red?.lines === undefined ? {} : { lines: red.lines }),
          ...(agent.samples === undefined ? {} : { samples: agent.samples, failedSamples: agent.failedSamples ?? 0 }),
          ...(record.flaky.length > 0 ? { flaky: record.flaky } : {}),
          ...(record.masked.length > 0 ? { masked: record.masked } : {}),
        })
        await client.stepEnd(passStep, {
          wallMs: Date.now() - passStarted,
          result: red ? 'red' : 'green',
          ...(red && classed ? { gate: red.gate, cause: classed.class } : {}),
        })
        // After each pass the ticket's total across its builds is held against the two money lines (#build-budget-money, #build-budget-money-hard).
        const money = await client.board()
        const total = money.tickets.find((t) => t.id === id)
        const verdict = moneyVerdict(
          total?.cost ?? 0,
          money.tickets.filter((t) => t.column === 'done').map((t) => t.cost),
        )
        if (verdict.flagged && total && !total.overBudget)
          await client.record({ type: 'board:over-budget', id, total: total.cost, line: verdict.flag })
        // The arbiter could not rank the options of a question: the build ends on it, and the run parks the ticket (#build-arbiter).
        if (red && record.blocked) return await park(`stuck: a person must answer: ${record.blocked.question}`)
        // The next pass is a decision pass after a spec gap, or when the failed lines share an area with the pass before (#build-missing-decision).
        decisionPass = undefined
        if (red) {
          if (namedNow?.cause === 'spec-gap') decisionPass = { ...(namedNow.question === undefined ? {} : { question: namedNow.question }) }
          else if (record.unanswered?.[0] !== undefined) decisionPass = { question: record.unanswered[0] }
          else if (red.lines !== undefined && sameAreaTwice(lastLines, red.lines)) decisionPass = {}
        }
        lastLines = red?.lines ?? []
        // A green pass goes to the merge queue; only a pass that is red ends the build at the ceiling.
        if (red && verdict.stopped)
          return await park(`stuck: money ceiling, the builds cost ${usd(total?.cost ?? 0)}, past the stop line of ${usd(verdict.stop)}`)
        if (!red) {
          await move('merging', 'builder-loop', 'the checks are green', { branch })
          // The small gaps that the last counted pass merged with become a follow-up that waits for this ticket (#build-grade-defer).
          if (record.deferred.length > 0) {
            const filed = await client.followUpGaps(id, record.deferred, brief.checks).then(
              (made) => `follow-up ${made}`,
              (error) => {
                if (error instanceof CoreGone) throw error
                return `no follow-up: ${(error as Error).message}`
              },
            )
            ctx.log(
              `${id}: merged on its last counted pass with ${record.deferred.length} small gap${record.deferred.length === 1 ? '' : 's'}: ${filed}`,
            )
          }
          return await finish('merging', 'green')
        }
        failure = red.failure
      }
      return await finish(ended as BuildEnd, 'stopped')
    } catch (error) {
      if (error instanceof CoreGone) throw error
      if (error instanceof GitFailure) {
        const now = await client.ticket(id)
        if (now.session) await client.record({ type: 'board:session-ended', id, session: now.session.id })
        if (now.column !== 'building') throw error
        return await outside(`git under load: ${error.message}`)
      }
      const reason = `the build broke: ${(error as Error).message}`
      const count = (ctx.breaks.get(id) ?? 0) + 1
      ctx.breaks.set(id, count)
      const now = await client.ticket(id)
      if (now.session) await client.record({ type: 'board:session-ended', id, session: now.session.id })
      if (now.column !== 'building') throw error
      if (count >= BREAK_LIMIT) {
        await move('blocked', 'builder-loop', `stuck: ${reason}`)
        return 'blocked'
      }
      await move('ready', 'builder-loop', reason)
      return 'ready'
    }
  } finally {
    clearInterval(watcher)
    // An author that is still writing is stopped with the build.
    authorStop.abort()
    await steps
    ctx.signal.removeEventListener('abort', onStop)
    removeWorktree(ctx.repo, worktree)
    rmSync(shotsRoot, { recursive: true, force: true })
    scratch?.dispose()
    held?.release()
  }
}
