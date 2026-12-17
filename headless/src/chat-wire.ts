import {
  ATTACHMENTS_PATH,
  type AskDecision,
  type ChatLine,
  type ChatSettings,
  type Envelope,
  type OpenAsk,
  type OpenTurn,
  operationPath,
  type QuestionAnswer,
  TOKEN_HEADER,
  TOKEN_META,
} from '@werk/wire'

/** The server's token, from the meta tag of the served page (#proj-serve-trust). */
export const pageToken = (): string => document.querySelector<HTMLMetaElement>(`meta[name="${TOKEN_META}"]`)?.content ?? ''

/** A call that the server did not take. Its message is the reason that the page shows. */
export class ChatCallError extends Error {}

export async function call<R>(name: string, body: unknown): Promise<R> {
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
export const sendChat = (
  message: string,
  card: string | undefined,
  turn: string,
  images: { token: string; name: string }[] = [],
  via?: 'next-button',
): Promise<{ turn: string }> =>
  call('chat.send', {
    message,
    turn,
    ...(card === undefined ? {} : { card }),
    ...(images.length === 0 ? {} : { images }),
    ...(via === undefined ? {} : { via }),
  })

/** The commands that the agent named when it started, read each time a slash word opens the menu. A read carries no token (#chat-command-source). */
export const readChatCommands = async (): Promise<string[]> => {
  const response = await fetch(operationPath('chat.commands'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  const envelope = (await response.json()) as Envelope<{ commands: string[] }>
  if (!envelope.ok) throw new ChatCallError(envelope.error)
  return envelope.result.commands
}

/** The address of a stored image, by the name that the upload answered with. */
export const imageAddress = (name: string): string => `${ATTACHMENTS_PATH}/${encodeURIComponent(name)}`

/** Uploads an image at once, as its own bytes. It answers the stored name, or fails with the server's reason (#chat-images). */
export async function uploadImage(file: Blob): Promise<string> {
  let response: Response
  try {
    response = await fetch(ATTACHMENTS_PATH, { method: 'POST', headers: { [TOKEN_HEADER]: pageToken() }, body: file })
  } catch {
    throw new ChatCallError('server not reachable')
  }
  let envelope: Envelope<{ name: string }>
  try {
    envelope = (await response.json()) as Envelope<{ name: string }>
  } catch {
    throw new ChatCallError(`the server answered ${response.status}`)
  }
  if (!envelope.ok) throw new ChatCallError(envelope.error)
  return envelope.result.name
}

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
