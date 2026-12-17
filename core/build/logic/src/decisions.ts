import type { Decision } from '@werk/board'

/** A decided card by id and title, so that a pass can see what the map already holds (#build-missing-decision). */
export interface IndexCard {
  id: string
  title: string
}

/** A decision as a short label, `<ticket> d<n>`: the ticket and the decision's number among the ticket's decisions. */
export function decisionLabel(decision: Decision): string {
  return `${decision.ticket} ${decision.id.slice(decision.ticket.replace('/', '-').length + 1)}`
}

/**
 * The decisions that earlier builders of the run recorded. Every later builder and grader holds to each one as if it were a decided card (#build-agent-decisions).
 * Returns no lines when the run has none.
 */
export function decisionsSection(decisions: Decision[]): string[] {
  if (decisions.length === 0) return []
  return [
    '## Decisions made during this run',
    '',
    'No decided card gave these, so an agent of this run chose each one. The person reviews them after the run. Until then, hold to each as if it were a decided card. A diff that follows one does not contradict the cards, and a gap one of them answers is closed.',
    '',
    ...decisions.map((d) => `- ${decisionLabel(d)}: ${d.rule} ${d.why}`),
    '',
  ]
}

/** Every decided card by id and title, and the rule to search the map before deciding anything (#build-missing-decision). */
export function indexSection(index: IndexCard[]): string[] {
  return [
    '## The map',
    '',
    'The cards above are the ones this ticket cites. The rest of the map holds other decided cards, and one of them may already answer a question this ticket raises. Here is every decided card, by id and title:',
    '',
    ...index.map((card) => `- #${card.id} — ${card.title}`),
    '',
    'Before you decide anything that no card above gives — a name, a boundary, a data shape, an address, a trade-off — search the map for the terms of the question, and read every card that matches:',
    '',
    '    werk search "<term>" ["<term>" ...]',
    '    werk show <card-id>',
    '',
    'A decided card that answers the question binds you the same as a cited card. Only when the search finds no answer, decide it yourself.',
    '',
  ]
}

/**
 * What a builder must do before it finishes: close the card obligation of its build, with a decision for each choice no card gives, or with a record of the
 * cards it followed (#build-card-obligation, #build-decision-scope). A builder's `werk` works on a scratch map, so both calls name the real map.
 */
export function obligationSection(input: { ticket: string; obligation: string }): string[] {
  return [
    `This build has a card obligation, \`${input.obligation}\`. Close it before you finish, in one of two ways. Run both calls with \`WERK_REAL_MAP=1\` in front: they write to the real project, not to your scratch map.`,
    '',
    'A. Each time you make a decision that no card gives — not a cited card, not a card your search found, and not a decision listed above — record it at the moment you make it, and build on it. Never stop to ask: no person is here, and the person reviews every recorded decision after the run. Do not add, link or change cards yourself.',
    '',
    'Record a decision only for a choice a person can judge from its words: a behaviour that a person or another agent sees, a limit on what the product may do, or a structure that later tickets must follow. A name, a path, an address, a port, a message format, a tool setting, or the inside of one module is not a decision: pick it, and let the code hold it. When unsure, ask: could a person who reads only the rule prefer another answer for a reason of their own? If not, it is not a decision — pick it and let the code hold it.',
    '',
    'Pick the answer by this guideline, in order: the answer a careful engineer would recommend; the one that is safest when it turns out wrong; the easiest to undo; the smallest change; the closest to what the code already does.',
    '',
    `    WERK_REAL_MAP=1 werk decide ${input.ticket} --question "<the question no card answers>" --option "<an answer> — <what it gives>" --option "<another answer> — <why it loses>" --chosen "<the label of the chosen option, the words before its dash>" --rule "<the chosen answer, as a rule in one sentence>" --why "<why it wins>" --review "<the condition under which the choice should be reviewed>" --card <the cited card it refines> [--card <another card it rests on> --basis "<that card's id> — <what the choice takes from it>" ...] [--unchallenged "<why no other option was weighed>"]`,
    '',
    'Write --chosen exactly as the label of its option, the words before the dash. Give --review the condition under which a person should review the choice: what they would see, try or learn that shows it was wrong. Give --card first the cited card the rule refines, then each other card the choice rests on. For each of those other cards, add one --basis line that says what the choice takes from it. If you weighed no other answer, give only the chosen --option and add --unchallenged "<why no other option was weighed>"; a call with one option and no --unchallenged is refused.',
    '',
    'B. When every choice in your diff came from a cited card, a card your search found, or a recorded decision, or is not a decision by the rule above, record that, and name those cards.',
    '',
    `    WERK_REAL_MAP=1 werk followed ${input.obligation} --cards <card-id>,<card-id>`,
    '',
  ]
}
