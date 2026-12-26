/**
 * The werk agent instructions, for every agent werk starts that can write to the map, in any
 * project (#agents-instructions), and the subagents they name (#agents-subagents). The
 * text lives in Markdown files (#prin-logic); this module only reads them and fits them to the
 * repository the agent runs in.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

const PROMPTS = join(import.meta.dirname, '..', 'prompts')
export const INSTRUCTIONS_PATH = join(PROMPTS, 'agent.md')
export const AGENTS_DIR = join(PROMPTS, 'agents')
/** #agents-cli-name: the folder that holds the `werk` command every agent calls. Run from source,
 *  it is the checkout's own bin/, whose launcher runs this checkout's CLI. A compiled werk is
 *  the command itself. */
export const BIN_DIR = existsSync(join(import.meta.dirname, '..', 'bin', 'werk'))
  ? join(import.meta.dirname, '..', 'bin')
  : dirname(process.execPath)

function read(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

/** A werk checkout with the same instructions: its own instruction file imports the text and
 *  its own agent directory holds the subagents, so Claude Code reads both there already. */
function isWerkCheckout(cwd: string, text: string): boolean {
  const local = join(cwd, 'prompts', 'agent.md')
  return existsSync(local) && read(local) === text
}

/** The system prompt to append for a `claude` child that runs in `cwd`: `extra`, the
 *  instructions, and the project's build-rule titles (#agents-build-rule-titles). The
 *  instructions name the CLI as plain `werk` (#agents-cli-name), so the text is the same in every
 *  project. A werk checkout already reads them, so it gets `extra` and the rules only. A
 *  missing file leaves the instructions out, so a broken install starts agents with less
 *  guidance instead of not starting them. */
export function systemPrompt(cwd: string, extra = '', rules = ''): string {
  const text = read(INSTRUCTIONS_PATH)
  const own = text === undefined || isWerkCheckout(cwd, text) ? '' : text
  return [extra, own, rules].filter(Boolean).join('\n\n')
}

/** The text of one prompt file under prompts/, such as the assistant's own system prompt.
 *  A missing file gives an empty text, so a broken install starts the agent with less
 *  guidance instead of not starting it. */
export function promptText(file: string): string {
  return read(join(PROMPTS, file))?.trim() ?? ''
}

export type AgentDef = { description: string; prompt: string; tools?: string[] }

/** One subagent file: a front matter of `name`, `description` and `tools`, then the prompt. */
export function parseAgent(file: string): [string, AgentDef] | undefined {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file)
  if (!m) return undefined
  const field = (k: string) => new RegExp(`^${k}:[ \\t]*(.*)$`, 'm').exec(m[1])?.[1].trim()
  const name = field('name')
  const description = field('description')
  if (!name || !description) return undefined
  const tools = field('tools')
  const def: AgentDef = { description, prompt: m[2].trim() }
  if (tools)
    def.tools = tools
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
  return [name, def]
}

/** The subagents that ship with the instructions, by name. Empty in a werk checkout. */
export function shippedAgents(cwd: string): Record<string, AgentDef> {
  const text = read(INSTRUCTIONS_PATH)
  if (text === undefined || isWerkCheckout(cwd, text)) return {}
  let files: string[]
  try {
    files = readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.md'))
  } catch {
    return {}
  }
  const out: Record<string, AgentDef> = {}
  for (const f of files.sort()) {
    const parsed = parseAgent(read(join(AGENTS_DIR, f)) ?? '')
    if (parsed) out[parsed[0]] = parsed[1]
  }
  return out
}

/** The CLI arguments that hand `systemPrompt` and `shippedAgents` to a `claude` child. Each
 *  flag is left out when it would be empty. */
export function instructionArgs(cwd: string, extra = '', rules = ''): string[] {
  const text = systemPrompt(cwd, extra, rules)
  const agents = shippedAgents(cwd)
  return [...(text ? ['--append-system-prompt', text] : []), ...(Object.keys(agents).length ? ['--agents', JSON.stringify(agents)] : [])]
}

/**
 * #how-agent-role: every agent werk starts carries its role, a short fixed word for its
 * job, in this environment variable. The real agent ignores it; the test fake reads it to pick
 * the reply a test scripted for that role, and how long it lives (#how-test-fake). A new
 * kind of agent gets a new role here.
 */
export const ROLE_ENV = 'WERK_ROLE'
export type AgentRole =
  | 'chat'
  | 'builder'
  // #build-conflict-agent: the session that settles a merge conflict inside a pass.
  | 'resolver'
  | 'grader'
  | 'reviewer'
  | `reviewer-${string}`
  | 'ask-classifier'
  | 'progress-classifier'
  | 'spec-writer'
  | 'outline-writer'
  | 'body-writer'
  | 'ticket-reviewer'
  | 'step-author'
  | 'binder'
  | 'prototyper'
  | 'sampler'
  | 'clusterer'
  | 'sysdiag-scout'
  | 'sysdiag-updater'
  | 'mark-reviewer'
  | 'arbiter'
  | 'card-reviewer'
  | 'visual-judge'
  | 'titler'
  | 'red-sorter'
  // #build-run-monitor: the session that judges a finding of the run monitor.
  | 'monitor-judge'
  // #chat-assistant: the assistant conversation; its map writes refuse (#map-manager-only-writer).
  | 'assistant'
  // #map-manager: the one conversation that writes the assistant's map changes.
  | 'map-manager'

