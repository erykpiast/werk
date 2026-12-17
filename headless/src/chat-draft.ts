/** Where a tab keeps the composer draft over a reload. A tab's session storage fits. */
export interface DraftStore {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

export const DRAFT_KEY = 'werk.chat-draft'

/** Stashes the draft before the page reloads. An empty draft stashes nothing, so no stale draft is left behind. */
export function stashDraft(store: DraftStore, draft: string): void {
  if (draft === '') store.remove(DRAFT_KEY)
  else store.set(DRAFT_KEY, draft)
}

/** The draft that was stashed, once: reading it removes it, so a later load starts with an empty composer (#how-dev-loop). */
export function takeDraft(store: DraftStore): string {
  const draft = store.get(DRAFT_KEY)
  store.remove(DRAFT_KEY)
  return draft ?? ''
}

/** A short plain turn name for a message: it holds only letters, digits and dashes, and no two messages of one page share it (#chat-turns). */
export function newTurnName(now: number, count: number): string {
  return `p${now.toString(36)}-${count}`
}

/** The event that a page part fires to put a message in the composer. The chat pane listens, and nothing is sent (#ui-card-page-empty). */
export const COMPOSE_EVENT = 'werk:compose'

/** Asks the chat pane to put the text in its composer. */
export function composeInChat(target: EventTarget, text: string): void {
  target.dispatchEvent(new CustomEvent<string>(COMPOSE_EVENT, { detail: text }))
}

/** The composer after a composed message: the message alone in an empty composer, and after what the person already typed otherwise. */
export const composedDraft = (draft: string, text: string): string => (draft.trim() === '' ? text : `${draft}\n${text}`)
