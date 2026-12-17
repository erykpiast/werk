import type { SubagentDefinition } from '@werk/harness-port'
import type { MapState } from '@werk/map'

/** The top card that holds the build rules. */
const BUILD_RULES_ROOT = 'how'

export interface RuleTitle {
  id: string
  title: string
}

/** The decided cards below `how`, in map order. A decided card below an open one counts, and a ghost does not (#agents-build-rule-titles). */
export function buildRuleTitles(map: MapState): RuleTitle[] {
  const below = (id: string): boolean => {
    const seen = new Set<string>()
    for (let at = map.cards.get(id)?.parent; at && !seen.has(at); at = map.cards.get(at)?.parent) {
      if (at === BUILD_RULES_ROOT) return true
      seen.add(at)
    }
    return false
  }
  return map.order.flatMap((id) => {
    const card = map.cards.get(id)
    return card && card.kind === 'card' && !card.ghost && card.status === 'decided' && below(id) ? [{ id, title: card.title }] : []
  })
}

/** The list of build-rule titles, or an empty string when there is none. */
export function formatTitles(titles: RuleTitle[]): string {
  if (titles.length === 0) return ''
  return [
    '## Build rules of this project',
    '',
    'These are the decided build rules. Follow every one. Open a rule in full with `werk show <id>` when your task touches it.',
    '',
    ...titles.map((rule) => `- #${rule.id} — ${rule.title}`),
    '',
  ].join('\n')
}

export interface PromptParts {
  /** The shipped instruction text. */
  instructions: string
  /** The text of the project's file at the shipped path, or undefined when the file is missing. */
  projectCopy: string | undefined
  titles: RuleTitle[]
}

/** Whether the project already holds the instructions: its file at the shipped path equals the text (#agents-instructions-detect). */
export const hasInstructions = (parts: Pick<PromptParts, 'instructions' | 'projectCopy'>): boolean => parts.projectCopy === parts.instructions

/**
 * The text appended to the end of an agent's own system prompt: the instructions, unless the project holds them, then the titles.
 * Undefined when there is nothing to add.
 */
export function appendedPrompt(parts: PromptParts): string | undefined {
  const sections = [hasInstructions(parts) ? '' : parts.instructions.trimEnd(), formatTitles(parts.titles).trimEnd()].filter((part) => part !== '')
  return sections.length === 0 ? undefined : `${sections.join('\n\n')}\n`
}

export interface Subagent {
  name: string
  definition: SubagentDefinition
}

/** Reads a subagent file: a header with the name, the description and the allowed tools, then the prompt. Undefined when the header is missing a field. */
export function parseSubagent(text: string): Subagent | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!match) return undefined
  const header = new Map<string, string>()
  for (const line of (match[1] as string).split(/\r?\n/)) {
    const at = line.indexOf(':')
    if (at > 0) header.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
  }
  const name = header.get('name')
  const description = header.get('description')
  const prompt = (match[2] as string).trim()
  if (!name || !description || !prompt) return undefined
  const tools = header.get('tools')
  return {
    name,
    definition: {
      description,
      prompt,
      ...(tools
        ? {
            tools: tools
              .split(',')
              .map((tool) => tool.trim())
              .filter(Boolean),
          }
        : {}),
    },
  }
}
