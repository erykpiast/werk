import { type BoardEvent, type BoardState, refusal } from '@werk/board'
import { OperationError } from '@werk/wire'

export function event(type: string, actor: string, fields: Record<string, unknown>): BoardEvent {
  return { type, at: new Date().toISOString(), actor, ...fields }
}

/** Appends one event, or throws the reason that the board refuses it. The refusal is the rule of the fold. */
export async function commit(state: BoardState, append: (e: BoardEvent) => Promise<void>, e: BoardEvent): Promise<void> {
  const why = refusal(state, e)
  if (why) throw new OperationError(why, 'refused')
  await append(e)
}
