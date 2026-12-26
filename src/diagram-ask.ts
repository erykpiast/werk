/**
 * #ui-diagram-ask: a connection that no card decides is drawn blank, and each blank edge
 * becomes one question on the map. This module is the pure half: which blank edges still need
 * a question, and what that question says. The sync job proposes the ghosts it returns.
 *
 * One edge, one question, ever. The question's id is derived from the edge, so the log alone
 * says whether it was asked: a question that is open, decided, discarded or removed is still
 * an asked question, and the edge is not asked about a second time.
 */
import type { GridDoc, GridEdge } from './gridsys/parse.ts'
import { WHAT } from './tops.ts'
import type { Event, Graph } from './types.ts'

export type Question = {
  id: string
  edge: string
  title: string
  why: string
  body: string
  parent?: string
}

/** The map id of the question for one edge. `a->b` gives `diagram-ask-a--b`. */
export function questionId(edge: Pick<GridEdge, 'from' | 'to'>): string {
  return `diagram-ask-${edge.from}--${edge.to}`.toLowerCase()
}

/** "Chat pane" reads as "the chat pane" mid-sentence; "CLI" and "MCP server" keep their case. */
export function nounPhrase(title: string): string {
  const t = title.trim()
  const lower = /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t
  return /^the\s/i.test(lower) ? lower : `the ${lower}`
}

/** Every id the log has ever proposed or added, so a discarded question still counts as asked. */
export function askedIds(events: Event[]): Set<string> {
  const out = new Set<string>()
  for (const e of events) {
    if (e.type !== 'node.proposed' && e.type !== 'node.added') continue
    const id = (e.payload as { id?: unknown })?.id
    if (typeof id === 'string') out.add(id)
  }
  return out
}

// The question refines the card that made the "from" part: that card chose the part, and the
// question makes its connection more specific. The "to" part's card is the fallback, then the
// map's root. A card must be live and accepted to be a parent.
function parentFor(doc: GridDoc, edge: GridEdge, graph: Graph): string | undefined {
  const live = (id: string) => graph.nodes.get(id)?.kind === 'card' && !graph.proposed.has(id)
  for (const part of [edge.from, edge.to]) {
    const found = doc.cardById.get(part)?.cards.find(live)
    if (found) return found
  }
  return live(WHAT) ? WHAT : undefined
}

/** The blank edges of a diagram that have never been asked about, each as the question to propose. */
export function questionsToAsk(doc: GridDoc, events: Event[], graph: Graph): Question[] {
  const asked = askedIds(events)
  const out: Question[] = []
  for (const edge of doc.edges) {
    if (!edge.blank) continue
    const id = questionId(edge)
    if (asked.has(id) || out.some((q) => q.id === id)) continue
    const from = doc.cardById.get(edge.from)?.title || edge.from
    const to = doc.cardById.get(edge.to)?.title || edge.to
    const a = nounPhrase(from)
    const b = nounPhrase(to)
    out.push({
      id,
      edge: edge.id,
      title: `How does ${a} talk to ${b}?`,
      why: `The diagram draws ${a} and ${b} as parts that must talk, and no decided card says how. The line stays blank until a card decides it.`,
      body:
        `${a[0].toUpperCase()}${a.slice(1)} and ${b} are both parts of the product, and the diagram draws a blank connection from the first to the second. ` +
        'Decide what passes between them and in which direction. The decided card is then cited on the connection, and the line stops being blank.',
      parent: parentFor(doc, edge, graph),
    })
  }
  return out
}
