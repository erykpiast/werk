/**
 * The per-option build runner. See #align-build-options.
 *
 * The unit is an **option**, not a sample: a fork clusters N plan-rung samples into two or
 * three choices, and this builds exactly one artifact per choice, in parallel. The fan-out
 * lives here, in code, not in nested subagents — the prototyper agent picks the tier per
 * option and calls this once; it does not spawn a subagent per option itself.
 *
 * Two tiers, picked per option per #align-build-tier, extended from a sample to a
 * built option:
 *   - 'output'   the option only produces an artifact from the checkout as it stands. A
 *                private scratch directory, no git operation at all.
 *   - 'worktree' the option must change tracked files. A throwaway git worktree per
 *                #align-ephem, diffed to a `.patch` and removed afterward — always, even on a
 *                timeout or an error.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve as absolute } from 'node:path'
import { fromProject, journal, keepFile, safeAppend, werkOf } from './journal.ts'
import { trackProcess } from './journal-process.ts'
import type { ProcessProbe } from './overseer.ts'
import { frozenNote } from './overseer-text.ts'
import { buildRulesFor } from './build-rules.ts'
import { agentEnv, instructionArgs, modelArgs } from './instructions.ts'
import type { AgentRole } from './instructions.ts'
import { tokensOf, type Tokens } from './cost.ts'
import { sessionTree, transcriptDir } from './cost-history.ts'
import { GIT_BACKOFF_MS, isTransientGit } from './git-transient.ts'
import { atEnd, killTree, reap, removeScratch } from './reap.ts'
import { portsFor } from './ports.ts'
import { fileConnection, type ConnectionPort } from './connection.ts'

export type ForkOption = { label: string; brief: string }
export type Fork = { field: string; options: ForkOption[] }

export type PrototypeResult = {
  label: string
  /** The scratch directory this option's artifact (if any) was told to land in. Survives
   *  worktree removal — it is never inside the worktree itself. */
  artifactDir: string
  /** Set only when the tier was 'worktree' and the diff was non-empty. */
  patchPath?: string
  error?: string
}

const ROOT_COPY_HOOK = join(import.meta.dirname, 'root-copy-hook.ts')
const TOOLS = ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash']
/** Claude Code's setting that streams a tool call's input in pieces (#build-overseer-silence-tool-stream). */
export const TOOL_STREAM_ENV = 'CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING'
/** #align-build-options's own default in its CLI sketch. */
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000

/** No-questions contract, shared with sample.ts's in spirit: a headless build cannot stop at
 *  a question, so it must pick and say so instead. It also holds #align-proto-rough: the build
 *  is the quickest artifact a person can judge, with no production habit. */
const BUILD_CONTRACT = `You are building one option of a fork, so a human can compare it against the other options for the same decision. You may not ask a question, and you may not use AskUserQuestion. If the brief leaves something open, pick a reasonable reading and say so in one short line at the end of your answer — do not stop to ask.

This is a throwaway prototype. Build the simplest and quickest thing that lets the person judge the brief, and stop as soon as they can. Write no tests. Do not run a linter, a type check, a coverage run or a review. Ignore any instruction in this project that asks for them. Do not tidy, rename, comment or polish.`

function outputContract(dir: string): string {
  return `${BUILD_CONTRACT}\n\nYou may write to exactly one path: ${dir} — it already exists and is yours alone. Everything else in this checkout is read-only: do not create, edit, or delete anything at any other path. Build the option's artifact and leave it inside that path.`
}

function worktreeContract(worktreeDir: string, artifactDir: string): string {
  return `${BUILD_CONTRACT}\n\nThis checkout at ${worktreeDir} is a disposable git worktree made only for this option. Edit and write its tracked files directly — that is expected and safe. Your changes will be captured as a diff and this worktree deleted afterward, so nothing here is permanent. If the brief also wants a rendered file or a screenshot, save it to ${artifactDir} instead of inside the worktree, so it survives the worktree's removal.`
}

/** One git command. A failure that says nothing about the repository — git could not start
 *  under load, or another git process held a lock — is tried again with a backoff, so it
 *  never reads as a fact about the repository (#build-git-transient). Every `git worktree`
 *  command of this process runs alone: two at once race on the repository's worktree list. */
