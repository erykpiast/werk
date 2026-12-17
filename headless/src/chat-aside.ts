import type { ChatUpdate, OpenAsk } from '@werk/wire'

/** What the pane shows besides the thread: the open questions, the death of the agent, and the count of its background tasks (#chat-approval, #chat-dead-agent, #chat-background-agents). */
export interface Aside {
  /** In the order they came. Every page shows the same list, because each closes by the server's update. */
  asks: OpenAsk[]
  /** The whole error output of the dead agent, or null while an agent lives. */
  dead: string | null
  background: number
}

export const emptyAside = (): Aside => ({ asks: [], dead: null, background: 0 })

export type AsideAction =
  /** The state as the server holds it now: a page that opens later reads the open questions first. */
  { type: 'loaded'; asks: OpenAsk[]; dead: string | null; background: number } | { type: 'update'; update: ChatUpdate }

/** The aside after an action. A repeated update changes nothing, so a replay is safe. */
export function reduceAside(aside: Aside, action: AsideAction): Aside {
  if (action.type === 'loaded') return { asks: action.asks, dead: action.dead, background: action.background }
  const { update } = action
  switch (update.type) {
    case 'chat.ask':
      return aside.asks.some((ask) => ask.id === update.ask.id) ? aside : { ...aside, asks: [...aside.asks, update.ask] }
    case 'chat.ask_closed':
      return { ...aside, asks: aside.asks.filter((ask) => ask.id !== update.id) }
    case 'chat.dead':
      return { ...aside, dead: update.error }
    case 'chat.background':
      return { ...aside, background: update.count }
    default:
      return aside
  }
}

/** The first line of an error: the cause is usually there (#chat-pane-dead). */
export const firstLine = (error: string): string =>
  error
    .split('\n')
    .find((line) => line.trim() !== '')
    ?.trim() ?? error.trim()

/** Whether the conversation reads as running: a turn is open, or a background task still runs (#chat-background-agents). */
export const isBusy = (turnRunning: boolean, aside: Aside): boolean => turnRunning || aside.background > 0
