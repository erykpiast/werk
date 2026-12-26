/**
 * Writing a follow-up ticket: a new ticket file in the run's folder, put on the board by the
 * one-ticket form of the place operation (#build-followup-file). A red check at the merge files one (#ms-merge-red-follow-up), a held-out step that fails files one (#lp-heldout-feedback), so does a ticket
 * that merged with small grader gaps (#st-grade-defer), and so does a
 * decision a merged ticket was built on that changed or went (#st-build-missing-decision).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { Ticket } from './board.ts'
import { decisionFollowUpText } from './decision-pass.ts'
import { decisionStepText, sourcesFile, stepsFile } from './heldout-text.ts'
import type { Step } from './heldout-text.ts'
import { failureLines } from './failure-record.ts'
import { tail } from './loop-prompt.ts'
import { MAX_TICKET_CHARS, parseTicket, ticketChecks, type ParsedTicket } from './ticket.ts'
import { placeFollowUp } from './ticket-place.ts'
import { citePrints } from './ticket-watch.ts'
import type { Graph } from './types.ts'

/** #build-grade-defer: a follow-up passes the same ticket checks as any ticket, so each file
 *  path in text it quotes is cut to the bare file name. A whole path only, with or without a
 *  line number after it; a URL stays. */
export function bareFileNames(text: string): string {
  return text.replace(PATH_TOKEN, (path) => path.split(/[\\/]/).pop()!)
}
const PATH_TOKEN =
  /(?<=^|[\s`'"()<>[\]{},;])(?![a-z][a-z0-9+.-]*:\/\/|www\.)[\w*.-]*(?:[\\/][\w*.-]+)+\.[A-Za-z0-9]{1,5}(?=[:.!?\s`'"()<>[\]{},;]|$)/gim

/** Write a follow-up's ticket file and place it alone (#build-followup-file). Returns its id,
 *  or undefined when it failed its own checks: then it stays off the board, and the reason goes
 *  to stderr. */
function fileAndPlace(
  g: Graph,
  cwd: string,
  o: {
    run: string
    text: string
    title: string
    blockedBy: string[]
    followUpOf: string
    boardPath: string
    extra?: { rework?: true; steps?: string[] }
  },
): string | undefined {
  const { id, file } = writeTicketFile(cwd, o.run, o.text, o.boardPath)
  const placed = placeFollowUp(g, { id, file, cwd, ...o })
  if (placed.planned) return id
  console.error(
    `werk: follow-up ${id} of ${o.followUpOf} stays off the board: ${placed.failed.map((c) => `${c.check}: ${c.detail}`).join('; ')}`,
  )
  return undefined
}

/** Write the ticket file of the run under the first free number from 01 up, counted over the
 *  folder and, when `boardPath` is given, the board (#st-grade-defer-follow-up-file). Returns its
 *  id and its path from `cwd`. */
export function writeTicketFile(cwd: string, run: string, text: string, boardPath?: string): { id: string; file: string } {
  const dir = join(cwd, '.werk', 'tickets', run)
  mkdirSync(dir, { recursive: true })
  const taken = new Set(
    readdirSync(dir)
      .map((f) => Number(f.match(/^\d+/)?.[0] ?? NaN))
      .filter(Number.isFinite),
  )
  if (boardPath) {
    for (const t of foldBoard(readBoard(boardPath)).tickets.values()) if (t.run === run) taken.add(Number(t.id.slice(run.length + 1)))
  }
  // No upper bound: a run that files many follow-ups must never stop for want of a number.
  let n = 1
  while (taken.has(n)) n++
  const num = String(n).padStart(2, '0')
  const file = join('.werk', 'tickets', run, `${num}.md`)
  writeFileSync(join(cwd, file), text)
  // A new ticket has no held-out steps. Steps under its number belong to a ticket of an
  // earlier board, and the final evidence run would count them as this ticket's.
  for (const f of [stepsFile(cwd, run, `${run}/${num}`), sourcesFile(cwd, run, `${run}/${num}`)]) rmSync(f, { force: true })
  return { id: `${run}/${num}`, file }
}

/** #st-grade-defer: file the small gaps a ticket merged with on its last pass, as a ticket that
 *  waits for it. It cites the cards of the gaps. Returns its id, or undefined when it failed its
 *  own checks and is not filed. */
export function fileGapFollowUp(
  cwd: string,
  o: { g: Graph; of: string; run: string; gaps: Array<{ card: string; gap: string }>; ticket: ParsedTicket; boardPath: string },
): string | undefined {
  const title = `Close the gaps the grader found in ${o.of}`
  const text = `title: ${title}
cites: ${[...new Set(o.gaps.map((g) => g.card))].join(', ')}
blocked_by:
stories:
touches: ${(o.ticket.touches ?? []).join(', ')}

## What to build

${o.of} merged with a small gap in each card below. The grader of its last pass found them. Close each gap, word for word as the grader wrote it.

${o.gaps.map((g) => `- #${g.card}: ${bareFileNames(g.gap)}`).join('\n')}

## Acceptance criteria

${o.gaps.map((g) => `- [ ] The gap in #${g.card} is closed`).join('\n')}

## Checks

${ticketChecks(o.ticket)
  .map((c) => `- \`${c}\``)
  .join('\n')}
`
  return fileAndPlace(o.g, cwd, { run: o.run, text, title, blockedBy: [o.of], followUpOf: o.of, boardPath: o.boardPath })
}

/** #build-merge-red: file the red checks a ticket merged with, as a ticket that waits for
 *  nothing, because the ticket is merged. It quotes the lines of each check's output that show its
 *  red tests, or the end of the output when none is marked, and has the checks as its own.
 *  Returns its id, or undefined when it failed its own checks and is not filed.
 *  The ticket checks hold for it as for any ticket (#build-grade-defer): each quote has file
 *  paths cut to the bare file name, and is cut to what keeps the ticket under the size limit. */
export function fileRedCheckFollowUp(
  cwd: string,
  o: {
    g: Graph
    of: string
    run: string
    failed: Array<{ cmd: string; tail: string; output?: string }>
    ticket: ParsedTicket
    boardPath: string
  },
): string | undefined {
  const title = `Fix the red checks of ${o.of}`
  const textOf = (tails: string[]) => `title: ${title}
cites: ${(o.ticket.cites ?? []).join(', ')}
blocked_by:
stories:
touches: ${(o.ticket.touches ?? []).join(', ')}

## What to build

${o.of} merged with a red check on the main line's tree. Find out whether the check or the code is wrong, and fix it, so that each check below is green and stays green. A check that is flaky gets steady, with no rerun.

${o.failed.map((c, i) => `- \`${c.cmd}\`:\n\n\`\`\`\n${tails[i]}\n\`\`\``).join('\n\n')}

## Acceptance criteria

${o.failed.map((c) => `- [ ] \`${c.cmd}\` is green on the main line's tree`).join('\n')}

## Checks

${o.failed.map((c) => `- \`${c.cmd}\``).join('\n')}
`
  // The room the outputs share, less the cut marker each one may get.
  const room = Math.max(1, Math.floor((MAX_TICKET_CHARS - textOf(o.failed.map(() => '')).length) / Math.max(1, o.failed.length)) - 64)
  // #build-merge-red-follow-ticket-colours: a quote keeps the words and drops the colour codes.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a colour code starts with the ESC character
  const clean = (text: string) => bareFileNames(text.replace(/\x1b\[[0-9;]*m/g, ''))
  const quote = (c: { tail: string; output?: string }) => {
    const lines = failureLines(c.output ?? c.tail)
    if (lines === undefined) return tail(clean(c.tail), room)
    // The first red tests come first, so a long quote keeps its start.
    const short = clean(lines)
    return short.length <= room ? short : `${short.slice(0, room)}\n[... ${short.length - room} characters cut ...]`
  }
  const text = textOf(o.failed.map(quote))
  return fileAndPlace(o.g, cwd, { run: o.run, text, title, blockedBy: [], followUpOf: o.of, boardPath: o.boardPath })
}

/** File the rework of a merged ticket whose proposals changed, in ready. Returns its id. It
 *  cites what the merged ticket cited, minus every card that is gone. `open` is the rework of
 *  the same ticket that has not started to build: it takes the changes in place, and no second
 *  ticket is filed (#st-followup-one-open), and it records the cited cards as they are now, as a
 *  placed follow-up does. Undefined when a new rework failed its own checks and is not filed. */
export function fileDecisionFollowUp(
  cwd: string,
  o: { g: Graph; of: Ticket; changes: string[]; live: (id: string) => boolean; boardPath: string; open?: Ticket },
): string | undefined {
  const path = join(cwd, o.of.file)
  const parsed = existsSync(path) ? parseTicket(o.of.file.split('/').pop()!, readFileSync(path, 'utf8')) : undefined
  const cites = [...(parsed?.cites ?? []), ...Object.keys(o.of.proposals ?? {})].filter(o.live)
  const text = decisionFollowUpText({
    of: o.of.id,
    changes: o.changes,
    cites: [...new Set(cites)],
    checks: parsed ? ticketChecks(parsed) : [],
    touches: parsed?.touches,
  })
  const title = `Rework ${o.of.id}: a decision it was built on changed`
  if (o.open) {
    writeFileSync(join(cwd, o.open.file), text)
    appendBoard('ticket.revised', { id: o.open.id, title, blockedBy: o.open.blockedBy }, { path: o.boardPath })
    appendBoard('ticket.cites', { id: o.open.id, cards: citePrints(o.g, [...new Set(cites)]) }, { path: o.boardPath })
    return o.open.id
  }
  return fileAndPlace(o.g, cwd, {
    run: o.of.run,
    text,
    title,
    blockedBy: [],
    followUpOf: o.of.id,
    boardPath: o.boardPath,
    extra: { rework: true },
  })
}

/** #st-heldout-step-contradiction: file the ticket that judges held-out steps against the decided
 *  cards they contradict, for the ticket whose steps they are. It carries no steps of its own, so
 *  the steps count as held back, not as covered. Returns its id, or undefined when it failed its
 *  own checks and is not filed. */
export function fileStepDecision(
  cwd: string,
  o: {
    g: Graph
    run: string
    of: Ticket
    found: Array<{ step: Step; card: string; why: string }>
    cites: string[]
    checks: string[]
    touches?: string[]
    boardPath: string
  },
): string | undefined {
  const text = decisionStepText({ of: o.of.id, steps: o.found, cites: o.cites, checks: o.checks, touches: o.touches })
  const title = `Judge held-out steps of ${o.of.id} against a card: ${o.found.map((f) => f.step.id).join(', ')}`
  return fileAndPlace(o.g, cwd, { run: o.run, text, title, blockedBy: [], followUpOf: o.of.id, boardPath: o.boardPath })
}

/** A follow-up for red held-out steps, in ready (#lp-heldout-feedback). Returns its id, or
 *  undefined when it failed its own checks and is not filed. */
export function fileStepFollowUp(
  g: Graph,
  cwd: string,
  o: { run: string; of: string; text: string; title: string; steps: string[]; boardPath: string },
): string | undefined {
  return fileAndPlace(g, cwd, {
    run: o.run,
    text: o.text,
    title: o.title,
    blockedBy: [],
    followUpOf: o.of,
    boardPath: o.boardPath,
    extra: { steps: o.steps },
  })
}
