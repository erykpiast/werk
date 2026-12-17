import type { Card, SetAside } from '@werk/map'
import type { ShownLink } from '@werk/wire'

/** The text that the show operation prints for one card, with each link and its reason, a held link marked. */
export function formatCard(card: Card, links: ShownLink[] = []): string {
  const lines = [`#${card.id} — ${card.title}`]
  if (card.kind !== 'card') lines.push(`kind: ${card.kind}`)
  lines.push(`status: ${card.status}${card.ghost ? ' (proposed)' : ''}`)
  if (card.who) lines.push(`who decides: ${card.who}`)
  if (card.parent) lines.push(`parent: #${card.parent}`)
  for (const [label, value] of [
    ['no basis', card.noBasis],
    ['unchallenged', card.unchallenged],
    ['why not', card.whyNot],
    ['url', card.url],
    ['finding', card.finding],
  ] as const) {
    if (value) lines.push(`${label}: ${value}`)
  }
  if (card.why) lines.push('', card.why)
  if (card.body) lines.push('', card.body)
  if (links.length > 0) {
    lines.push('', 'links:')
    for (const link of links) {
      const [from, to] = [`#${link.from}`, `#${link.to}`]
      lines.push(`  ${from} --${link.type}--> ${to}${link.held ? ' (held)' : ''}`)
      if (link.why) lines.push(`    ${link.why}`)
    }
  }
  return `${lines.join('\n')}\n`
}

/** One warning per log line that the fold set aside, printed before the result of a reading verb. */
export function formatWarnings(setAside: SetAside[]): string {
  return setAside.map(({ line, rule }) => `warning: log line ${line} is set aside: ${rule}\n`).join('')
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
