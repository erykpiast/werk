import type { IndexNode } from '@werk/wire'
import { MAX_RESULTS, searchNodes } from './search.ts'

export interface MenuTrigger {
  trigger: '/' | '#'
  /** What the person typed after the trigger. */
  query: string
  /** Where the word starts and ends in the text. The word ends at the caret. */
  start: number
  end: number
}

/**
 * The word that ends at the caret, when it asks for a menu: it starts with a slash or a hash sign, and what comes before it is whitespace or the start of the text.
 * A backtick before the trigger, or a second slash, hash sign or backtick inside the word, asks for none (#chat-composer-menus).
 */
export function menuTrigger(text: string, caret: number): MenuTrigger | undefined {
  let start = caret
  while (start > 0 && !/\s/.test(text.charAt(start - 1))) start--
  const word = text.slice(start, caret)
  const first = word.charAt(0)
  if (first !== '/' && first !== '#') return undefined
  const query = word.slice(1)
  if (/[/#`]/.test(query)) return undefined
  return { trigger: first, query, start, end: caret }
}

/** The text after a choice: the word becomes the trigger, the name and one space, and the caret goes after the space. */
export function chooseInText(text: string, at: MenuTrigger, name: string): { text: string; caret: number } {
  const insert = `${at.trigger}${name} `
  return { text: `${text.slice(0, at.start)}${insert}${text.slice(at.end)}`, caret: at.start + insert.length }
}

/** The commands that start with the typed text, case ignored, in the order the agent named them. */
export function filterCommands(commands: readonly string[], query: string): string[] {
  const typed = query.toLowerCase()
  return commands.filter((name) => name.toLowerCase().startsWith(typed))
}

/**
 * The cards a hash word lists: first the ids that match, in the order of the header search after a hash (the exact id first),
 * then the cards whose title holds the text, up to the header search's limit. A bare hash sign lists nothing (#chat-composer-menus).
 */
export function filterCards(nodes: readonly IndexNode[], query: string): IndexNode[] {
  const typed = query.trim()
  if (typed === '') return []
  const cards = nodes.filter((node) => node.kind === 'card')
  const byId = searchNodes(cards, `#${typed}`)
  const seen = new Set(byId.map((node) => node.id))
  const lower = typed.toLowerCase()
  const byTitle = cards.filter((node) => !seen.has(node.id) && node.title.toLowerCase().includes(lower))
  return [...byId, ...byTitle].slice(0, MAX_RESULTS)
}
