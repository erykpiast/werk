export const SCRIPT_ENV = 'WERK_FAKE_SCRIPT'

export type Step =
  /** One line of the agent's output stream. */
  | { event: Record<string, unknown> }
  /** A file written relative to the folder the fake started in. */
  | { edit: { path: string; content: string } }
  /** A permission request. It does not wait: the next steps play at once. */
  | { ask: { id: string; tool: string; input?: unknown; reason?: string; suggestions?: unknown[] } }
  /** The agent stops playing until the ask with this id has an answer. The steps after it play once it came. */
  | { await: string }
  /** The agent dies at once, with this exit code and no result. */
  | { crash: number }
  /** Text on the agent's error output, such as the reason of an exit. */
  | { stderr: string }
  /** A shell command that the agent runs in its folder with its own environment, and waits for. Its exit code and output go to the launch record. */
  | { run: string }
  /** A pause in milliseconds, so that a test can send a message while a reply is still streaming. An interrupt ends the pause and the reply. */
  | { wait: number }

export interface RoleScript {
  replies: Step[][]
  exit?: number
}

export interface Script {
  roles: Record<string, RoleScript>
}

export function parseScript(text: string): Script {
  const data = JSON.parse(text) as { roles?: Record<string, { replies?: unknown; exit?: unknown }> }
  if (!data || typeof data !== 'object' || !data.roles || typeof data.roles !== 'object') throw new Error('script has no "roles" object')
  const roles: Record<string, RoleScript> = {}
  for (const [role, entry] of Object.entries(data.roles)) {
    if (!entry || !Array.isArray(entry.replies)) throw new Error(`role ${role} has no "replies" list`)
    for (const reply of entry.replies) {
      if (!Array.isArray(reply)) throw new Error(`a reply of role ${role} is not a list of steps`)
      for (const step of reply)
        if (!isStep(step))
          throw new Error(`role ${role} has a step with no event, edit, ask, await, crash, stderr, run or wait: ${JSON.stringify(step)}`)
    }
    roles[role] = { replies: entry.replies as Step[][], exit: typeof entry.exit === 'number' ? entry.exit : 0 }
  }
  return { roles }
}

function isStep(step: unknown): step is Step {
  if (!step || typeof step !== 'object') return false
  return (
    'event' in step || 'edit' in step || 'ask' in step || 'await' in step || 'crash' in step || 'stderr' in step || 'wait' in step || 'run' in step
  )
}

/** Names what a launch lacks, or returns nothing when it has both a script and a role. */
export function missingLaunchSettings(env: Record<string, string | undefined>, roleSetting: string): string | undefined {
  const missing = [SCRIPT_ENV, roleSetting].filter((name) => !env[name])
  if (missing.length === 0) return undefined
  return `fake agent: cannot start, ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not set`
}

export type ReplyChoice = { reply: Step[]; exit: number } | { error: string }

/** The reply for the n-th launch of a role (the first launch plays the first reply). */
export function replyFor(script: Script, role: string, launch: number): ReplyChoice {
  const entry = script.roles[role]
  if (!entry) return { error: `fake agent: the script has no role ${role}; it has ${Object.keys(script.roles).join(', ') || 'none'}` }
  const reply = entry.replies[launch - 1]
  if (!reply) return { error: `fake agent: role ${role} has ${entry.replies.length} replies and launch ${launch} has none` }
  return { reply, exit: entry.exit ?? 0 }
}

/** The reply of a chat message: the same rule, counted by message instead of launch. */
export function chatReplyFor(script: Script, role: string, message: number): ReplyChoice {
  const choice = replyFor(script, role, message)
  return 'error' in choice ? { error: choice.error.replace(`launch ${message}`, `message ${message}`) } : choice
}

export function askEvent(ask: { id: string; tool: string; input?: unknown; reason?: string; suggestions?: unknown[] }): Record<string, unknown> {
  return {
    type: 'control_request',
    request_id: ask.id,
    request: {
      subtype: 'can_use_tool',
      tool_name: ask.tool,
      input: ask.input ?? {},
      tool_use_id: ask.id,
      ...(ask.reason === undefined ? {} : { decision_reason: ask.reason }),
      ...(ask.suggestions === undefined ? {} : { permission_suggestions: ask.suggestions }),
    },
  }
}

/** The result of an ask. A refusal carries its message as the text, as Claude Code's result of a denied call does. */
export function toolResultEvent(id: string, denied: boolean, message = 'denied'): Record<string, unknown> {
  return {
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: denied ? message : 'ok', is_error: denied }] },
  }
}

export type InputLine =
  | { kind: 'message'; text: string }
  | { kind: 'answer'; id: string; allow: boolean; message?: string; permissions?: unknown }
  /** The request that stops the turn in progress. */
  | { kind: 'interrupt' }
  | { kind: 'other' }

export function parseInputLine(line: string): InputLine {
  let data: unknown
  try {
    data = JSON.parse(line)
  } catch {
    return line.trim() ? { kind: 'message', text: line } : { kind: 'other' }
  }
  const read = (...path: string[]): unknown => {
    let current = data
    for (const key of path) {
      if (current === null || typeof current !== 'object') return undefined
      current = (current as Record<string, unknown>)[key]
    }
    return current
  }
  if (read('type') === 'control_response') {
    const message = read('response', 'response', 'message')
    return {
      kind: 'answer',
      id: String(read('response', 'request_id') ?? ''),
      allow: read('response', 'response', 'behavior') === 'allow',
      ...(typeof message === 'string' ? { message } : {}),
      ...(read('response', 'response', 'updatedPermissions') === undefined
        ? {}
        : { permissions: read('response', 'response', 'updatedPermissions') }),
    }
  }
  if (read('type') === 'control_request' && read('request', 'subtype') === 'interrupt') return { kind: 'interrupt' }
  if (read('type') === 'user') {
    const content = read('message', 'content')
    if (typeof content === 'string') return { kind: 'message', text: content }
    const parts = Array.isArray(content) ? content : []
    const text = parts
      .map((part) =>
        part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '',
      )
      .join('')
    return { kind: 'message', text }
  }
  return { kind: 'other' }
}

/** Whether a path, resolved from a base folder, stays inside it. Both paths are absolute and normalised. */
export function isInside(base: string, target: string): boolean {
  return target === base || target.startsWith(base.endsWith('/') ? base : `${base}/`)
}
