import type { Plan } from '../events.ts'
import { takenBy } from '../removal.ts'
import type { MapState } from '../state.ts'
import { requireId } from './shared.ts'

export interface RemoveRequest {
  id: string
  reparent?: boolean
}

const names = (ids: string[]) => ids.map((id) => `#${id}`).join(', ')

/** The person's removal applies at once. An agent's removal is a pending change that the person accepts. */
export function planRemove(state: MapState, request: RemoveRequest, byPerson: boolean): Plan {
  const id = requireId(request.id, 'a removal')
  const reparent = request.reparent === true
  if (!byPerson) {
    return {
      events: [{ type: 'map:removal-proposed', id, reparent }],
      lines: [`proposed the removal of #${id}: it stays in the map as a pending removal until the person accepts it`],
    }
  }
  const { nodes } = takenBy(state, id, reparent)
  return {
    events: [{ type: 'map:removed', id, reparent }],
    lines: [`removed ${names(nodes)}`, `A restore brings them back: werk restore ${id}`],
  }
}

export function planRestore(state: MapState, request: { id: string }): Plan {
  const id = requireId(request.id, 'a restore')
  const nodes = state.removals.find((removal) => removal.id === id)?.nodes ?? [id]
  return { events: [{ type: 'map:restored', id }], lines: [`restored ${names(nodes)}`] }
}

export interface RemovedEntry {
  id: string
  title: string
  nodes: string[]
  reparented: string[]
}

/** Every removal in force, oldest first. */
export function listRemoved(state: MapState): RemovedEntry[] {
  return state.removals.map((removal) => ({
    id: removal.id,
    title: state.removed.get(removal.id)?.title ?? '',
    nodes: removal.nodes,
    reparented: removal.reparented,
  }))
}
