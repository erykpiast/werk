/**
 * Several conversations at once. See #chat-tabs.
 *
 * Each conversation is its own `Agent`, forked at a card and living in its own directory —
 * `.werk/conversations/<name>/{session,chat.jsonl}`, or `.werk` itself for the one named
 * `main` (see convos.ts). One `Asks` queue is shared by every agent this manager holds;
 * each ask names its conversation, and the pane shows it only on that tab — #chat-tabs-signal.
 *
 * Parking a conversation does not stop its child. A sweep kills the child of a conversation
 * that has stayed parked and untouched for `reapMs` — #chat-tabs-reap.
 *
 * An agent is created lazily: forking makes one immediately, but a conversation that only
 * exists on disk from a previous server run is not reconstructed until something asks for
 * it by name. Its child process is not started until the first message is sent — the same
 * laziness `Agent.start()` already had for `main`.
 */
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { Agent, type Context, type SpawnChild } from './agent.ts'
import { titlePrompt } from './convo-title.ts'
import { Asks } from './permission.ts'
import { describeConvoDisk, listConvos, MAIN } from './convos.ts'
import { dirFor, nameForCard } from './convo-names.ts'
import { ASSISTANT, kindOf, MAP_MANAGER, promptFileOf, RESERVED_NAMES, roleOf } from './convo-kinds.ts'
import { promptText } from './instructions.ts'

/** #chat-tabs-reap: how long a parked conversation may sit untouched before its child is
 *  killed. "A start, not a defended value." */
export const REAP_MS = 30 * 60_000

/** #agents-cli-serve: an environment value for a duration. Only a positive whole number counts;
 *  anything else is ignored, so the defaults of #chat-tabs-reap hold. */
export function wholeMs(v: string | undefined): number | undefined {
  return v && /^[1-9]\d*$/.test(v) ? Number(v) : undefined
}

export class ConvoManager {
  asks = new Asks()
  private agents = new Map<string, Agent>()
  private cwd: string
  private allow?: string[]
  private fresh: boolean
  private spawnListeners = new Set<(agent: Agent) => void>()
  private spawnChild?: SpawnChild
  /** Parked conversations, and when each was last touched. #chat-tabs-reap. */
  private parked = new Map<string, number>()
  private reapMs: number
  private sweeper: ReturnType<typeof setInterval>
  /** #chat-title: asks a small model for a title. Absent means no conversation is titled. */
  private titler?: (prompt: string) => Promise<string | null>
  /** Conversations with a title call in flight, and how many calls each has had. */
  private titling = new Set<string>()
  private titleTries = new Map<string, number>()

  constructor(
    cwd: string,
    allow?: string[],
    fresh = false,
    opts: { reapMs?: number; checkMs?: number; spawnChild?: SpawnChild; titler?: (prompt: string) => Promise<string | null> } = {},
  ) {
    this.cwd = cwd
    this.allow = allow
    this.fresh = fresh
    this.spawnChild = opts.spawnChild
    this.titler = opts.titler
    this.reapMs = opts.reapMs ?? REAP_MS
    // Checking once a minute is fine against 30; a test's few milliseconds check at their
    // own pace. unref: the sweep alone must never keep the process alive.
    this.sweeper = setInterval(() => this.sweep(), opts.checkMs ?? Math.min(this.reapMs, 60_000))
    this.sweeper.unref?.()
  }

  /** Called once for every agent this manager ever creates, including `main`. Wire up
   *  per-conversation broadcast here — see server.ts. */
  onSpawn(cb: (agent: Agent) => void) {
    this.spawnListeners.add(cb)
    return () => this.spawnListeners.delete(cb)
  }

