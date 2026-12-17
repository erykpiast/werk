import {
  type AskDecision,
  type ChatLine,
  type ChatSettings,
  type Envelope,
  type OpenAsk,
  type OpenTurn,
  type QuestionAnswer,
  operationPath,
  TOKEN_HEADER,
  TOKEN_META,
} from '@werk/wire'

/** The server's token, from the meta tag of the served page (#proj-serve-trust). */
export const pageToken = (): string => document.querySelector<HTMLMetaElement>(`meta[name="${TOKEN_META}"]`)?.content ?? ''

/** A call that the server did not take. Its message is the reason that the page shows. */
export class ChatCallError extends Error {}

async function call<R>(name: string, body: unknown): Promise<R> {
  let response: Response
  try {
    response = await fetch(operationPath(name), {
      method: 'POST',
      headers: { 'content-type': 'application/json', [TOKEN_HEADER]: pageToken() },
      body: JSON.stringify(body),
    })
  } catch {
    throw new ChatCallError('server not reachable')
  }
  let envelope: Envelope<R>
  try {
    envelope = (await response.json()) as Envelope<R>
  } catch {
    throw new ChatCallError(response.ok ? 'the server answered with no result' : `the server answered ${response.status}`)
  }
  if (!envelope.ok) throw new ChatCallError(envelope.error)
  return envelope.result
}

export interface ChatRead {
  messages: ChatLine[]
  turns: OpenTurn[]
  /** The whole error of a dead agent. A server that does not say leaves it out. */
  dead?: { error: string } | null
  background?: number
  /** The model, effort and context fill of the conversation. A server that does not say leaves it out. */
  settings?: ChatSettings
}

/** The conversation as the server holds it now (#v0-onechat). */
export const readChat = (): Promise<ChatRead> => call<ChatRead>('chat.read', {})

/** Sends the message with the card open in the address and a turn name. It answers once the agent has the message (#chat-open-card, #chat-turns). */
export const sendChat = (message: string, card: string | undefined, turn: string, via?: 'next-button'): Promise<{ turn: string }> =>
  call('chat.send', { message, turn, ...(card === undefined ? {} : { card }), ...(via === undefined ? {} : { via }) })

/** Stops the turn that runs. */
export const interruptChat = (): Promise<{ stopped: boolean }> => call('chat.interrupt', {})

/** The questions that wait for the person, so that a page that opens later shows them (#chat-approval). */
export const readAsks = (): Promise<OpenAsk[]> => call<{ asks?: OpenAsk[] }>('chat.asks', {}).then((read) => read.asks ?? [])

/** Answers one open question. The server refuses a question that is closed already. */
export const answerAsk = (id: string, decision: AskDecision, answers?: QuestionAnswer[]): Promise<unknown> =>
  call('chat.answer', { id, decision, ...(answers === undefined ? {} : { answers }) })

/** Switches the model: Sonnet with the Opus advisor, or Opus alone. The server refuses it while a turn is open (#chat-model). */
export const setChatModel = (model: string, advisor: string | null): Promise<{ settings: ChatSettings }> => call('chat.model', { model, advisor })

/** Changes the effort. The server refuses it while a turn is open (#chat-effort). */
export const setChatEffort = (effort: string): Promise<{ settings: ChatSettings }> => call('chat.effort', { effort })

/** Clears the context. The server refuses it while a turn is open (#chat-context-pie). */
export const clearChat = (): Promise<{ settings: ChatSettings }> => call('chat.clear', {})
