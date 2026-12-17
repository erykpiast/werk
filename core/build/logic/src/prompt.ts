import { type Decision, RETRY_CAP } from '@werk/board'
import { decisionsSection, type IndexCard, indexSection, obligationSection } from './decisions.ts'
import type { PortRange } from './env.ts'

export interface PromptCard {
  id: string
  title: string
  why: string
  body: string
  /** The options weighed and rejected for the card, each with the reason it lost. */
  options: { title: string; whyNot: string }[]
}

export interface PromptInput {
  /** The ticket file as it stands. */
  ticket: string
  /** The spec lines of the stories the ticket delivers. */
  stories: string[]
  cards: PromptCard[]
  checks: string[]
  /** The range of ports of the builder's tree. Absent when the tree has none. */
  ports?: PortRange
  /** The ticket's id, which a decision names. */
  ticketId?: string
  /** The id of the card obligation of this build. Absent when the build has none. */
  obligation?: string
  /** Every decision that earlier builders of the run recorded. */
  decisions?: Decision[]
  /** Every decided card by id and title. */
  index?: IndexCard[]
  /** The pass number within the build, counting from 1. */
  pass: number
  /** The end of the last failure, already cut. Absent on the first pass. */
  failure?: string
}

const RULES = [
  'You run headless. You may not ask a question, and you may not use AskUserQuestion. If the brief leaves something open, pick a reasonable reading and say so in one short line at the end of your answer.',
  'Do not weaken, skip, or delete a test to make a check pass.',
  'The loop commits anything you leave uncommitted when you exit. Then it runs the checks itself, and that run is the verdict.',
]

function cardText(card: PromptCard): string[] {
  const lines = [`### #${card.id} — ${card.title}`, `why: ${card.why}`]
  if (card.body.trim() !== '') lines.push(card.body.trim())
  if (card.options.length > 0)
    lines.push('Options that were weighed and rejected:', ...card.options.map((o) => `- ${o.title} — rejected because ${o.whyNot}`))
  return lines
}

function portLines(ports: PortRange | undefined): string[] {
  if (!ports) return []
  return [
    '## Ports',
    '',
    `Other builds and merges run their checks on this machine at the same time. Every server you or a test start takes its port from the range \`$WERK_PORT_FIRST\` to \`$WERK_PORT_LAST\` in your environment (${ports.first} to ${ports.last}), and the checks get the same range. Never fix one port in code or in a test.`,
    '',
    'A `werk` that you run from your shell works on a scratch map of your own, which is removed when the build ends. To change the real map, run it with `WERK_REAL_MAP=1` set.',
    '',
  ]
}

/**
 * The text that starts one builder pass: the implement skill, then the ticket, the spec lines of its stories, the cards it cites with their
 * rejected options, its checks, and the last failure (#build-implement, #build-stateless). A pass is a fresh agent, so the text holds everything it gets.
 */
export function builderPrompt(input: PromptInput): string {
  const lines = ['/implement the ticket below.', '', ...RULES, '']
  lines.push(
    input.pass === 1 && input.failure === undefined
      ? `You are pass 1 of at most ${RETRY_CAP} in a build loop. Each pass is a fresh agent. Nothing has been done yet.`
      : `You are pass ${input.pass} of at most ${RETRY_CAP} in a build loop. Each pass is a fresh agent. Earlier passes left their work on the branch: read it with git.`,
    '',
    '## Ticket',
    '',
    input.ticket.trim(),
    '',
    '## User stories it delivers',
    '',
    ...(input.stories.length > 0 ? input.stories : ['The ticket delivers no story.']),
    '',
    '## Decided cards this ticket cites',
    '',
  )
  if (input.cards.length === 0) lines.push('The ticket cites no card.')
  for (const card of input.cards) lines.push(...cardText(card), '')
  lines.push(
    '## Checks',
    '',
    'The loop runs each check after you exit. Run them yourself as well.',
    '',
    ...input.checks.map((c) => `- \`make ${c}\``),
    '',
    ...portLines(input.ports),
    ...(input.index === undefined ? [] : indexSection(input.index)),
    ...(input.obligation === undefined || input.ticketId === undefined
      ? []
      : obligationSection({ ticket: input.ticketId, obligation: input.obligation })),
    ...decisionsSection(input.decisions ?? []),
    '## Last failure',
    '',
  )
  lines.push(input.failure === undefined ? 'Nothing has failed yet.' : input.failure)
  return `${lines.join('\n')}\n`
}
