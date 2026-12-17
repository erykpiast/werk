import type { IndexNode } from '@werk/wire'

/** The most rows a search lists (#ui-search). */
export const MAX_RESULTS = 12

/**
 * The nodes that a typed query finds in the header index, case ignored, at most twelve. Words match the id, the title or the reason,
 * in map order. A query that starts with # matches ids only: the exact id first, then ids that start with it, then ids that contain it.
 */
export function searchNodes(nodes: readonly IndexNode[], query: string): IndexNode[] {
  const typed = query.trim().toLowerCase()
  if (typed === '') return []
  if (typed.startsWith('#')) {
    const id = typed.slice(1)
    if (id === '') return []
    const exact: IndexNode[] = []
    const prefix: IndexNode[] = []
    const inside: IndexNode[] = []
    for (const node of nodes) {
      const at = node.id.toLowerCase()
      if (at === id) exact.push(node)
      else if (at.startsWith(id)) prefix.push(node)
      else if (at.includes(id)) inside.push(node)
    }
    return [...exact, ...prefix, ...inside].slice(0, MAX_RESULTS)
  }
  const found: IndexNode[] = []
  for (const node of nodes) {
    if ([node.id, node.title, node.reason].some((text) => text.toLowerCase().includes(typed))) found.push(node)
    if (found.length === MAX_RESULTS) break
  }
  return found
}
