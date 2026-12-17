import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  addAllowed,
  type AskDecision,
  askLogLine,
  answerMessage,
  cardBlock,
  cardReminder,
  type ChatLine,
  type ChatSettings,
  type ChatUpdate,
  choiceOf,
  type ConvoSummary,
  countLines,
  HOME_CARD,
  isEffort,
  isNoSuchSession,
  isUnretryable,
  nameProblem,
  type OpenAsk,
  type OpenCard,
  type OpenTurn,
  parseAllowFile,
  parseSettings,
  QUESTION_TOOL,
  type QuestionAnswer,
  readMessages,
  reduce,
  serializeLine,
  serializeSettings,
  startTurn,
  summarize,
  switchedSettings,
  turnText,
  type TurnState,
  windowFor,
} from '@werk/chat'
import { createClaudeCodeHarness } from '@werk/harness-claude-code'
import type { Harness, HarnessSession } from '@werk/harness-port'
import type { MapState } from '@werk/map'
import { createLocalRunner } from '@werk/runner-local'
import type { Runner } from '@werk/runner-port'
import { OperationError } from '@werk/wire'
import { agentLaunch, writeLauncher } from './agent-launch.ts'
import { mapPaths } from './mapfolder.ts'

/** The tools the chat's agent may use with no question: the file tools, werk's own command and a few interpreters (#chat-permissions). */
export const DEFAULT_ALLOWED_TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(werk:*)', 'Bash(bun:*)', 'Bash(node:*)', 'Bash(python3:*)']

export interface ChatOptions {
  /** Narrows the tools of the agent. Omitted means the default list. */
  allow?: string[]
  /** Starts every conversation on a fresh session, and forgets the stored ones. */
  fresh?: boolean
  harness?: Harness
  runner?: Runner
}

export interface ChatService {
  /** Gives a message to the agent of a conversation, starting the agent when none runs. The names must already be checked. Returns the turn's name, which the server picks when none is given. */
  send(
    conversation: string,
    message: string,
    card: string | undefined,
    turn?: string,
    imageText?: string,
    via?: 'next-button' | 'map',
  ): Promise<string>
  /** The slash commands that the most recent agent of a conversation named, without the slash. Empty before the first start (#chat-command-source). */
  commands(conversation: string): string[]
  /** A conversation as it is now: its messages from the last clear (the file's lines, then the lines that wait for a session), its open turns, its death and its settings. */
  read(conversation: string): {
    messages: ChatLine[]
    turns: OpenTurn[]
    dead: { error: string } | null
    background: number
    settings: ChatSettings
  }
  /** Every line of a conversation's chat log, also the ones before a clear: a quote and a recall point into the whole log (#chat-context-pie). */
  readAll(conversation: string): ChatLine[]
  /** Switches the model: the pair must be one of the two choices. The agent restarts on the same session. Refused while a turn is open (#chat-model). */
  setModel(conversation: string, model: unknown, advisor: unknown): Promise<ChatSettings>
  /** Changes the effort. The agent restarts on the same session. Refused while a turn is open (#chat-effort). */
  setEffort(conversation: string, effort: unknown): Promise<ChatSettings>
  /** Drops the stored session and saves where the shown chat starts. The chat log keeps every line. Refused while a turn is open (#chat-context-pie). */
  clear(conversation: string): Promise<ChatSettings>
  /** The questions that wait for the person, in the order they came (#chat-approval). */
  asks(): OpenAsk[]
  /** Every conversation that has a chat log, by name (#agents-cli-convos). */
  conversations(): ConvoSummary[]
  /** Answers one open question and closes it. A question that is closed already is refused (#chat-approval, #chat-question-form). */
  answer(id: string, decision: AskDecision, answers?: QuestionAnswer[]): Promise<void>
  /** Stops the turn that the agent of a conversation works on. It answers whether a turn was running (#chat-stop-hover). */
  interrupt(conversation: string): boolean
  /** Whether an agent runs now. */
  busy(): boolean
  /** Stops every agent on purpose. */
  stop(): Promise<void>
}

