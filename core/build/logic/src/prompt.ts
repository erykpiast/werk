import { type Decision, NAMEABLE_CAUSES, RETRY_CAP } from '@werk/board'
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
  /** Set when this pass is a decision pass: a builder named a spec gap, or findings came back in one area in two passes in a row (#build-missing-decision). The question is the one the builder named. */
  decisionPass?: { question?: string }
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

/** How a builder names the cause of the last failure with a board operation, so that the loop reads it and parses no text (#build-dispute-builder-names-cause-last). */
export function causeSection(ticket: string): string[] {
  return [
    '## Name the cause of the last failure',
    '',
    'The loop reads the cause you name and never reads your text. After you read the last failure below, you may name its cause once, with this call:',
    '',
    `    WERK_REAL_MAP=1 werk ticket cause ${ticket} --cause <${NAMEABLE_CAUSES.join('|')}> --reason "<why>" [--question "<one sentence>"] [--line "<grader line> — <why it is wrong>" ...]`,
    '',
    'A spec gap needs --question: the one sentence that no cited card answers. A false finding needs one --line for each grader line you dispute, written as the line id, a dash and your reason; a line you do not name stays in force. Never name check infrastructure or flaky: the check run sets those two. The record is optional, and it never makes a pass free.',
    '',
  ]
}

/** What a decision pass does before it builds (#build-missing-decision). */
export function decisionPassSection(decisionPass: { question?: string }, ticket: string): string[] {
  return [
    '## This pass is a decision pass',
    '',
    decisionPass.question === undefined
      ? 'The last passes failed in the same area again. A question that no cited card answers probably holds the ticket back. Find it first.'
      : `A pass named a spec gap. The question that no cited card answers is: ${decisionPass.question}`,
    '',
    'Before you build, do these in order:',
    '',
    '1. State the question in one sentence.',
    '2. Search the map for the terms of the question, and read every match. A decided card or a decision above that answers it binds you: build on it and decide nothing.',
    `3. Only when the search finds no answer, list the answers you see and pick one by this guideline: the answer that is safest when it turns out wrong and easiest to undo (deny by default, least privilege, the smallest interface, no data deleted). On a tie, pick the answer that changes the fewest decided cards.`,
    `4. Record the answer with the decide call for ${ticket} above, then build on it. Never write a card and never wait for a person.`,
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
    ...(input.decisionPass === undefined || input.ticketId === undefined ? [] : decisionPassSection(input.decisionPass, input.ticketId)),
    ...(input.failure === undefined || input.ticketId === undefined ? [] : causeSection(input.ticketId)),
    '## Last failure',
    '',
  )
  lines.push(input.failure === undefined ? 'Nothing has failed yet.' : input.failure)
  return `${lines.join('\n')}\n`
}
