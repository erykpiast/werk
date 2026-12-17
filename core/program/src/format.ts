import type { Card } from '@werk/map'

/** The text that the show operation prints for one card. */
export function formatCard(card: Card): string {
  const lines = [`#${card.id} — ${card.title}`, `status: ${card.status}`]
  if (card.parent) lines.push(`parent: #${card.parent}`)
  if (card.why) lines.push('', card.why)
  if (card.body) lines.push('', card.body)
  return `${lines.join('\n')}\n`
}

export interface VerbLine {
  name: string
  summary: string
  usage: string
}

/** The list of registered verbs, each with its usage and what it does. */
export function formatVerbList(verbs: VerbLine[]): string {
  const width = Math.max(0, ...verbs.map((verb) => verb.usage.length))
  return `${['werk verbs:', ...verbs.map((verb) => `  ${verb.usage.padEnd(width)}  ${verb.summary}`)].join('\n')}\n`
}