  private spawn(name: string, home: string | null, forkFrom: string | null, initialContext?: Context): Agent {
    const dir = dirFor(name)
    mkdirSync(dir, { recursive: true })
    // #chat-assistant, #map-manager: the name gives the kind, and the kind gives the agent's
    // role and its own system prompt.
    const kind = kindOf(name)
    const file = promptFileOf(kind)
    const agent = new Agent(this.cwd, this.allow, name === MAIN ? this.fresh : false, this.asks, {
      name,
      dir,
      home,
      forkFrom,
      initialContext,
      spawnChild: this.spawnChild,
      role: roleOf(kind),
      system: file ? promptText(file) : undefined,
    })
    // Anything the conversation says or does counts as a touch, so a parked tab still
    // finishing a background agent is not swept the moment it goes quiet.
    agent.onMessage(() => this.touch(name))
    agent.onStatus(() => this.touch(name))
    agent.onBackground(() => this.touch(name))
    // #chat-title: the first turn that ends names the conversation.
    agent.onStatus((s) => {
      if (s.state === 'idle') void this.maybeTitle(agent)
    })
    this.agents.set(name, agent)
    for (const cb of this.spawnListeners) cb(agent)
    return agent
  }

  /** The conversation every reference implicitly means before a fork exists. */
  main(): Agent {
    return this.agents.get(MAIN) ?? this.spawn(MAIN, null, null)
  }

  /** #chat-assistant-tab: the project's one assistant conversation, made on first use. */
  assistant(): Agent {
    return this.agents.get(ASSISTANT) ?? this.spawn(ASSISTANT, null, null)
  }

  /** #map-manager: the project's one map manager conversation, made on first use. */
  mapManager(): Agent {
    return this.agents.get(MAP_MANAGER) ?? this.spawn(MAP_MANAGER, null, null)
  }

  /** The names a new conversation may not take: the live ones, the ones on disk, and the
   *  names that give a special kind. */
  private taken(): Set<string> {
    return new Set([...this.agents.keys(), ...listConvos().map((c) => c.name), ...RESERVED_NAMES])
  }

  /** A live agent by name, or one rebuilt from its own directory on disk — its session file
   *  is what a restart resumes, no different from `main` resuming across a server restart. */
  ensure(name: string): Agent {
    const live = this.agents.get(name)
    if (live) return live
    if (name === MAIN) return this.main()
    if (name === ASSISTANT) return this.assistant()
    if (name === MAP_MANAGER) return this.mapManager()
    const disk = describeConvoDisk(name)
    if (!disk) throw new Error(`no conversation named "${name}"`)
    return this.spawn(name, disk.home, disk.forkFrom ?? null)
  }

  get(name: string): Agent | undefined {
    return this.agents.get(name)
  }

  list(): Agent[] {
    return [...this.agents.values()]
  }

  /**
   * Fork `from`'s current session into a new conversation rooted at `atCard`. #chat-tabs-fork:
   * `--fork-session` is the child's own launch flag, applied on this new agent's first
   * start — see Agent.start().
   */
  fork(from: string, atCard: string): Agent {
    const parent = this.ensure(from)
    const source = parent.forkSource()
    // #chat-tabs-fork: nothing to copy, so the fork opens an empty tab on the card.
    if (!source) return this.startEmpty(atCard)
    // A folder from an earlier server run holds a session too. Reusing its name would resume
    // that old conversation instead of forking this one.
    const name = nameForCard(atCard, this.taken())
    const child = this.spawn(name, atCard, source, parent.context())
    // #chat-tabs-fork: the fork runs on the parent's model, not the default. The child
    // has no process yet, so setModel only records it for the first start.
    const { model, advisor, effort } = parent.modelSetting()
    child.setModel(model, advisor, effort)
    child.noteFork(parent)
    return child
  }

  /** #werk-mc-empty-control: a new conversation at `atCard` with no parent session. Its
   *  first message starts a session with no history. */
  startEmpty(atCard: string): Agent {
    const child = this.spawn(nameForCard(atCard, this.taken()), atCard, null)
    child.noteEmptyStart()
    return child
  }