type Waiting = Omit<ChatLine, 'session'>

/** A refused turn name: another open turn already holds it. */
export class TurnRefused extends Error {}

interface Turn {
  turn: string
  started: boolean
  /** When the turn started, in milliseconds. */
  startedAt: number
}

interface Agent {
  session: HarnessSession
  /** The session id once the agent has named it. */
  sessionId: string | undefined
  /** The lines that wait until the agent names its session. */
  waiting: Waiting[]
  /** The sent turns that have not ended, oldest first. Each part of the reply belongs to the first (#chat-turns). */
  turns: Turn[]
  turn: TurnState
  /** The messages that the agent has not yet taken in: sent again when its start must be repeated. */
  unsent: string[]
  /** The session this agent continued when it started. */
  resumeId: string | undefined
  /** The card block that this agent heard last, so that a turn names the whole card only when it changed (#chat-open-card). */
  heard: string | undefined
  /** Whether the agent has written anything yet: a session id or any part of a reply (#chat-crash-retry). */
  wrote: boolean
  /** Whether this agent is the one retry of an early exit. */
  retried: boolean
  /** The error of the exit that werk did not cause. */
  exitError: string | undefined
  resumed: boolean
  stopped: boolean
  /** The length of the last list of background tasks that the agent sent (#chat-background-agents). */
  background: number
  /** Set when the stored session is gone: a fresh agent takes over once this one has exited. */
  restart: boolean
  /** Settles when the stream of this agent is over and its exit is handled. */
  done: Promise<void>
}

/** The card that the agent is told about, made from the folded map. */
function openCardOf(map: MapState, id: string): OpenCard | undefined {
  const card = map.cards.get(id)
  if (!card) return undefined
  const children = map.order.flatMap((other) => {
    const child = map.cards.get(other)
    return child && child.parent === id ? [{ id: child.id, title: child.title }] : []
  })
  const dependsOn = map.links.flatMap((link) => {
    const target = link.from === id && link.type === 'depends_on' ? map.cards.get(link.to) : undefined
    return target ? [{ id: target.id, title: target.title }] : []
  })
  return {
    id: card.id,
    title: card.title,
    kind: card.kind,
    status: card.status,
    who: card.who ?? undefined,
    why: card.why,
    children,
    dependsOn,
  }
}

