/**
 * The pure half of the visual judge (#pipe-visual-review): which screenshots it reads, which
 * card images may be targets, and its prompt. Split from visual.ts so the 90% line gate can
 * hold it — see #werk-test-scope-src0-pure-scope.
 */
import { BLOCKING, SEVERITIES } from './rubric.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Graph, GraphNode } from './types.ts'

/** The card that holds the UI principles: the global reference of every judge session
 *  (#pipe-visual-global). Its decided subtree belongs to it. */
export const UI_PRINCIPLES = 'how-ui-bar'

/** The most screenshots one judge session reads. One image is under 5k tokens. */
export const MAX_SHOTS = 12

/** An image on a card, with the text around it. Whether it is a target is the card's words,
 *  so the judge reads them (#pipe-visual-reference). */
export type CardImage = { card: string; name: string; alt: string; context: string }

/** One screenshot to judge. `before` is the same screen on the main line (#pipe-visual-before). */
export type Shot = { name: string; path: string; before?: string }

const IMAGE = /!\[([^\]]*)\]\(\/api\/image\?name=([A-Za-z0-9][\w.-]*)\)/g
const strip = (s: string | undefined) => (s ?? '').replace(IMAGE, '').trim()

/** Each image in a card's body, with its own paragraph and the paragraphs on each side. */
export function cardImages(n: GraphNode): CardImage[] {
  const paras = (n.body ?? '').split(/\n\s*\n/)
  return paras.flatMap((p, i) =>
    [...p.matchAll(IMAGE)].map((m) => ({
      card: n.id,
      name: m[2],
      alt: m[1],
      context: [strip(paras[i - 1]), strip(p), strip(paras[i + 1])].filter(Boolean).join('\n'),
    })),
  )
}

/** The UI principles card and its decided, accepted subtree, the card first. */
export function globalCards(g: Graph): GraphNode[] {
  const root = g.nodes.get(UI_PRINCIPLES)
  if (!root || root.proposed) return []
  const out = [root]
  for (let i = 0; i < out.length; i++) {
    for (const e of g.edges) {
      const kid = e.type === 'refines' && e.to === out[i].id ? g.nodes.get(e.from) : undefined
      if (kid?.kind === 'card' && kid.status === 'decided' && !kid.proposed && !out.includes(kid)) out.push(kid)
    }
  }
  return out
}

/** The screenshots that are new or differ from the main line, by name. A screen the change
 *  did not touch is not judged again. */
export function changedShots(now: Record<string, string>, main: Record<string, string>): string[] {
  return Object.keys(now)
    .filter((name) => main[name] !== now[name])
    .sort()
}

const cardText = (n: GraphNode) => [`### #${n.id} — ${n.title}`, n.why ? `why: ${n.why}` : '', n.body ?? ''].filter(Boolean).join('\n')

const imageLine = (i: CardImage, dir: string) => `- ${dir}/${i.name} (on #${i.card}${i.alt ? `, "${i.alt}"` : ''})\n  Text around it: ${i.context.replace(/\n/g, ' / ') || '(none)'}`

export function visualPrompt(p: {
  ticket: ParsedTicket
  shots: Shot[]
  /** The UI principles card and its subtree (#pipe-visual-global). */
  principles: GraphNode[]
  /** The decided cards of the ticket's closure (#pipe-visual-ticket). */
  cards: GraphNode[]
  /** The folder that holds every card image. */
  attachments: string
}): string {
  const global = p.principles.flatMap(cardImages)
  const globalIds = new Set(p.principles.map((n) => n.id))
  const cited = new Set(p.ticket.cites)
  const own = p.cards.filter((n) => !globalIds.has(n.id)).flatMap(cardImages)
  const ownLines = own.map((i) => `${imageLine(i, p.attachments)}${cited.has(i.card) ? '\n  (a cited card)' : ''}`)
  return `You are the visual judge of a change that already passed its checks, its grader and its code review. You run headless: you may not ask a question.

The checks read the page structure and the review read the code. You judge how the changed screens look. Open each screenshot below with the Read tool and look at it.

## The change

Ticket: ${p.ticket.title}

${p.ticket.whatToBuild}

Acceptance criteria:
${p.ticket.acceptance.map((a) => `- ${a}`).join('\n')}

A difference that the ticket asks for is not a finding.

## Screenshots to judge

${p.shots.map((s) => `- ${s.path}${s.before ? `\n  The same screen on the main line: ${s.before}` : '\n  A new screen: nothing on the main line to compare with.'}`).join('\n')}

Where a screen has a main-line screenshot, read both. Report only where the new screen is worse: an element that lost its alignment, spacing or contrast, or a control that is harder to find. The main-line screenshot is not a target to copy.

## The UI principles

Every screen follows these cards.

${p.principles.length ? p.principles.map(cardText).join('\n\n') : '(none on the map)'}

## Target images

A card image is a target only when the text beside it says what to match, for example "the screen looks exactly like this" or "match the layout, not the colours". Read the text around each image below. Open only the images that are targets, and check only what their text names. An image with no such text illustrates an idea: do not compare with it.

When two targets name the same thing, the more specific one wins: an image on a ticket card wins over an image on a UI principles card, and an image on a cited card wins over an image on a card it depends on.

Images on the UI principles cards:
${global.length ? global.map((i) => imageLine(i, p.attachments)).join('\n') : '(none)'}

Images on this ticket's cards:
${ownLines.length ? ownLines.join('\n') : '(none)'}

## Your answer

For each finding give a severity (${SEVERITIES.join(', ')}), the screenshot path as "file", the impact a person sees, and a fix. ${BLOCKING.join(' and ')} send the change back to the builder: use them only when a person would call the screen broken, clearly worse than on the main line, or not matching a target. Everything else is advice for the person.

Answer with only a JSON array, empty when you find nothing:

[{"severity": "HIGH", "file": "<screenshot path>", "impact": "<what a person sees>", "fix": "<what to change>"}]`
}
