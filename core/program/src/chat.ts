import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  addAllowed,
  type AskDecision,
  askLogLine,
  answerMessage,
  type ChatLine,
  type ChatUpdate,
  type ConvoSummary,
  isNoSuchSession,
  nameProblem,
  type OpenAsk,
  parseAllowFile,
  QUESTION_TOOL,
  type QuestionAnswer,
  readMessages,
  reduce,
  serializeLine,
  startTurn,
  summarize,
  turnText,
  type TurnState,
} from '@werk/chat'
import { createClaudeCodeHarness } from '@werk/harness-claude-code'
import type { Harness, HarnessSession } from '@werk/harness-port'
import { createLocalRunner } from '@werk/runner-local'
import type { Runner } from '@werk/runner-port'
import { OperationError } from '@werk/wire'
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
  /** Gives a message to the agent of a conversation, starting the agent when none runs. The name must already be checked. */
  send(conversation: string, message: string, card: string | undefined): Promise<void>
  /** The messages of a conversation: the file's lines, then the lines that wait for a session. */
  read(conversation: string): ChatLine[]
  /** The questions that wait for the person, in the order they came (#chat-approval). */
  asks(): OpenAsk[]
  /** Every conversation that has a chat log, by name (#agents-cli-convos). */
  conversations(): ConvoSummary[]
  /** Answers one open question and closes it. A question that is closed already is refused (#chat-approval, #chat-question-form). */
  answer(id: string, decision: AskDecision, answers?: QuestionAnswer[]): Promise<void>
  /** Whether an agent runs now. */
  busy(): boolean
  /** Stops every agent on purpose. */
  stop(): Promise<void>
}

type Waiting = Omit<ChatLine, 'session'>

interface Agent {
  session: HarnessSession
  /** The session id once the agent has named it. */
  sessionId: string | undefined
  /** The lines that wait until the agent names its session. */
  waiting: Waiting[]
  turn: TurnState
  /** The message that the agent has not yet taken in: sent again when its session turns out not to exist. */
  unsent: string | undefined
  resumed: boolean
  stopped: boolean
  /** Set when the stored session is gone: a fresh agent takes over once this one has exited. */
  restart: boolean
}