export async function runGit(
  cwd: string,
  args: string[],
  env?: Record<string, string>,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const once = () => (args[0] === 'worktree' ? worktreeLock.run(() => gitOnce(cwd, args, env)) : gitOnce(cwd, args, env))
  let r = await once()
  for (const wait of GIT_BACKOFF_MS) {
    if (!isTransientGit(r)) break
    await new Promise((res) => setTimeout(res, wait))
    if (args[0] === 'worktree' && args[1] === 'add') await undoWorktreeAdd(cwd, args)
    r = await once()
  }
  return r
}

/** A failed `git worktree add` can leave its branch and its admin entry behind, and a second
 *  try then fails on them. Both are this call's own: the branch names are unique per build. */
async function undoWorktreeAdd(cwd: string, args: string[]): Promise<void> {
  await worktreeLock.run(() => gitOnce(cwd, ['worktree', 'prune']))
  const b = args.indexOf('-b')
  if (b > 0 && args[b + 1]) await gitOnce(cwd, ['branch', '-D', args[b + 1]])
  const dir = args.filter((a, i) => i > 1 && !a.startsWith('-') && args[i - 1] !== '-b')[0]
  if (dir) rmSync(join(dir, '.git'), { force: true })
}

const worktreeLock = mutex()

function mutex() {
  let tail: Promise<unknown> = Promise.resolve()
  return {
    run<T>(f: () => Promise<T>): Promise<T> {
      const next = tail.then(f, f)
      tail = next.catch(() => undefined)
      return next
    },
  }
}

function gitOnce(cwd: string, args: string[], env?: Record<string, string>): Promise<{ code: number; stdout: string; stderr: string }> {
  const since = Date.now()
  return new Promise((done) => {
    // #prin-log: one line for each git command. A short output is kept, so commit ids are read.
    const resolve = (r: { code: number; stdout: string; stderr: string }) => {
      const out = r.stdout.trim()
      const failure = r.code === 0 ? undefined : r.stderr.trim()
      journal('git', {
        args,
        cwd,
        code: r.code,
        ms: Date.now() - since,
        out: out.length <= 200 ? out || undefined : undefined,
        stderr: failure,
      })
      done(r)
    }
    const proc = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: env ? { ...process.env, ...env } : undefined })
    let stdout = ''
    let stderr = ''
    proc.stdout.on('data', (d) => (stdout += d))
    proc.stderr.on('data', (d) => (stderr += d))
    proc.on('error', (e) => resolve({ code: -1, stdout, stderr: e.message }))
    proc.on('exit', (code) => resolve({ code: code ?? -1, stdout, stderr }))
  })
}

/** One headless `claude -p` build. Returns an error string, or undefined on a clean exit. */
async function runClaude(cwd: string, brief: string, contract: string, timeoutMs: number, logPath: string): Promise<string | undefined> {
  return (await runHeadless(cwd, `${contract}\n\nBrief:\n${brief}`, { timeoutMs, logPath, role: 'prototyper' })).error
}

/**
 * #agent-root-copy-hook: the settings that give a session the hook which reads each shell
 * command before it runs and refuses a copy of the root folder. Passed as flag settings, so
 * the hook holds whatever the settings files say and whatever the input mode is.
 */
export function rootCopyHookArgs(): string[] {
  const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
  const command = `${quote(process.execPath)} ${quote(ROOT_COPY_HOOK)}`
  const settings = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command }] }] } }
  return ['--settings', JSON.stringify(settings)]
}

/**
 * #pipe-judge-read-only: the arguments that make `tools` the whole tool set of a session.
 * `--tools` names the only built-in tools that exist; `--restricted` ignores the user, project
 * and local settings files, so no allow rule there widens the list; `--strict-mcp-config`
 * loads no MCP server. With no permission prompt tool, the runtime refuses every call that
 * `--allowedTools` does not allow, and no ask reaches the overseer.
 */
