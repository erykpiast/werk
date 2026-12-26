/**
 * Everything a chat agent can wait for from the person, as one shape (#chat-approval). The CLI
 * sends each wait as a control request on the agent's output and stays blocked until the answer
 * comes back on its input. Each kind has one entry here: what its card says and which buttons it
 * has, and what reply an answer makes. The pane draws any card the same way, so a new kind needs
 * a new entry here and no screen code.
 *
 * Every request gets a card, also one werk does not know: an agent must never wait in silence.
 * A reply grants something only for an `allow` or `always` on a card that offers it, so no kind
 * can widen what an agent does by itself. Pure: a request in, a card and a reply rule out.
 */
import { alwaysFrom, describeCall, type AskResult, type Decision, type PermissionUpdate } from './permission.ts'

export type Question = {
  question: string
  options?: Array<{ label: string; description?: string }>
  multiSelect?: boolean
}

export type Button = {
  answer: Decision
  text: string
  look?: 'deny' | 'submit'
  /** The button sends the picks of the card's form with the answer. */
  answers?: boolean
  /** Text shown as code after the words, and the hover text of the button. */
  code?: string
  hint?: string
}

/** What the pane shows of one request. */
export type RequestCard = {
  /** The bold first words, such as a tool's name. */
  subject?: string
  says: string
  /** Shown as it is, in a code block. */
  detail?: string
  questions?: Question[]
  buttons: Button[]
}

/** The `control_response` for a request: a success with its body, or an error. */
export type Reply = { response: unknown } | { error: string }

export type PersonRequest = {
  tool: string
  label: string
  input: Record<string, unknown>
  reason?: string
  always?: { label: string; updates: PermissionUpdate[] }
  /** The subagent that asks. Absent for the conversation's own agent. */
  agentId?: string
  toolUseId?: string
  card: RequestCard
  reply: (result: AskResult, updates: PermissionUpdate[]) => Reply
}

const DENIED = 'You denied this in the map. Do not try it again this turn.'
const DETAIL_LIMIT = 2000

const DENY: Button = { answer: 'deny', text: 'Deny', look: 'deny' }
const DECLINE: Button = { answer: 'deny', text: 'Decline', look: 'deny' }

const text = (v: unknown) => (typeof v === 'string' ? v : undefined)
const object = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** A tool call: a permission question, or the agent's own question to the person. */
function toolCall(request: any): PersonRequest {
  const tool = String(request.tool_name ?? '')
  const input = object(request.input)
  const always = alwaysFrom(request.permission_suggestions)
  const questions = tool === 'AskUserQuestion' && Array.isArray(input.questions) ? (input.questions as Question[]) : []
  const card: RequestCard = questions.length
    ? { says: 'Asks a question.', questions, buttons: [DECLINE, { answer: 'deny', text: 'Submit answer', look: 'submit', answers: true }] }
    : {
        subject: tool,
        says: 'wants to run.',
        detail: describeCall(tool, input),
        buttons: [
          { answer: 'allow', text: 'Allow once' },
          // The CLI proposed nothing to widen to: a button here would have to invent a rule.
          ...(always
            ? [{ answer: 'always' as const, text: 'Always allow', code: always.label, hint: `Stops asking about ${always.label}` }]
            : []),
          DENY,
        ],
      }
  return {
    tool,
    label: describeCall(tool, input),
    input,
    reason: text(request.decision_reason_type),
    always,
    agentId: text(request.agent_id),
    toolUseId: text(request.tool_use_id),
    card,
    // A deny ends this one call, not the turn. Its message can be the person's picked answer:
    // a refusal is the only reply that carries free text (#chat-question-form).
    reply: ({ decision, message }, updates) =>
      decision === 'deny'
        ? { response: { behavior: 'deny', message: message ?? DENIED, interrupt: false } }
        : // The input goes back unchanged: werk never rewrites a call it only approves.
          { response: { behavior: 'allow', updatedInput: input, ...(updates.length ? { updatedPermissions: updates } : {}) } },
  }
}

type Field = { key: string; type: string; question: Question }

const YES = 'Yes'

/** The form fields of an MCP input schema. Null when a field is of a type the form cannot fill. */
function fieldsOf(schema: unknown): Field[] | null {
  const fields: Field[] = []
  for (const [key, raw] of Object.entries(object(object(schema).properties))) {
    const p = object(raw)
    const type = String(p.type ?? 'string')
    if (!['string', 'number', 'integer', 'boolean'].includes(type)) return null
    const choices = Array.isArray(p.enum) ? p.enum.map(String) : type === 'boolean' ? [YES, 'No'] : []
    const question = [text(p.title) ?? key, text(p.description)].filter(Boolean).join(' — ')
    fields.push({ key, type, question: { question, options: choices.map((label) => ({ label })) } })
  }
  return fields
}

/** The values of a filled form, each in the type its field asks for. An empty field is left out. */
function contentOf(fields: Field[], picks: string[][]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  fields.forEach(({ key, type }, i) => {
    const pick = picks[i]?.[0]
    if (pick === undefined) return
    if (type === 'boolean') out[key] = pick === YES
    else if (type === 'string') out[key] = pick
    else out[key] = Number.isFinite(Number(pick)) ? Number(pick) : pick
  })
  return out
}

/** An MCP server asks the person for input: a form, or a page to open. */
function mcpInput(request: any): PersonRequest {
  const server = String(request.mcp_server_name ?? 'an MCP server')
  const message = String(request.message ?? '')
  const url = text(request.url)
  const fields = url ? [] : fieldsOf(request.requested_schema)
  const questions = (fields ?? []).map((f) => f.question)
  const accept: Button | null = url
    ? { answer: 'allow', text: 'Done' }
    : fields === null
      ? null
      : questions.length
        ? { answer: 'allow', text: 'Send answer', look: 'submit', answers: true }
        : { answer: 'allow', text: 'Accept' }
  const detail = [message, url, fields === null ? 'werk cannot fill this form. You can only decline it.' : '']
  return {
    tool: `mcp:${server}`,
    label: message || `${server} asks for input`,
    input: object(request),
    card: {
      subject: server,
      says: 'asks for input.',
      detail: detail.filter(Boolean).join('\n'),
      ...(questions.length ? { questions } : {}),
      buttons: [DECLINE, ...(accept ? [accept] : [])],
    },
    reply: ({ decision, picks }) => {
      if (decision === 'deny' || !accept) return { response: { action: 'decline' } }
      return { response: { action: 'accept', ...(fields?.length ? { content: contentOf(fields, picks ?? []) } : {}) } }
    },
  }
}

/** A kind werk has no entry for. The person sees it whole and can only refuse it. */
function unknownRequest(request: any): PersonRequest {
  const subtype = String(request.subtype ?? 'no name')
  return {
    tool: subtype,
    label: `A request of the kind "${subtype}"`,
    input: object(request),
    card: {
      says: `Sent a request of the kind "${subtype}", which werk does not know.`,
      detail: JSON.stringify(request, null, 2).slice(0, DETAIL_LIMIT),
      buttons: [{ answer: 'deny', text: 'Refuse', look: 'deny' }],
    },
    reply: () => ({ error: 'The person refused this request in werk.' }),
  }
}

/** By the request's subtype. A new kind of wait is one more line here. */
const KINDS: Record<string, (request: any) => PersonRequest> = {
  can_use_tool: toolCall,
  elicitation: mcpInput,
}

export function personRequest(request: any): PersonRequest {
  const subtype = String(request?.subtype)
  return (Object.hasOwn(KINDS, subtype) ? KINDS[subtype] : unknownRequest)(request ?? {})
}