/** Runs the live agent of each conversation, writes its chat log, and keeps its session id (#chat-live-agent, #chat-log, #chat-resume). */
export function createChatService(
  root: string,
  publish: (update: ChatUpdate) => void,
  readMap: () => Promise<MapState>,
  options: ChatOptions = {},
): ChatService {
  const paths = mapPaths(root)
  const folder = paths.chat
  const harness = options.harness ?? createClaudeCodeHarness()
  const runner = options.runner ?? createLocalRunner()
  const allowedTools = options.allow ?? DEFAULT_ALLOWED_TOOLS
  const agents = new Map<string, Agent>()
  /** The conversations whose agent died, with its whole error output (#chat-dead-agent). */
  const dead = new Map<string, string>()
  const autoTurns = new Map<string, number>()
  /** The command names from the start event of the most recent agent of each conversation. Each start replaces them. */
  const commandNames = new Map<string, string[]>()
  /** The questions that wait, and the ids of those that closed. Closed ids tell a second answer from an unknown one. */
  const pending = new Map<string, { ask: OpenAsk; agent: Agent }>()
  const closedIds = new Set<string>()
  // One send at a time for each conversation, so two quick messages never start two agents.
  const queues = new Map<string, Promise<unknown>>()

  const logPath = (name: string) => join(folder, `${name}.jsonl`)
  const sessionPath = (name: string) => join(folder, `${name}.session`)
  const settingsPath = (name: string) => join(folder, `${name}.settings.json`)
  /** The settings of each conversation that was read or changed in this process (#chat-model-persist). */
  const settingsCache = new Map<string, ChatSettings>()
  const settingsOf = (name: string): ChatSettings => {
    const known = settingsCache.get(name)
    if (known) return known
    let text: string | undefined
    try {
      text = readFileSync(settingsPath(name), 'utf8')
    } catch {
      text = undefined
    }
    const settings = parseSettings(text)
    settingsCache.set(name, settings)
    return settings
  }
  const saveSettings = (name: string, settings: ChatSettings) => {
    settingsCache.set(name, settings)
    mkdirSync(folder, { recursive: true })
    writeFileSync(settingsPath(name), serializeSettings(settings))
    publish({ type: 'chat.settings', conversation: name, settings })
  }
  const storedSession = (name: string): string | undefined => {
    try {
      return readFileSync(sessionPath(name), 'utf8').trim() || undefined
    } catch {
      return undefined
    }
  }
  const store = (name: string, line: ChatLine) => {
    mkdirSync(folder, { recursive: true })
    appendFileSync(logPath(name), serializeLine(line))
  }

  if (options.fresh && existsSync(folder)) {
    for (const file of readdirSync(folder)) if (file.endsWith('.session')) rmSync(join(folder, file), { force: true })
  }

  /** Writes a line at once when the agent has named its session, and keeps it in memory until then. */
  const record = (name: string, agent: Agent, line: Waiting) => {
    if (agent.sessionId === undefined) agent.waiting.push(line)
    else store(name, { ...line, session: agent.sessionId })
  }
  const flush = (name: string, agent: Agent, session: string) => {
    for (const line of agent.waiting.splice(0)) store(name, { ...line, session })
  }

  /** The oldest open turn starts: its message is the one the agent works on. */
  function beginTurn(name: string, agent: Agent) {
    const first = agent.turns[0]
    if (!first) return
    first.started = true
    first.startedAt = Date.now()
    agent.turn = startTurn(first.startedAt)
    publish({ type: 'chat.turn_start', conversation: name, turn: first.turn })
    publish({ type: 'chat.status', conversation: name, turn: first.turn, state: 'thinking', seconds: 0, tokens: 0 })
  }

  /** Names a turn for a part that arrives when no turn is open. */
  function openOwnTurn(name: string, agent: Agent) {
    const taken = (turn: string) => agent.turns.some((t) => t.turn === turn)
    let count = autoTurns.get(name) ?? 0
    while (taken(`agent-${count + 1}`)) count++
    autoTurns.set(name, count + 1)
    agent.turns.push({ turn: `agent-${count + 1}`, started: false, startedAt: 0 })
    beginTurn(name, agent)
  }

  /** Ends every open turn of an agent that exited: the oldest says so with the error, the others say their message got no answer (#chat-exit-ends-turns). */
  function endOpenTurns(name: string, agent: Agent, error: string) {
    const now = Date.now()
    for (const [index, open] of agent.turns.entries()) {
      publish({
        type: 'chat.turn_end',
        conversation: name,
        turn: open.turn,
        ok: false,
        durationMs: index === 0 && open.started ? now - open.startedAt : 0,
        costUsd: null,
        error: open.started
          ? `the agent exited before the reply ended: ${error.trim().split('\n')[0]}`
          : 'the agent exited before this message got an answer',
      })
    }
    agent.turns = []
  }

  const readAllow = () => parseAllowFile(existsSync(paths.allow) ? readFileSync(paths.allow, 'utf8') : undefined)

  async function startAgent(
    name: string,
    start: { texts: string[]; turns: Turn[]; waiting: Waiting[]; resume: string | undefined; heard: string | undefined; retried: boolean },
  ): Promise<Agent> {
    const [first = '', ...rest] = start.texts
    // A restarted agent starts with what the person chose with Always allow (#chat-always-allow).
    const chosen = readAllow()[name]
    const settings = settingsOf(name)
    // The chat's agent can write the map, so it gets werk's instructions, the build-rule titles and the launcher (#agents-instructions).
    const launch = agentLaunch(root, await readMap(), writeLauncher(root))
    const session = await harness.start(
      {
        role: 'chat',
        cwd: root,
        prompt: first,
        resume: start.resume,
        permissionMode: 'auto',
        partialMessages: true,
        model: settings.model,
        ...(settings.advisor === null ? {} : { advisor: settings.advisor }),
        effort: settings.effort,
        ...launch,
        allowedTools: [...new Set([...allowedTools, ...(chosen?.rules ?? [])])],
        ...(chosen && chosen.directories.length > 0 ? { addDirs: chosen.directories } : {}),
      },
      runner,
    )
    for (const text of rest) session.send(text)
    const agent: Agent = {
      session,
      sessionId: undefined,
      waiting: start.waiting,
      turns: start.turns,
      turn: startTurn(Date.now()),
      unsent: start.texts,
      resumeId: start.resume,
      heard: start.heard,
      wrote: false,
      retried: start.retried,
      exitError: undefined,
      resumed: start.resume !== undefined,
      stopped: false,
      background: 0,
      restart: false,
      done: Promise.resolve(),
    }
    agents.set(name, agent)
    if (agent.turns[0] && !agent.turns[0].started) beginTurn(name, agent)
    agent.done = pump(name, agent)
    return agent
  }

  async function pump(name: string, agent: Agent): Promise<void> {
    try {
      await drain(name, agent)
    } catch (error) {
      // A stream that throws is an exit that werk did not cause: the retry, turn-end and dead paths run on it.
      agent.exitError = `the agent stream failed: ${(error as Error).message}`
    }
    await exited(name, agent)
  }

  async function drain(name: string, agent: Agent): Promise<void> {
    for await (const event of agent.session.events()) {
      if (event.type === 'session') {
        agent.sessionId = event.sessionId
        commandNames.set(name, event.commands ?? [])
        agent.wrote = true
        agent.unsent = []
        mkdirSync(folder, { recursive: true })
        writeFileSync(sessionPath(name), event.sessionId)
        flush(name, agent, event.sessionId)
        continue
      }
      // Claude Code says the stored session is gone and exits before it names one: this is no finished turn (#chat-resume).
      if (event.type === 'end' && !event.ok && agent.sessionId === undefined && agent.resumed && isNoSuchSession(event.error)) {
        rmSync(sessionPath(name), { force: true })
        agent.restart = true
        continue
      }
      // The agent exited with its turn open. What follows is decided once the stream is over.
      if (event.type === 'end' && event.exited) {
        agent.exitError = event.error
        continue
      }
      // The agent stays blocked until the person answers (#chat-approval).
      if (event.type === 'ask') {
        const ask: OpenAsk = {
          id: event.id,
          conversation: name,
          tool: event.tool,
          input: event.input,
          rules: event.rules ?? [],
          directories: event.directories ?? [],
        }
        if (event.reason !== undefined) ask.reason = event.reason
        pending.set(ask.id, { ask, agent })
        publish({ type: 'chat.ask', conversation: name, ask })
        continue
      }
      // Only the last list counts, and no other event changes the count (#chat-background-agents).
      if (event.type === 'background') {
        agent.background = event.tasks.length
        publish({ type: 'chat.background', conversation: name, count: agent.background })
        continue
      }
      // The context in use after a model call, and the window that a turn's result reports for the conversation's own model (#chat-context-pie).
      if (event.type === 'context') {
        saveSettings(name, { ...settingsOf(name), fill: event.tokens })
        continue
      }
      if (event.type === 'end') {
        const window = windowFor(settingsOf(name).model, event.windows)
        if (window !== undefined && window !== settingsOf(name).window) saveSettings(name, { ...settingsOf(name), window })
      }
      // An end with no open turn belongs to no message.
      if (event.type === 'end' && agent.turns.length === 0) continue
      agent.wrote = true
      if (agent.turns.length === 0) openOwnTurn(name, agent)
      const open = agent.turns[0] as Turn
      const reduced = reduce(agent.turn, event, name, open.turn, Date.now(), new Date().toISOString())
      agent.turn = reduced.state
      for (const line of reduced.lines) record(name, agent, line)
      for (const update of reduced.updates) publish(update)
      if (event.type === 'end') {
        agent.turns.shift()
        beginTurn(name, agent)
      }
    }
  }

  /** An agent's stream is over: it is replaced, or its turns end and a death that werk did not cause is marked. */
  async function exited(name: string, agent: Agent): Promise<void> {
    // The questions of an agent that exited have no one to answer to.
    for (const [id, entry] of [...pending]) {
      if (entry.agent !== agent) continue
      pending.delete(id)
      closedIds.add(id)
      publish({ type: 'chat.ask_closed', conversation: name, id, decision: 'expired' })
    }
    // The tasks of an agent that exited end with it.
    if (agent.background > 0) {
      agent.background = 0
      publish({ type: 'chat.background', conversation: name, count: 0 })
    }
    const retry = !agent.stopped && !agent.restart && !agent.wrote && !agent.retried && agent.unsent.length > 0 && !isUnretryable(agent.exitError)
    const replace = !agent.stopped && (agent.restart || retry)
    // An agent that exits before it names a session leaves its lines with an empty session, so no message is lost.
    if (!replace) flush(name, agent, agent.sessionId ?? '')
    if (agents.get(name) === agent && !replace) agents.delete(name)
    if (replace) {
      try {
        await startAgent(name, {
          texts: agent.unsent,
          turns: agent.turns,
          waiting: agent.waiting,
          resume: agent.restart ? undefined : agent.resumeId,
          heard: agent.heard,
          retried: agent.retried || retry,
        })
        return
      } catch (error) {
        agents.delete(name)
        flush(name, agent, '')
        agent.exitError = `the agent could not start: ${(error as Error).message}`
      }
    }
    const error = agent.exitError ?? 'the agent exited'
    endOpenTurns(name, agent, error)
    if (agent.stopped) return
    dead.set(name, error)
    publish({ type: 'chat.dead', conversation: name, error })
  }

  async function sendNow(
    name: string,
    message: string,
    card: string | undefined,
    turn: string,
    imageText: string,
    via?: 'next-button' | 'map',
  ): Promise<void> {
    const id = (card ?? '').replace(/^#/, '') || HOME_CARD
    const live = agents.get(name)
    const view = openCardOf(await readMap(), id)
    const block = cardBlock(id, view)
    const open = live?.heard === block ? cardReminder(id, view) : block
    const text = turnText(imageText === '' ? message : `${message}\n\n${imageText}`, open)
    const at = new Date().toISOString()
    const lines: Waiting[] = [
      { speaker: 'person', at, kind: 'tooling', text: open, turn },
      ...(imageText === '' ? [] : [{ speaker: 'person' as const, at, kind: 'tooling' as const, text: imageText, turn }]),
      ...(via === undefined
        ? []
        : [
            {
              speaker: 'person' as const,
              at,
              kind: 'tooling' as const,
              text: via === 'map' ? '[sent by the map]' : `[sent by a next button: ${via}]`,
              turn,
            },
          ]),
      { speaker: 'person', at, kind: 'spoken', text: message, turn },
    ]
    const entry: Turn = { turn, started: false, startedAt: 0 }

    if (live) {
      if (live.turns.some((t) => t.turn === turn)) throw new TurnRefused(`the turn name "${turn}" is in use by a turn that has not ended`)
      live.heard = block
      live.turns.push(entry)
      if (live.sessionId === undefined) live.unsent.push(text)
      if (live.restart && live.sessionId === undefined) {
        // The fresh agent has not started yet: it takes this message with the ones that wait.
        live.waiting.push(...lines)
        return
      }
      for (const line of lines) record(name, live, line)
      if (live.turns.length === 1) beginTurn(name, live)
      live.session.send(text)
      return
    }
    await startAgent(name, { texts: [text], turns: [entry], waiting: lines, resume: storedSession(name), heard: block, retried: false })
    if (dead.delete(name)) publish({ type: 'chat.dead', conversation: name, error: null })
  }

  const readMessagesOf = (conversation: string): ChatLine[] => {
    const stored = existsSync(logPath(conversation)) ? readMessages(readFileSync(logPath(conversation), 'utf8')) : []
    const waiting = agents.get(conversation)?.waiting.map((line): ChatLine => ({ ...line, session: '' })) ?? []
    return [...stored, ...waiting]
  }

  /** Whether any turn of the conversation is open: from the moment a message is sent until its reply ends (#chat-model). */
  const turnOpen = (conversation: string) => (agents.get(conversation)?.turns.length ?? 0) > 0

  /** Runs a change of the agent's launch settings one at a time with the sends of its conversation, so that a message never meets a stopping agent. */
  function exclusive<T>(conversation: string, run: () => Promise<T>): Promise<T> {
    const result = (queues.get(conversation) ?? Promise.resolve()).then(run)
    queues.set(
      conversation,
      result.catch(() => undefined),
    )
    return result
  }

  /** Stops the live agent of a conversation on purpose and starts it again on the given session, with no message to send. A conversation with no live agent starts none: its next message starts one. */
  async function restartAgent(name: string, resume: string | undefined, heard: string | undefined) {
    const live = agents.get(name)
    if (!live) return
    live.stopped = true
    await live.session.stop()
    await live.done
    await startAgent(name, { texts: [], turns: [], waiting: [], resume, heard, retried: false })
  }

  const refuseWhileOpen = (conversation: string, what: string) => {
    if (turnOpen(conversation)) throw new OperationError(`${what} is refused while a turn is open: wait for the reply to end`, 'busy')
  }

  return {
    commands: (conversation) => commandNames.get(conversation) ?? [],
    send(conversation, message, card, turn, imageText = '', via) {
      const run = (queues.get(conversation) ?? Promise.resolve()).then(async () => {
        const named = turn ?? serverTurn(conversation)
        await sendNow(conversation, message, card, named, imageText, via)
        return named
      })
      queues.set(
        conversation,
        run.catch(() => undefined),
      )
      return run
    },
    read(conversation) {
      const stored = existsSync(logPath(conversation)) ? readMessages(readFileSync(logPath(conversation), 'utf8')) : []
      const agent = agents.get(conversation)
      const waiting = agent?.waiting.map((line): ChatLine => ({ ...line, session: '' })) ?? []
      const error = dead.get(conversation)
      const settings = settingsOf(conversation)
      return {
        // Every read returns the lines from the position that the last clear saved (#chat-context-pie-reload).
        messages: [...stored.slice(settings.clearFrom), ...waiting],
        settings,
        turns: agent?.turns.map((t): OpenTurn => ({ turn: t.turn, started: t.started })) ?? [],
        dead: error === undefined ? null : { error },
        background: agent?.background ?? 0,
      }
    },
    readAll: readMessagesOf,
    setModel(conversation, model, advisor) {
      const choice = choiceOf(model, advisor)
      if (!choice) throw new OperationError('the model and the advisor must be Sonnet with the Opus advisor, or Opus alone', 'bad-request')
      return exclusive(conversation, async () => {
        refuseWhileOpen(conversation, 'a model switch')
        const settings = switchedSettings(settingsOf(conversation), choice)
        saveSettings(conversation, settings)
        // The agent starts again on the same session: the conversation stays, and the stop is no crash (#chat-model).
        await restartAgent(conversation, storedSession(conversation), agents.get(conversation)?.heard)
        return settings
      })
    },
    setEffort(conversation, effort) {
      if (!isEffort(effort)) throw new OperationError('the effort is low, medium, high, xhigh or max', 'bad-request')
      return exclusive(conversation, async () => {
        refuseWhileOpen(conversation, 'an effort change')
        const settings = { ...settingsOf(conversation), effort }
        saveSettings(conversation, settings)
        await restartAgent(conversation, storedSession(conversation), agents.get(conversation)?.heard)
        return settings
      })
    },
    clear(conversation) {
      return exclusive(conversation, async () => {
        refuseWhileOpen(conversation, 'a clear')
        rmSync(sessionPath(conversation), { force: true })
        // The old agent holds the old context, so a new one starts with none. Its lines are in the file once it has exited.
        await restartAgent(conversation, undefined, undefined)
        const settings = {
          ...settingsOf(conversation),
          fill: 0,
          clearFrom: existsSync(logPath(conversation)) ? countLines(readFileSync(logPath(conversation), 'utf8')) : 0,
        }
        saveSettings(conversation, settings)
        publish({ type: 'chat.cleared', conversation })
        return settings
      })
    },
    conversations() {
      const names = new Set([...agents.keys()])
      if (existsSync(folder))
        for (const file of readdirSync(folder))
          if (file.endsWith('.jsonl') && nameProblem(file.slice(0, -6)) === undefined) names.add(file.slice(0, -6))
      return [...names].sort().map((name) => summarize(name, readMessagesOf(name), storedSession(name)))
    },
    asks: () => [...pending.values()].map((entry) => entry.ask),
    async answer(id, decision, answers) {
      const entry = pending.get(id)
      if (!entry)
        throw new OperationError(
          closedIds.has(id) ? `the question ${id} is closed already` : `no open question ${id}`,
          closedIds.has(id) ? 'closed' : 'not-found',
        )
      const { ask, agent } = entry
      const added = decision === 'always' ? { rules: ask.rules, directories: ask.directories } : { rules: [], directories: [] }
      // Everything is checked before the question closes, so a refused answer leaves it open.
      if (decision === 'always' && added.rules.length === 0 && added.directories.length === 0)
        throw new OperationError('the question carries no suggested rule, so there is nothing to always allow', 'bad-request')
      if (decision === 'answer') {
        const valid =
          ask.tool === QUESTION_TOOL &&
          Array.isArray(answers) &&
          answers.length > 0 &&
          answers.every((a) => typeof a?.question === 'string' && Array.isArray(a.picks))
        if (!valid) throw new OperationError('an answer needs a question of the agent and the picks for each of its questions', 'bad-request')
      } else if (decision !== 'allow' && decision !== 'always' && decision !== 'deny')
        throw new OperationError(`no decision ${String(decision)}`, 'bad-request')

      pending.delete(id)
      closedIds.add(id)
      if (decision === 'answer') agent.session.answer(id, false, { message: answerMessage(answers as QuestionAnswer[]) })
      else if (decision === 'deny') agent.session.answer(id, false)
      else agent.session.answer(id, true, { always: decision === 'always' })
      if (decision === 'always') {
        mkdirSync(paths.folder, { recursive: true })
        writeFileSync(paths.allow, `${JSON.stringify(addAllowed(readAllow(), ask.conversation, added.rules, added.directories), null, 2)}\n`)
      }
      appendFileSync(paths.askLog, askLogLine(ask, decision, new Date().toISOString(), added))
      publish({ type: 'chat.ask_closed', conversation: ask.conversation, id, decision })
    },
    interrupt(conversation) {
      const agent = agents.get(conversation)
      if (!agent?.turns[0]?.started) return false
      agent.session.interrupt()
      return true
    },
    busy: () => agents.size > 0,
    async stop() {
      const running = [...agents.values()]
      for (const agent of running) agent.stopped = true
      await Promise.all(running.map((agent) => agent.session.stop()))
    },
  }

  /** A turn name for a message that came with none. */
  function serverTurn(conversation: string): string {
    const open = agents.get(conversation)?.turns ?? []
    let count = autoTurns.get(conversation) ?? 0
    while (open.some((t) => t.turn === `agent-${count + 1}`)) count++
    autoTurns.set(conversation, count + 1)
    return `agent-${count + 1}`
  }
}