/** Runs the live agent of each conversation, writes its chat log, and keeps its session id (#chat-live-agent, #chat-log, #chat-resume). */
export function createChatService(root: string, publish: (update: ChatUpdate) => void, options: ChatOptions = {}): ChatService {
  const paths = mapPaths(root)
  const folder = paths.chat
  const harness = options.harness ?? createClaudeCodeHarness()
  const runner = options.runner ?? createLocalRunner()
  const allowedTools = options.allow ?? DEFAULT_ALLOWED_TOOLS
  const agents = new Map<string, Agent>()
  /** The questions that wait, and the ids of those that closed. Closed ids tell a second answer from an unknown one. */
  const pending = new Map<string, { ask: OpenAsk; agent: Agent }>()
  const closedIds = new Set<string>()
  // One send at a time for each conversation, so two quick messages never start two agents.
  const queues = new Map<string, Promise<unknown>>()

  const logPath = (name: string) => join(folder, `${name}.jsonl`)
  const sessionPath = (name: string) => join(folder, `${name}.session`)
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

  const readAllow = () => parseAllowFile(existsSync(paths.allow) ? readFileSync(paths.allow, 'utf8') : undefined)

  async function startAgent(name: string, text: string, waiting: Waiting[], resume: string | undefined): Promise<Agent> {
    // A restarted agent starts with what the person chose with Always allow (#chat-always-allow).
    const chosen = readAllow()[name]
    const session = await harness.start(
      {
        role: 'chat',
        cwd: root,
        prompt: text,
        resume,
        permissionMode: 'auto',
        partialMessages: true,
        allowedTools: [...new Set([...allowedTools, ...(chosen?.rules ?? [])])],
        ...(chosen && chosen.directories.length > 0 ? { addDirs: chosen.directories } : {}),
      },
      runner,
    )
    const agent: Agent = {
      session,
      sessionId: undefined,
      waiting,
      turn: startTurn(Date.now()),
      unsent: text,
      resumed: resume !== undefined,
      stopped: false,
      restart: false,
    }
    agents.set(name, agent)
    void pump(name, agent)
    return agent
  }

  async function pump(name: string, agent: Agent): Promise<void> {
    try {
      for await (const event of agent.session.events()) {
        if (event.type === 'session') {
          agent.sessionId = event.sessionId
          agent.unsent = undefined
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
        const reduced = reduce(agent.turn, event, name, Date.now(), new Date().toISOString())
        agent.turn = reduced.state
        for (const line of reduced.lines) record(name, agent, line)
        for (const update of reduced.updates) publish(update)
      }
    } finally {
      // The questions of an agent that exited have no one to answer to.
      for (const [id, entry] of [...pending]) {
        if (entry.agent !== agent) continue
        pending.delete(id)
        closedIds.add(id)
        publish({ type: 'chat.ask_closed', conversation: name, id, decision: 'expired' })
      }
      // An agent that exits before it names a session leaves its lines with an empty session, so no message is lost.
      if (!agent.restart) flush(name, agent, agent.sessionId ?? '')
      if (agents.get(name) === agent && !(agent.restart && !agent.stopped)) agents.delete(name)
    }
    if (!agent.restart || agent.stopped || agent.unsent === undefined) return
    try {
      await startAgent(name, agent.unsent, agent.waiting, undefined)
    } catch (error) {
      agents.delete(name)
      publish({
        type: 'chat.turn_end',
        conversation: name,
        ok: false,
        durationMs: 0,
        costUsd: null,
        error: `the agent could not start: ${(error as Error).message}`,
      })
    }
  }

  async function sendNow(name: string, message: string, card: string | undefined): Promise<void> {
    const text = turnText(message, card)
    const lines: Waiting[] = []
    const at = new Date().toISOString()
    if (card) lines.push({ speaker: 'person', at, kind: 'tooling', text: turnText('', card).trim() })
    lines.push({ speaker: 'person', at, kind: 'spoken', text: message })

    const live = agents.get(name)
    if (live?.restart && live.unsent !== undefined) {
      // The fresh agent has not started yet: it takes this message with the one that waits.
      live.waiting.push(...lines)
      live.unsent = `${live.unsent}\n\n${text}`
      return
    }
    if (live) {
      for (const line of lines) record(name, live, line)
      live.turn = startTurn(Date.now())
      live.session.send(text)
      publish({ type: 'chat.status', conversation: name, state: 'thinking', seconds: 0, tokens: 0 })
      return
    }
    await startAgent(name, text, lines, storedSession(name))
    publish({ type: 'chat.status', conversation: name, state: 'thinking', seconds: 0, tokens: 0 })
  }

  const read = (conversation: string): ChatLine[] => {
    const stored = existsSync(logPath(conversation)) ? readMessages(readFileSync(logPath(conversation), 'utf8')) : []
    const waiting = agents.get(conversation)?.waiting.map((line): ChatLine => ({ ...line, session: '' })) ?? []
    return [...stored, ...waiting]
  }

  return {
    send(conversation, message, card) {
      const run = (queues.get(conversation) ?? Promise.resolve()).then(() => sendNow(conversation, message, card))
      queues.set(
        conversation,
        run.catch(() => undefined),
      )
      return run
    },
    read,
    conversations() {
      const names = new Set([...agents.keys()])
      if (existsSync(folder))
        for (const file of readdirSync(folder))
          if (file.endsWith('.jsonl') && nameProblem(file.slice(0, -6)) === undefined) names.add(file.slice(0, -6))
      return [...names].sort().map((name) => summarize(name, read(name), storedSession(name)))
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
    busy: () => agents.size > 0,
    async stop() {
      const running = [...agents.values()]
      for (const agent of running) agent.stopped = true
      await Promise.all(running.map((agent) => agent.session.stop()))
    },
  }
}