/** #how-agent-role: the role of the reviewer of one quality area, the word
 *  reviewer, a dash and the area's short word. The five reviewers of a pass run at once, so a
 *  test tells them apart by this name, not by launch order or prompt text. */
export const reviewerRole = (area: string): AgentRole => `reviewer-${area}`

const OPUS = 'claude-opus-5-6'
const SONNET = 'claude-sonnet-5-6'
const HAIKU = 'claude-haiku-5-5'

/** #pipe-model-per-role: the model of each pipeline role. Opus where a mistake costs every later
 *  step (the plan) or where the result is judged (the grader); Sonnet with an Opus advisor for
 *  the builder; Sonnet for the narrow and mechanical roles. A role not named here gets the
 *  Claude Code default. */
export function modelArgs(role: AgentRole): string[] {
  // #build-arbiter: the arbiter's answer becomes a rule every later ticket holds to, so it is judged work.
  // #build-run-review: the card reviewer decides what a person reads at G2, and discards and proposes cards, so it is judged work.
  // #pipe-visual-review: the visual judge's verdict is a judgement of the look, from images.
  // #plan-tickets-review: the ticket reviewer judges every body, so a body writer can be cheaper.
  if (
    role === 'spec-writer' ||
    role === 'outline-writer' ||
    role === 'ticket-reviewer' ||
    role === 'grader' ||
    role === 'arbiter' ||
    role === 'visual-judge' ||
    role === 'card-reviewer'
  )
    return ['--model', OPUS]
  if (role === 'builder') return ['--model', SONNET, '--advisor', OPUS]
  if (
    role === 'reviewer' ||
    role.startsWith('reviewer-') ||
    role === 'binder' ||
    role === 'step-author' ||
    role === 'body-writer' ||
    role === 'red-sorter' ||
    role === 'monitor-judge'
  )
    return ['--model', SONNET]
  if (role === 'ask-classifier' || role === 'progress-classifier') return ['--model', SONNET]
  // #chat-title: a few words from two messages is the smallest job werk has.
  if (role === 'titler') return ['--model', HAIKU]
  // #build-conflict-agent: a small model settles a conflict, and the checks of the ticket judge it.
  if (role === 'resolver') return ['--model', HAIKU]
  return []
}

/** The environment for a child that may open a link, an agent or a check: `open` and `xdg-open`
 *  from BIN_DIR come first on PATH and `BROWSER` names the same shim, so a link opens in a
 *  separate background Chrome and never takes focus in the person's default browser. */
export function backgroundBrowserEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...env, PATH: [BIN_DIR, env.PATH].filter(Boolean).join(delimiter), BROWSER: join(BIN_DIR, 'open') }
}

/** `env` with every setting of werk removed, by werk's prefix (#how-env-prefix). The target is
 *  often a werk too and reads the same names, so a process that runs there must not inherit
 *  this werk's dev mode, conversation or paths (#build-check-env). */
export function withoutWerkSettings(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('WERK_')))
}

/** The environment for an agent child process: the parent's, with `extra`, the role, and the
 *  `werk` command first on PATH (#agents-cli-name). With `werkBin`, the session's own `werk`
 *  command comes first, and the environment holds no werk setting of the parent: no map, no
 *  board, no dev mode (#build-session-werk). */
export function agentEnv(role: AgentRole, extra: Record<string, string> = {}, werkBin?: string): NodeJS.ProcessEnv {
  if (werkBin) {
    const out = backgroundBrowserEnv({ ...withoutWerkSettings(process.env), ...extra })
    return { ...out, PATH: [werkBin, out.PATH].filter(Boolean).join(delimiter), [ROLE_ENV]: role }
  }
  const env = { ...process.env, ...extra }
  // A board with no log of its own is the board of whoever started this process. An agent that
  // runs a scratch project would write that project's log against it, so the two come together
  // or not at all.
  if (!env.WERK_LOG) delete env.WERK_BOARD
  // #agents-cli-args: a session tag names one session. A child gets the tag its caller passes in
  // `extra`, never one that this process inherited, so an agent's events do not carry another's tag.
  if (!extra.WERK_SESSION) delete env.WERK_SESSION
  // #chat-proposer-told: the same holds for the conversation tag of a chat agent.
  if (!extra.WERK_CONVO) delete env.WERK_CONVO
  return { ...backgroundBrowserEnv(env), [ROLE_ENV]: role }
}
