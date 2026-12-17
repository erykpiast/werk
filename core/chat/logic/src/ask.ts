/** The tool whose call is a question to the person (#chat-question-form). */
export const QUESTION_TOOL = 'AskUserQuestion'

/** What the person decided: allow once, always allow, deny, or a picked answer to the agent's question (#chat-ask-log). */
export type AskDecision = 'allow' | 'always' | 'deny' | 'answer'

/** A question that waits for the person: the call the engine could not settle (#chat-approval). */
export interface OpenAsk {
  id: string
  conversation: string
  tool: string
  /** The whole call, as the agent made it. */
  input: unknown
  /** The reason Claude Code gave, as it was sent. */
  reason?: string
  /** The allow rules and folders that Claude Code suggested. Always allow is offered only when there is one. */
  rules: string[]
  directories: string[]
}

/** The person's answer to one question of the agent: the labels picked, and the words typed into the free-text row. */
export interface QuestionAnswer {
  question: string
  picks: string[]
  text?: string
}

/** The reply that carries a person's answers to the agent, one line per question: For "<question>": <picked labels>. */
export function answerMessage(answers: QuestionAnswer[]): string {
  return answers
    .map((answer) => {
      const picked = [...answer.picks, ...(answer.text?.trim() ? [answer.text.trim()] : [])]
      return `For "${answer.question}": ${picked.join(', ')}`
    })
    .join('\n')
}

/** What a conversation may do with no question: the rules and folders its person chose with Always allow (#chat-always-allow). */
export interface AllowChoices {
  rules: string[]
  directories: string[]
}

export type AllowFile = Record<string, AllowChoices>

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

/** The choices of each conversation in an allow file. A file that is missing or broken counts as no choices. */
export function parseAllowFile(text: string | undefined): AllowFile {
  if (text === undefined) return {}
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return {}
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return {}
  const file: AllowFile = {}
  for (const [name, entry] of Object.entries(data)) {
    if (entry === null || typeof entry !== 'object') continue
    const { rules, directories } = entry as Record<string, unknown>
    file[name] = { rules: strings(rules), directories: strings(directories) }
  }
  return file
}

const unique = (items: string[]) => [...new Set(items)]

/** The file with a conversation's entry grown by rules and folders, each kept once. */
export function addAllowed(file: AllowFile, conversation: string, rules: string[], directories: string[]): AllowFile {
  const entry = file[conversation] ?? { rules: [], directories: [] }
  return { ...file, [conversation]: { rules: unique([...entry.rules, ...rules]), directories: unique([...entry.directories, ...directories]) } }
}

/** One line of the ask log: when, the tool, the call, the reason, the decision and what an Always allow added. */
export function askLogLine(ask: OpenAsk, decision: AskDecision, at: string, added: AllowChoices = { rules: [], directories: [] }): string {
  const line = { at, tool: ask.tool, call: ask.input, reason: ask.reason ?? null, decision, rules: added.rules, directories: added.directories }
  return `${JSON.stringify(line)}\n`
}