export function onlyToolArgs(tools: string[]): string[] {
  const names = [...new Set(tools.map((t) => t.replace(/\(.*$/, '')))]
  return ['--restricted', '--strict-mcp-config', '--tools', names.join(',')]
}

/** What one headless session gave back. `result`, `costUsd` and `turns` come from the final
 *  `result` event of the stream. */
export type HeadlessResult = {
  error?: string
  stdout: string
  result?: string
  costUsd?: number
  /** The whole session's tokens by kind, from the same event (#ui-measure-units). */
  tokens?: Tokens
  turns?: number
  /** The session's id, from the result event. */
  sessionId?: string
  /** The responses the cost covers, and the subagents and forks among them (#ms-cost-tree). */
  responses?: number
  subagents?: number
  /** The overseer cancelled it: no event for `silenceMs` (#build-overseer-silence). */
  silent?: boolean
  /** The overseer cancelled it at the wall-clock cap, after its last stretch (#build-overseer-loop). */
  timedOut?: boolean
  /** The connection to the provider was down when it ended on a connection error or on silence:
   *  why. Set by the build, which reads the connection status (#build-offline). */
  offline?: string
  /** The caller's signal cancelled it. */
  stopped?: boolean
}

/**
 * The session's cost counts every subagent and fork it started, not only its main thread
 * (#ms-cost-tree). The result event holds the main thread, so the sum comes from the
 * transcripts. A session whose transcripts are gone keeps the figure of the result event.
 */
function addTree(out: HeadlessResult, cwd: string): void {
  if (!out.sessionId) return
  let tree: ReturnType<typeof sessionTree>
  try {
    tree = sessionTree(transcriptDir(realpathSync(cwd)), out.sessionId)
  } catch {
    return
  }
  if (!tree || (tree.subagents === 0 && out.costUsd !== undefined)) return
  out.costUsd = Math.max(tree.costUsd, out.costUsd ?? 0)
  out.tokens = tree.tokens
  out.responses = tree.responses
  out.subagents = tree.subagents
}

/** #prin-log: Claude Code deletes its own session files after a time, so the transcripts of
 *  the session's subagents are copied into the journal folder when the session ends. */
function keepSubagents(cwd: string, session: string | undefined, werk: string | undefined): void {
  if (!session) return
  try {
    const dir = join(transcriptDir(realpathSync(cwd)), session, 'subagents')
    if (!existsSync(dir)) return
    for (const f of readdirSync(dir)) keepFile(join('sessions', session, f), readFileSync(join(dir, f), 'utf8'), { werk })
  } catch (e) {
    journal('transcript.failed', { session, error: e }, { werk })
  }
}

/** A permission ask the agent made, and the overseer's answer (#build-overseer-asks). */
export type AskAnswer = { allow: boolean; message: string }
export type OnAsk = (ask: { tool: string; input: Record<string, unknown> }) => Promise<AskAnswer>

/** How the overseer reads a tool call that is still running (#build-overseer-inflight). */
export type InflightWatch = {
  probe: ProcessProbe
  /** No CPU change in the call's process tree and no new line on the stream for this long: the
   *  call is frozen. */
  flatMs: number
  /** How often the probe samples while a call runs. */
  everyMs: number
}

/** The most stretches of the wall-clock cap that one session runs, the first included: three
 *  more after the first, so a session ends at four times the cap at most (#build-overseer-loop). */
export const MAX_STRETCHES = 4

/** A user message that Claude Code writes when a Stop hook sends the agent back to work. */
export function isHookFeedback(content: unknown): boolean {
  const texts =
    typeof content === 'string' ? [content] : Array.isArray(content) ? content.map((c) => (c?.type === 'text' ? String(c.text) : '')) : []
  return texts.some((t) => t.startsWith('Stop hook feedback:'))
}

/** One headless `claude -p` run, shared with the build loop (src/loop.ts) and the planner.
 *
 * It runs with `--output-format stream-json --verbose`. Every line of the stream is appended
 * to `logPath` the moment it arrives, so a reader can tail the file for a live view, and is
 * handed to `onEvent`. The final `result` event gives the answer, the cost and the turns.
 *
 * Three things end a session early, each a parameter so a test can set it to milliseconds:
 * the wall-clock cap `timeoutMs`, `silenceMs` with no new event (#build-overseer-silence,
 * #build-overseer-silence), and `signal`.
 *
 * Two overseer parts are optional:
 *
 * - `inflight`: a tool call that started and has no result yet is not silence. The probe
 *   reads its process tree instead; CPU time that stays flat for `flatMs`, with no new line on
 *   the stream in that time, means frozen, and
 *   the call's processes are killed. The agent gets the kill as the call's result and goes
 *   on. A frozen call with no process of its own is silence after all. A probe that cannot
 *   read the process table proves nothing: the sample is skipped, and the wall-clock cap is
 *   the stop (#build-overseer-inflight). At the end the session records its probe counts.
 * - `onAsk`: the session runs with `--permission-prompt-tool stdio`, and every `can_use_tool`
 *   request is answered by `onAsk`.
 *
 * With either part on, or with a `command`, the prompt goes in on stdin as stream-json, where
 * the answers go too.
 * With `inflight` on, werk also registers a PostToolUse and a PostToolUseFailure hook in the
 * `initialize` control request: the CLI asks werk about each finished call, and for a call werk
 * killed the answer is the evidence, as `additionalContext` on the call's result.
 *
 * Every overseer act is a `werk_overseer` line in the same event stream: an ask, a frozen
 * call, a silence cancel, a wall-clock cancel (#build-overseer). */
export async function runHeadless(
  cwd: string,
  prompt: string,
  opts: {
    timeoutMs: number
    logPath: string
    /** A slash command that follows the prompt in the same first message. Claude Code reads a
     *  command from the message's last text block and hands the blocks before it to the model
     *  as they are, so the prompt reaches the model once. A command written in front of the
     *  prompt takes all of it as its argument, which Claude Code writes out a second time in
     *  the skill's text (#build-implement). */
    command?: string
    /** The job of this agent, in its environment (#how-agent-role). */
    role: AgentRole
    tools?: string[]
    /** The tool list is the whole tool set: no other tool exists in the session, whatever the
     *  settings files allow. A judge reads only (#pipe-judge-read-only). */
    onlyTools?: boolean
    extraArgs?: string[]
    onEvent?: (event: any) => void
    silenceMs?: number
    signal?: AbortSignal
    env?: Record<string, string>
    /** The session's own `werk` command: its folder, first on PATH, and the map it names
     *  (#build-session-werk). */
    werk?: { bin: string; log: string }
    inflight?: InflightWatch
    /** Asked when the wall-clock cap is reached: the reason to run another stretch, or nothing
     *  to end the session (#build-overseer-loop). */
    moreTime?: () => string | undefined
    onAsk?: OnAsk
    /** Append the werk agent instructions to the system prompt (#agents-instructions). */
    instructions?: boolean
    /** The session is alone in `cwd`, so what runs there when it ends is its own and goes too
     *  (#build-agent-reap). Leave it out where other sessions share the folder. */
    ownTree?: boolean
    /** The status of the connection to the model provider. The project's status file when left out. */
    connection?: ConnectionPort
  },
): Promise<HeadlessResult> {
  // #build-offline: no model session starts while the connection to the provider is down.
  if (!(await (opts.connection ?? fileConnection()).wait(opts.signal))) return { stdout: '', error: 'stopped', stopped: true }
  // #build-tree-ports: every session in a tree, a judge too, starts servers with the tree's
  // range, and the sessions of one tree share it. With every range held the session does not
  // start: a session with no range would take fixed ports and break the checks beside it.
  let ports: Record<string, string>
  try {
    ports = portsFor(cwd)
  } catch (e) {
    return { error: `no port range for the session: ${e instanceof Error ? e.message : String(e)}`, stdout: '' }
  }
  // #build-agent-reap: a temp folder of the session's own, as its temporary directory, so the
  // scratch folders it makes and the processes it leaves in them are found when it ends.
  const tmp = mkdtempSync(join(tmpdir(), 'werk-agent-tmp-'))
  const clear = () => {
    reap([tmp, ...(opts.ownTree ? [cwd] : [])])
    removeScratch(tmp)
  }
  const gone = atEnd(clear)
  try {
    return await headless(cwd, prompt, { ...opts, env: { ...ports, ...opts.env, TMPDIR: tmp } })
  } finally {
    gone()
    clear()
  }
}

function headless(cwd: string, prompt: string, opts: Parameters<typeof runHeadless>[2]): Promise<HeadlessResult> {
  const { timeoutMs, logPath } = opts
  return new Promise((done) => {
    // #prin-log: the journal of the project the transcript belongs to.
    const at = { werk: werkOf(absolute(logPath)) }
    const since = Date.now()
    const transcript = fromProject(absolute(logPath), at.werk)
    const resolve = (r: HeadlessResult) => {
      const { costUsd, tokens, turns, error, sessionId } = r
      const about = { role: opts.role, transcript, ms: Date.now() - since, costUsd, tokens, turns, error, session: sessionId }
      journal('session.ended', about, at)
      keepSubagents(cwd, sessionId, at.werk)
      done(r)
    }
    try {
      // A session that reuses a transcript's name starts it again. The earlier one is kept.
      const earlier = existsSync(logPath) ? readFileSync(logPath, 'utf8') : ''
      if (earlier) keepFile(join('overwritten', `${Date.now()}-${basename(logPath)}`), earlier, at)
      writeFileSync(logPath, '')
    } catch (e) {
      // A log write failing must not hide the build's own result.
      journal('transcript.failed', { transcript, error: e }, at)
    }
    if (opts.signal?.aborted) return resolve({ error: 'stopped before it started', stdout: '', stopped: true })
    // An empty tool list is a model call with no tools at all: a classifier, a step author.
    const tools = opts.tools ?? TOOLS
    const toolArgs = tools.length ? [...(opts.onlyTools ? onlyToolArgs(tools) : []), '--allowedTools', ...tools] : ['--tools', '']
    // Prompt first: --allowedTools is variadic and swallows anything after it. With asks on,
    // the prompt goes in on stdin instead, where the answers to the asks go too.
    const stdin = !!(opts.onAsk || opts.inflight || opts.command)
    const input = stdin ? ['--input-format', 'stream-json', ...(opts.onAsk ? ['--permission-prompt-tool', 'stdio'] : [])] : [prompt]
    // Partial messages stream the model's tokens, a long file write included, so the silence
    // limit sees a model that is still writing (#build-overseer-silence). They keep it armed and
    // go nowhere else: not to the log, not to onEvent.
    // #agents-build-rule-titles: a stage agent gets the project's build-rule titles, with the
    // instructions or alone. The map is the one the agent's own werk command writes to.
    const rules = buildRulesFor(opts.role, opts.werk?.log ?? opts.env?.WERK_LOG)
    const system = opts.instructions ? instructionArgs(cwd, '', rules) : rules ? ['--append-system-prompt', rules] : []
    const args = [
      '--print',
      ...input,
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      ...modelArgs(opts.role),
      ...system,
      ...rootCopyHookArgs(),
      ...(opts.extraArgs ?? []),
      ...toolArgs,
    ]
    const proc = spawn('claude', args, {
      cwd,
      stdio: [stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      // #build-overseer-silence-tool-stream: a tool call's input streams as the model writes it,
      // so a long file write keeps the silence clock armed.
      env: agentEnv(opts.role, { [TOOL_STREAM_ENV]: '1', ...opts.env }, opts.werk?.bin),
    })
    journal('session.started', { role: opts.role, cwd, transcript, child: proc.pid, prompt, command: opts.command }, at)
    // The prompt is on the session's own line, so the process line does not hold it twice.
    const shown = args.map((a) => (a === prompt ? '(the prompt of the session)' : a))
    trackProcess(proc, { what: 'agent', cmd: 'claude', args: shown, cwd, ...at })
    const out: HeadlessResult = { stdout: '' }
    let partial = ''
    /** #pipe-agent-answer-before-hook: the agent's last text, and that text frozen at the first
     *  hook feedback. What the agent writes after the feedback answers the hook, not the prompt. */
    let lastText: string | undefined
    let answer: string | undefined
    let err = ''
    let ended: 'timeout' | 'silence' | 'stopped' | undefined
    let silenceWhy: string | undefined
    // #build-folder-reap: a session that werk ends loses its whole process tree, the tool calls
    // that left its group too. After the agent is gone, only the folders can find them.
    const end = (why: 'timeout' | 'silence' | 'stopped') => {
      if (ended) return
      ended = why
      killTree(proc.pid)
    }
    const gone = atEnd(() => killTree(proc.pid))
    const record = (event: object) => {
      const e = { type: 'werk_overseer', at: new Date().toISOString(), ...event }
      safeAppend(logPath, JSON.stringify(e) + '\n')
      journal('overseer', { transcript, ...event }, at)
      opts.onEvent?.(e)
    }
    const write = (o: object) => {
      if (proc.stdin?.writable) proc.stdin.write(JSON.stringify(o) + '\n')
    }
    // #build-overseer: every overseer act is a werk_overseer line, a cancel included.
    const cancel = (why: 'timeout' | 'silence', event: object) => {
      if (ended) return
      record(event)
      end(why)
    }
    // #build-overseer-inflight: the hooks that let werk add the evidence to a killed call's result.
    const HOOK = 'werk_frozen'
    if (opts.inflight) {
      const hooks = [{ hookCallbackIds: [HOOK] }]
      write({
        type: 'control_request',
        request_id: 'werk-init',
        request: { subtype: 'initialize', hooks: { PostToolUse: hooks, PostToolUseFailure: hooks } },
      })
    }
    if (stdin) {
      const content = [prompt, ...(opts.command ? [opts.command] : [])].map((text) => ({ type: 'text', text }))
      write({ type: 'user', message: { role: 'user', content } })
    }

    // The tool calls that started and have no result yet (#build-overseer-inflight).
    const running = new Map<string, { name: string; input: unknown; at: number }>()
    // #build-overseer-inflight: the last line on the stream. While a call runs the agent is quiet,
    // so a line is output of the work in flight: a subagent's message, or a new call starting.
    let streamAt = 0
    // The calls werk killed, by tool_use_id, with the note the agent gets as part of the result.
    const killed = new Map<string, string>()
    // #build-overseer-loop: the cap is a checkpoint. A session that the progress classifier
    // last judged not looping gets another stretch, up to MAX_STRETCHES in all (#build-overseer-loop).
    let stretch = 1
    const onCap = () => {
      const why = stretch < MAX_STRETCHES ? opts.moreTime?.() : undefined
      if (why === undefined)
        return cancel('timeout', { kind: 'timeout', timeoutMs, act: 'cancel the session', ...(stretch > 1 ? { stretches: stretch } : {}) })
      stretch++
      record({ kind: 'extend', stretch, reason: why, act: `run another ${timeoutMs}ms` })
      timer = setTimeout(onCap, timeoutMs)
    }
    let timer = setTimeout(onCap, timeoutMs)
    let silence: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      if (opts.silenceMs === undefined) return
      if (silence) clearTimeout(silence)
      silence = setTimeout(() => {
        // A running call is not silence: the probe decides about it.
        if (opts.inflight && running.size > 0) return arm()
        cancel('silence', { kind: 'silence', silenceMs: opts.silenceMs, act: 'cancel the session' })
      }, opts.silenceMs)
    }
    // #build-overseer-silence: the clock starts at the agent's first event, not at spawn. A
    // start that never ends is still stopped by the wall-clock timer above.

    let probe: ReturnType<typeof setInterval> | undefined
    // #build-overseer-inflight: every sample the probe took, and the ones that failed.
    const probes = { samples: 0, failed: 0 }
    if (opts.inflight) {
      const w = opts.inflight
      let last: { cpuMs: number; changed: number } | undefined
      let sampling = false
      probe = setInterval(async () => {
        if (running.size === 0 || sampling || ended || proc.pid === undefined) {
          if (running.size === 0) last = undefined
          return
        }
        sampling = true
        try {
          const s = await w.probe.sample(proc.pid)
          probes.samples++
          // #build-overseer-inflight: a failed read is unknown. It cancels nothing, and the flat
          // window starts again at the next read that works.
          if (s.error !== undefined) {
            probes.failed++
            last = undefined
            const call = [...running.values()].at(-1)
            record({ kind: 'probe-failed', tool: call?.name, error: s.error })
            return
          }
          const now = Date.now()
          if (!last || s.cpuMs !== last.cpuMs || streamAt > last.changed) last = { cpuMs: s.cpuMs, changed: now }
          if (now - last.changed < w.flatMs) return
          const [id, call] = [...running.entries()].at(-1)!
          const evidence = { cpuMs: s.cpuMs, flatMs: now - last.changed, pids: s.pids, runningMs: now - call.at }
          if (s.pids.length === 0) {
            silenceWhy = `a ${call.name} call froze with no process of its own`
            record({ kind: 'frozen', tool: call.name, input: call.input, evidence, act: 'cancel the session' })
            return end('silence')
          }
          record({ kind: 'frozen', tool: call.name, input: call.input, evidence, act: 'kill the call' })
          // Before the kill: the CLI asks the hook as soon as the call ends.
          killed.set(id, frozenNote({ tool: call.name, evidence }))
          for (const pid of s.pids) {
            try {
              process.kill(pid, 'SIGTERM')
            } catch {
              // Gone already.
            }
          }
          last = { cpuMs: s.cpuMs, changed: now }
        } finally {
          sampling = false
        }
      }, w.everyMs)
    }

    const onAbort = () => end('stopped')
    opts.signal?.addEventListener('abort', onAbort)
    const ask = async (requestId: string, request: any) => {
      const tool = String(request?.tool_name ?? '')
      const input = (request?.input ?? {}) as Record<string, unknown>
      const a = await opts.onAsk!({ tool, input })
      record({ kind: 'ask', tool, input, allow: a.allow, comment: a.message })
      const response = a.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: a.message, interrupt: false }
      write({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } })
    }
    /** #build-overseer-inflight: a finished call. A call werk killed gets the evidence as extra
     *  context on its result; any other call gets an empty answer, so the CLI never waits. */
    const hook = (requestId: string, request: any) => {
      const id = String(request?.tool_use_id ?? request?.input?.tool_use_id ?? '')
      const note = killed.get(id)
      killed.delete(id)
      const event = String(request?.input?.hook_event_name ?? 'PostToolUse')
      const response = note ? { hookSpecificOutput: { hookEventName: event, additionalContext: note } } : {}
      write({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } })
    }
    const line = (text: string) => {
      if (!text.trim()) return
      streamAt = Date.now()
      let event: any
      try {
        event = JSON.parse(text)
      } catch {
        event = undefined
      }
      if (event?.type === 'stream_event') return
      out.stdout += text + '\n'
      // #prin-log: each transcript line holds the time it arrived.
      const timed = event && !event.at && !event.timestamp ? text.replace(/^\{(?=")/, `{"at":"${new Date().toISOString()}",`) : text
      safeAppend(logPath, timed + '\n')
      if (event === undefined) return
      if (event?.type === 'control_request' && event.request?.subtype === 'can_use_tool' && opts.onAsk) {
        void ask(String(event.request_id), event.request)
      }
      if (event?.type === 'control_request' && event.request?.subtype === 'hook_callback' && event.request.callback_id === HOOK) {
        hook(String(event.request_id), event.request)
      }
      const content = Array.isArray(event?.message?.content) ? event.message.content : []
      if (event?.type === 'assistant') {
        for (const c of content)
          if (c?.type === 'tool_use') running.set(String(c.id), { name: String(c.name), input: c.input, at: Date.now() })
        const text = content
          .filter((c: any) => c?.type === 'text')
          .map((c: any) => String(c.text))
          .join('\n')
        if (text.trim()) lastText = text
      }
      if (event?.type === 'user') {
        for (const c of content) if (c?.type === 'tool_result') running.delete(String(c.tool_use_id))
        if (answer === undefined && isHookFeedback(event.message?.content)) answer = lastText
      }
      if (event?.type === 'result') {
        const reply = typeof event.result === 'string' ? event.result : undefined
        out.result = answer ?? reply
        out.costUsd = event.total_cost_usd
        if (event.usage) out.tokens = tokensOf(event.usage)
        out.turns = event.num_turns
        if (typeof event.session_id === 'string') out.sessionId = event.session_id
        if (event.is_error) out.error = reply || event.subtype || 'the agent reported an error'
        // With input on stdin the CLI waits for the next turn; there is none.
        proc.stdin?.end()
      }
      opts.onEvent?.(event)
    }
    proc.stdout!.on('data', (d) => {
      arm()
      partial += d
      const lines = partial.split('\n')
      partial = lines.pop() ?? ''
      for (const l of lines) line(l)
    })
    proc.stderr!.on('data', (d) => (err += d))
    proc.stdin?.on('error', () => {
      // The CLI exited before it read an answer. Its exit says why.
    })
    const finish = () => {
      gone()
      clearTimeout(timer)
      if (silence) clearTimeout(silence)
      if (probe) clearInterval(probe)
      opts.signal?.removeEventListener('abort', onAbort)
      if (probes.samples > 0) record({ kind: 'probes', ...probes })
    }
    proc.on('error', (e) => {
      finish()
      resolve({ ...out, error: e.message })
    })
    proc.on('exit', (code) => {
      finish()
      if (partial) line(partial)
      addTree(out, cwd)
      if (ended === 'timeout') return resolve({ ...out, error: `killed after ${timeoutMs * stretch}ms wall-clock cap`, timedOut: true })
      if (ended === 'silence') return resolve({ ...out, error: silenceWhy ?? `cancelled: no event for ${opts.silenceMs}ms`, silent: true })
      if (ended === 'stopped') return resolve({ ...out, error: 'stopped', stopped: true })
      if (code !== 0) return resolve({ ...out, error: err.trim().slice(-2000) || out.error || `exit ${code}` })
      resolve(out)
    })
  })
}

async function runOutputOption(cwd: string, opt: ForkOption, artifactDir: string, timeoutMs: number): Promise<PrototypeResult> {
  const error = await runClaude(cwd, opt.brief, outputContract(artifactDir), timeoutMs, join(artifactDir, 'agent-events.jsonl'))
  return { label: opt.label, artifactDir, error }
}

async function runWorktreeOption(
  cwd: string,
  opt: ForkOption,
  artifactDir: string,
  worktreeDir: string,
  timeoutMs: number,
): Promise<PrototypeResult> {
  let error: string | undefined
  let patchPath: string | undefined
  const add = await runGit(cwd, ['worktree', 'add', '--detach', worktreeDir, 'HEAD'])
  if (add.code !== 0) {
    return { label: opt.label, artifactDir, error: `git worktree add failed: ${add.stderr.trim().slice(-2000) || add.stdout.trim()}` }
  }
  try {
    error = await runClaude(
      worktreeDir,
      opt.brief,
      worktreeContract(worktreeDir, artifactDir),
      timeoutMs,
      join(artifactDir, 'agent-events.jsonl'),
    )
    // Stage everything, including new files, so the patch is the option's whole change —
    // not just what happened to already be tracked before the build ran.
    await runGit(worktreeDir, ['add', '-A'])
    const diff = await runGit(worktreeDir, ['diff', '--cached'])
    if (diff.stdout.trim()) {
      patchPath = join(artifactDir, 'option.patch')
      writeFileSync(patchPath, diff.stdout)
    }
  } finally {
    // #align-ephem: the worktree is always removed, including on a timeout or an error above —
    // never left behind for the next run to trip over.
    reap([worktreeDir])
    const removed = await runGit(cwd, ['worktree', 'remove', '--force', worktreeDir])
    if (removed.code !== 0) {
      try {
        rmSync(worktreeDir, { recursive: true, force: true })
        await runGit(cwd, ['worktree', 'prune'])
      } catch {
        // Best-effort cleanup only; the error already on this result is the one that matters.
      }
    }
  }
  return { label: opt.label, artifactDir, patchPath, error }
}

/** Build every option of one fork, concurrently. #align-build-options: one artifact per
 *  option, never one per sample — `fork.options` is already the clustered set. */
export async function prototype(
  cwd: string,
  fork: Fork,
  opts: { tier?: 'output' | 'worktree'; timeoutMs?: number; runId?: string } = {},
): Promise<PrototypeResult[]> {
  const tier = opts.tier ?? 'output'
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const runId = opts.runId ?? String(Date.now())
  return Promise.all(
    fork.options.map((opt, i) => {
      const artifactDir = join(tmpdir(), `werk-prototype-${runId}-${i}`)
      mkdirSync(artifactDir, { recursive: true })
      if (tier === 'output') return runOutputOption(cwd, opt, artifactDir, timeoutMs)
      const worktreeDir = join(tmpdir(), `werk-prototype-wt-${runId}-${i}`)
      return runWorktreeOption(cwd, opt, artifactDir, worktreeDir, timeoutMs)
    }),
  )
}
