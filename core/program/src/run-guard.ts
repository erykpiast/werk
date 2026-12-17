import type { Blocking } from '@werk/board'
import { ancestors, type MapState } from '@werk/map'

/** A subtree and the cards above it, nearest first: the places where a run in progress blocks a start of the subtree (#build-run-guard). */
export const subtreeChain = (map: MapState, subtree: string): string[] => [subtree, ...ancestors(map, subtree)]

/** The refusal of a start that a run or a plan in progress blocks: it names the blocker and where to find it. */
export function blockingMessage(blocking: Blocking): string {
  return blocking.kind === 'run'
    ? `run ${blocking.id} is in progress on #${blocking.subtree} (process ${blocking.pid}): see its tickets with \`werk ticket list\`, or stop it first`
    : `plan ${blocking.id} is in progress on #${blocking.subtree} (process ${blocking.pid}): its plan card is on the board, and it ends or stops first`
}