  /**
   * #chat-title: once a conversation has a first message and a reply, ask the small model for
   * its title. A failed call is tried again at the next idle moment, twice at most.
   */
  private async maybeTitle(agent: Agent) {
    if (!this.titler || agent.hasTitle() || this.titling.has(agent.name)) return
    if ((this.titleTries.get(agent.name) ?? 0) >= 2) return
    const history = agent.history()
    const first = history.find((m) => m.from === 'you' && m.text?.trim())
    const reply = history.find((m) => m.from === 'agent' && m.text?.trim())
    if (!first || !reply) return
    this.titling.add(agent.name)
    this.titleTries.set(agent.name, (this.titleTries.get(agent.name) ?? 0) + 1)
    try {
      const title = await this.titler(titlePrompt(first.text, reply.text))
      if (title) agent.setGeneratedTitle(title)
    } catch {
      // A conversation with no title still works; the next idle moment tries again.
    } finally {
      this.titling.delete(agent.name)
    }
  }

  /** #chat-title: the person's own title for a conversation. An empty one drops it. */
  rename(name: string, title: string) {
    this.ensure(name).setNamedTitle(title)
  }

  /**
   * #chat-tabs-clear: a clear leaves the conversation whole and parks it, and a new empty
   * conversation takes its place on the same home card with the same model settings. The
   * conversation without a home card is `main`: its files move to a conversation of their
   * own, and `main` starts empty again. Returns the replacement's name and the old one's.
   */
  clear(name: string): { name: string; old: string } {
    const old = this.ensure(name)
    if (old.busy) throw new Error('wait for the current turn to finish before clearing the context')
    const { model, advisor, effort } = old.modelSetting()
    if (old.home) {
      const child = this.startEmpty(old.home)
      child.setModel(model, advisor, effort)
      this.park(name)
      return { name: child.name, old: name }
    }
    const archived = nameForCard(name, this.taken())
    old.stop()
    this.agents.delete(name)
    const to = dirFor(archived)
    mkdirSync(to, { recursive: true })
    for (const file of ['session', 'chat.jsonl', 'subagents.jsonl', 'settings.json']) {
      const from = join(dirFor(name), file)
      if (existsSync(from)) renameSync(from, join(to, file))
    }
    const fresh = this.spawn(name, null, null)
    fresh.setModel(model, advisor, effort)
    fresh.noteEmptyStart()
    this.park(archived)
    return { name, old: archived }
  }

  /** #chat-tabs-park, #chat-tabs-park: parking hides a tab. It does not kill the child — the
   *  sweep does that once the conversation has sat parked and untouched for `reapMs`. */
  park(name: string) {
    this.parked.set(name, Date.now())
  }

  /** The tab is back on the strip. A live child is no longer a sweep target and is kept as it
   *  is. A conversation whose child was stopped gets one now, on its stored session, so it is
   *  ready before the person types (#chat-tabs-reap). */
  unpark(name: string) {
    this.parked.delete(name)
    this.agents.get(name)?.resumeNow()
  }

  isParked(name: string): boolean {
    return this.parked.has(name)
  }

  /** Restart a parked conversation's idle clock. A no-op for a visible one. */
  private touch(name: string) {
    if (this.parked.has(name)) this.parked.set(name, Date.now())
  }

  /**
   * #chat-tabs-reap: kill the child of every conversation parked and untouched for `reapMs`.
   * A running turn is never parked, but this checks anyway — and leaves a background agent
   * or an open ask alone too, since either still needs the child. The session id stays on
   * disk, so the next message resumes it with `--resume` (#chat-resume).
   */
  sweep(now = Date.now()) {
    const waiting = new Set(this.asks.open().map((a) => a.convo))
    for (const [name, since] of this.parked) {
      if (now - since < this.reapMs) continue
      const agent = this.agents.get(name)
      if (!agent?.hasChild() || agent.busy || agent.background().length || waiting.has(name)) continue
      agent.stop()
    }
  }

  /** Cut a running turn short. The session is on disk, so the next message resumes it. */
  interrupt(name: string) {
    this.agents.get(name)?.stop()
  }

  stopAll() {
    clearInterval(this.sweeper)
    for (const agent of this.agents.values()) agent.stop()
  }
}
