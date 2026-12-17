/**
 * The pure half of the builder loop: what a builder pass is told. Split from build.ts so the
 * 90% line gate can hold it without holding git and the agents — see
 * #werk-test-scope-src0-pure-scope.
 */
import { commitsSection } from './commit-message.ts'
import { isCriterion, SCOPE_LINE, UNRECORDED_LINE } from './grade-parse.ts'
import { NO_QUESTIONS, renderCards } from './loop-prompt.ts'
import { section } from './ticket.ts'
import { PORT_FIRST_ENV, PORT_LAST_ENV } from './ports.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Graph, GraphNode } from './types.ts'
import type { BoardEvent, BoardEventMap } from './board.ts'

/** Why a pass did not go green. The next pass gets it in its brief. */
type FailureKind =
  | { kind: 'silence'; detail: string }
  /** A model session that the connection to the provider cut off (#build-offline). */
  | { kind: 'offline'; detail: string }
  | { kind: 'check'; cmd: string; code: number; tail: string }
  | { kind: 'grade'; lines: Array<{ card: string; score: number; gap: string; person?: true }> }
  | { kind: 'review'; findings: Array<{ area: string; severity: string; file?: string; line?: number; impact: string; fix?: string }> }
  /** A grader or reviewer that went silent, failed, or answered in no readable form. */
  | { kind: 'step'; step: string; detail: string }
  /** The progress classifier said the pass was looping (#lp-overseer-progress). */
  | { kind: 'looping'; reason: string }
  /** The builder session reached its wall-clock cap after its last stretch. Its work is
   *  committed and the checks do not run (#build-overseer-loop). */
  | { kind: 'timeout'; detail: string }
  /** The build process died mid-pass, and the server started the build again (#st-build-died). */
  | { kind: 'died'; detail: string }
  /** Green alone, red on the main line plus the ticket (#st-build-run). `conflict`: git could
   *  not merge it at all. `resolving`: the pass starts on the ticket's own branch with the tip
   *  merged in, and these are the files git left conflicted, maybe none
   *  (#st-build-conflict-resolve). Without it, the pass starts fresh from the tip. */
  | { kind: 'merge'; cmd: string; code: number; tail: string; conflict?: boolean; resolving?: string[] }

/** Why a pass did not go green. When the checks and the grader ran at the same time and more
 *  than one went red, `also` holds the rest, so the next pass reads every failure (#build-stages). */
export type Failure = FailureKind & { also?: FailureKind[] }

/** Which gate failed a pass, with what the report groups it by — #ms-fail. */
export type GateDetail =
  | { gate: 'check' | 'merge'; name: string }
  | { gate: 'grader'; cards: string[] }
  | { gate: 'review'; findings: Array<{ area: string; severity: string }> }
  | { gate: 'step'; name: string }
  | { gate: 'looping' | 'timeout' | 'silence' | 'died' | 'offline' }

export function gateOf(f: Failure): GateDetail {
  switch (f.kind) {
    case 'check':
    case 'merge':
      return { gate: f.kind, name: f.cmd }
    case 'grade':
      return { gate: 'grader', cards: f.lines.map((l) => l.card) }
    case 'review':
      return { gate: 'review', findings: f.findings.map((x) => ({ area: x.area, severity: x.severity })) }
    case 'step':
      return { gate: 'step', name: f.step }
    case 'looping':
    case 'timeout':
    case 'silence':
    case 'offline':
    case 'died':
      return { gate: f.kind }
  }
}

/** The causes the next pass may name (#ms-fail-cause). Flaky check comes from a rerun, check
 *  infra from the check run itself, and unknown from a fail with no next pass, so none of
 *  them is the builder's to name. */
export const NAMED_CAUSES = ['builder-error', 'spec-gap', 'false-finding', 'test-wrong', 'conflict'] as const
export type NamedCause = (typeof NAMED_CAUSES)[number]
export type Cause = NamedCause | 'flaky-check' | 'check-infra' | 'unknown'

/**
 * The cause the builder recorded on the board during its pass: the last cause event for the
 * ticket after board line `since` (#build-dispute-builder-names-cause-last). A spec gap's `why`
 * leads with its open question; a false finding carries the grader lines it disputes.
 */
export function causeNamed(
  events: BoardEvent[],
  ticket: string,
  since: number,
): { cause: NamedCause; why: string; lines?: string[] } | undefined {
  const e = events.findLast((x) => x.type === 'ticket.cause' && x.seq > since && (x.payload as { id: string }).id === ticket)
  if (!e) return undefined
  const p = e.payload as BoardEventMap['ticket.cause']
  return { cause: p.cause, why: p.question ? `${p.question} — ${p.reason}` : p.reason, ...(p.lines?.length ? { lines: p.lines } : {}) }
}

/** Only a gate that judged the code has a cause to name. A stall, a loop, or a broken grader
 *  says nothing about the code. */
export const asksCause = (f: Failure): boolean => f.kind === 'check' || f.kind === 'grade' || f.kind === 'review' || f.kind === 'merge'

// #build-dispute-builder-names-cause-last: the builder records the cause with a board
// operation, not a line of its answer, so the loop parses no text.
function causeAsk(f: Failure, cli: string, ticketId: string): string {
  return `## Cause of the last failure

When your work is done, record the cause of the last failure on the board, with one command:

    ${cli} ticket cause ${ticketId} <cause> --reason "<one sentence why>"

<cause> is one of:
- builder-error: an earlier pass got the code wrong, and the ticket and cards were clear enough to get it right
- spec-gap: the ticket or the cards were wrong, silent, or ambiguous on the point that failed. Add --question "<the question no card answers>"
- false-finding: the failure named something that is not wrong; you changed nothing for it. Add --lines <id>,<id>: the findings you dispute, each grader line by its card id
${f.kind === 'check' || f.kind === 'merge' ? '- test-wrong: the test asserts old or wrong behaviour, the code was right, and you fixed the test\n' : ''}${f.kind === 'merge' ? '- conflict: the ticket clashes with work that merged after it was built\n' : ''}
The record never makes a pass free. When no cause fits, record nothing.`
}

/** The spec lines of the stories a ticket delivers (#st-ticket-stories). */
export function storyLines(spec: string, numbers: number[]): string[] {
  return section(spec, 'User Stories')
    .split('\n')
    .filter((l) => {
      const n = l.match(/^\s*(\d+)\.\s/)?.[1]
      return n !== undefined && numbers.includes(Number(n))
    })
    .map((l) => l.trim())
}

/** The rejected options of the cited cards: what was weighed and why it lost. */
export function rejectedOf(g: Graph, ids: string[]): Array<{ card: string; title: string; whyNot?: string }> {
  return g.edges
    .filter((e) => e.type === 'alternative_to' && ids.includes(e.to))
    .map((e) => ({ card: e.to, node: g.nodes.get(e.from) }))
    .filter((x) => x.node?.kind === 'option')
    .map((x) => ({ card: x.card, title: x.node!.title, whyNot: x.node!.why_not }))
}

export function renderFailure(f: Failure | undefined): string {
  if (!f) return 'Nothing has failed yet.'
  if (!f.also?.length) return renderOne(f)
  const list = [f, ...f.also].map((x, i) => `### Failure ${i + 1} of ${f.also!.length + 1}\n\n${renderOne(x)}`).join('\n\n')
  return `These failures were found at the same time, on the same code. A fix for one can make another out of date, so read the code again before you act on each.\n\n${list}`
}

function renderOne(f: FailureKind): string {
  switch (f.kind) {
    case 'offline':
      return `The last pass was cut off by a lost connection to the model provider: ${f.detail}. That is not evidence that the ticket cannot be built. Its file changes were committed as they stood. Read the repository and carry on.`
    case 'silence':
      return `The last pass was cancelled by the overseer: ${f.detail}. A stall like that is not evidence that the ticket cannot be built. Its file changes were committed as they stood. Read the repository and carry on.`
    case 'check':
      return `The last check run failed. Command: \`${f.cmd}\` (exit ${f.code}). End of its output:\n\n\`\`\`\n${f.tail}\n\`\`\``
    case 'grade':
      return `The grader found an unmet acceptance criterion, a contradiction with a decided card, or work the ticket does not ask for:\n\n${f.lines
        .map(
          (l) =>
            `- ${isCriterion(l.card) ? `acceptance ${l.card}` : l.card === SCOPE_LINE ? 'out of scope (remove it)' : l.card === UNRECORDED_LINE ? 'an unrecorded decision (record it as a decision)' : `#${l.card}`}, score ${l.score}/5: ${l.gap}`,
        )
        .join('\n')}`
    case 'review':
      return `The quality review found blocking issues:\n\n${f.findings
        .map(
          (x) => `- ${x.severity} (${x.area}) ${x.file ?? ''}${x.line ? `:${x.line}` : ''} — ${x.impact}${x.fix ? ` Fix: ${x.fix}` : ''}`,
        )
        .join(
          '\n',
        )}${f.findings.some((x) => x.area === 'visual') ? '\n\nA visual finding names the screenshot the visual judge looked at. Open it with the Read tool to see what it saw. Your checks take new screenshots, and the judge looks again.' : ''}`
    case 'looping':
      return `The overseer stopped the last pass because it was looping: ${f.reason} Its file changes were committed as they stood. Do not repeat what it did; try a different approach.`
    case 'timeout':
      return `The last pass ran out of time: ${f.detail}. Its file changes were committed as they stood, and the checks did not run. Read what it left, then finish the work in smaller steps.`
    case 'died':
      return `The last pass did not finish: ${f.detail}. Nothing is known to be wrong with its work, but the file changes it did not commit are gone. Read the repository and carry on.`
    case 'merge':
      if (f.conflict && f.resolving) {
        const files = f.resolving.length
          ? `Git left conflict markers in these files, and the merge is not committed yet:\n\n${f.resolving.map((p) => `- ${p}`).join('\n')}\n\nResolve every conflict so both sides keep working: the other ticket's change and this ticket's. Do not run \`git merge --abort\` or \`git reset\`.`
          : 'Git merged the tip in without a conflict this time, so only the checks are left to pass.'
        return `The ticket went green on its own branch, but git could not merge it onto the main line's current tip: another ticket changed the same code first. This pass starts on the ticket's own branch, with the main line's current tip merged into it, so the earlier work is still here. ${files} Command that failed in the merge queue: \`${f.cmd}\` (exit ${f.code}). End of its output:\n\n\`\`\`\n${f.tail}\n\`\`\``
      }
      if (f.conflict) {
        return `The ticket went green on its own branch, but git could not merge it onto the main line's current tip: another ticket changed the same code first. This pass starts fresh from that tip, so the earlier work is not in the repository. Build the ticket on top of what is there now. Command: \`${f.cmd}\` (exit ${f.code}). End of its output:\n\n\`\`\`\n${f.tail}\n\`\`\``
      }
      return `The ticket went green on its own branch, but the merge queue put it on top of the main line's current tip and a check failed there. Command: \`${f.cmd}\` (exit ${f.code}). End of its output:\n\n\`\`\`\n${f.tail}\n\`\`\``
    case 'step':
      return `The checks passed, but the ${f.step} step could not judge the change: ${f.detail}. Nothing in the code was found wrong. Make sure the change is complete and the checks still pass.`
  }
}

/** #build-decision-scope: what a builder records as a decision, and what it picks and leaves to
 *  the code. */
export const DECISION_SCOPE = `Record a decision only for a choice a person can judge from its words: a behaviour that a person or another agent sees, a limit on what the product may do, or a structure that later tickets must follow. A name, a path, an address, a port, a message format, a tool setting, or the inside of one module is not a decision: pick it, and let the code hold it. When unsure, ask: could a person who reads only the rule prefer another answer for a reason of their own? If not, it is not a decision — pick it and let the code hold it.`

/** How a decision names the cards it rests on (#build-decision-card), and the statement a
 *  one-option decision needs (#build-decision-card-builder-decision-only-one). */
const BASIS_HINT = `Give --card first the cited card the rule refines, then each other card the choice rests on. For each of those other cards, add one --basis line that says what the choice takes from it. If you weighed no other answer, give only the chosen --option and add --unchallenged "<why no other option was weighed>"; a call with one option and no --unchallenged is refused.`

/** The command that records one decision (#build-decision-card). */
const decideCommand = (cli: string, ticketId: string, question: string, other: string) =>
  `    ${cli} decide ${ticketId} --question "${question}" --option "<an answer> — <what it gives>" --option "${other}" --chosen "<the label of the chosen option, the words before its dash>" --rule "<the chosen answer, as a rule in one sentence>" --why "<why it wins>" --review "<the condition under which the choice should be reviewed>" --card <the cited card it refines> [--card <another card it rests on> --basis "<that card's id> — <what the choice takes from it>" ...] [--unchallenged "<why no other option was weighed>"]`

/** #st-build-missing-decision: the guideline and the commands of a decision pass. */
export function decisionSection(cli: string, ticketId: string, why: string): string {
  return `## This is a decision pass

The loop made this pass a decision pass because ${why}. A failure that keeps coming back in a new form is usually a decision that no card above makes, not a bug. Fixing one more symptom will not end it.

1. Name the question no card answers, in one sentence. Read the failures above and the cited cards again before you write it. Then search the map for its terms (\`${cli} search "<term>"\`), at least twice with different words. If a decided card or a recorded decision answers it, build to that and record nothing.
2. List the answers you can see: two to four.
3. Pick one by this guideline, in order: the answer a careful engineer would recommend; the answer that is safest when it turns out wrong; deny by default; the least privilege that makes the ticket work; the smallest interface; no data deleted; the answer easiest to undo. When two answers are equal, pick the one that changes the fewest decided cards. Never stop to ask: no person is here.
4. Record it, if it is a decision. ${DECISION_SCOPE} The person reviews a recorded decision after the run; you never write a card for it.

${decideCommand(cli, ticketId, '<the question>', '<a rejected answer> — <why the guideline rejected it>')}

   --review is the condition under which a person should review the choice: what they would see, try or learn that shows it was wrong. ${BASIS_HINT}

5. Then build the ticket to that rule, all of it, not only the last finding. The grader judges the ticket against the decision you recorded.`
}

/** #build-report-local: the setting that names a pass's report folder, for a project task that
 *  takes screenshots or recordings. */
export const REPORT_ENV = 'WERK_REPORT'

/** #build-report: the report file in a pass's report folder. */
export const REPORT_FILE = 'report.md'

/** #build-report, #build-report-local: the section that asks for the pass's proof-of-work report. */
export function reportSection(dir: string, previous?: string): string {
  const from = previous
    ? ` Start from the report of the pass before you, \`${previous}/${REPORT_FILE}\`: keep what still holds, and correct the rest. Take new screenshots of the code as it is now.`
    : ''
  return `## Report

As your last step, write the proof-of-work report of this pass to \`${dir}/${REPORT_FILE}\`.${from} A person reads it before the ticket merges, in place of running the product. Write it in Markdown, as the description of a pull request:

- What changed, and why, in a few sentences.
- How you verified it: the commands you ran and what they showed.
- Screenshots or screen recordings of the running product that show the change, saved in the same folder and linked by file name, for example \`![The search list with 3 matches](search-count.png)\`.
- What is still open, if anything.

The folder is also in \`$${REPORT_ENV}\`, so a task of the project that takes screenshots or recordings can write there. Do not commit the report: it lives outside the repository.`
}

/** #build-tree-ports: other trees run their checks at the same time, each in its own range. */
export const PORTS_LINE = `Other builds and merges run their checks on this machine at the same time. Every server you or a test start takes its port from the range \`$${PORT_FIRST_ENV}\` to \`$${PORT_LAST_ENV}\` in your environment, and the checks get the same range. Never fix one port in code or in a test.`

export function buildPrompt(p: {
  ticket: ParsedTicket
  stories: string[]
  cards: GraphNode[]
  rejected: Array<{ card: string; title: string; whyNot?: string }>
  /** Every decided card of the map, by id and title (#st-build-implement-search). */
  index?: Array<{ id: string; title: string }>
  checks: string[]
  pass: number
  cap: number
  base: string
  obligation: string
  lastFailure?: Failure
  /** The branch starts from an earlier build's work, not from the base. */
  resumed?: boolean
  /** Cards earlier builds of this ticket proposed: the ticket holds to them as if decided
   *  (#st-build-missing-decision). */
  proposed?: GraphNode[]
  /** Why this pass is a decision pass, when it is one (#st-build-missing-decision). */
  decision?: string
  /** The last pass repeated an earlier one: same tree, same failure (#build-router). */
  repeat?: string
  /** The decisions agents made earlier in this run, as a section (#build-agent-decisions). */
  decisions?: string
  /** The board id of the ticket, for the command that records a decision. */
  ticketId?: string
  /** This pass's report folder, and the folder of the last report written (#build-report-local). */
  report?: { dir: string; previous?: string }
  /** The history of the ticket's earlier passes, as a section (#build-stateless). */
  earlier?: string
}): string {
  const t = p.ticket
  const history =
    p.pass === 1 && !p.resumed
      ? 'You are the first pass. Nothing has been done yet.'
      : `Earlier passes worked on this ticket. You do not have their conversation. The repository holds their work: run \`git log --oneline ${p.base}..HEAD\` and \`git diff ${p.base} HEAD\` to see what they did.${p.earlier ? ' What each pass ended with, and where its logs are, is in the section "Earlier passes of this ticket" below.' : ''}`
  // #werk-cli-name: the plain name, on the PATH of every agent werk starts.
  const cli = 'werk'
  // The pass runs the /implement skill — #st-build-implement. The skill's own tests and
  // review help the agent; the loop's checks, grader and review after the pass decide it.
  return `/implement the ticket below.

${NO_QUESTIONS}

You are pass ${p.pass} of at most ${p.cap} in a build loop. Each pass is a fresh agent. You commit your own work (see Commits below); the loop commits only what a pass leaves behind when it is cut off. Then it runs the checks itself, and that run is the verdict. Beside the checks, a grader reads the diff against each cited card. When both pass, one reviewer reads it for quality.

${history}

Do not weaken, skip, or delete a test to make a check pass.

${PORTS_LINE}

${commitsSection(p.ticketId ?? '<ticket-id>')}
${p.report ? `\n${reportSection(p.report.dir, p.report.previous)}\n` : ''}
## Ticket: ${t.title}

### What to build

${t.whatToBuild}

### Acceptance criteria

${t.acceptance.map((a) => `- ${a}`).join('\n')}

### User stories it delivers

${p.stories.length ? p.stories.join('\n') : t.stories.length ? t.stories.map((n) => `Story ${n}`).join('\n') : 'None: this ticket delivers no user story (a prefactor, a refactor, or an internal fix).'}

## Decided cards this ticket depends on

${renderCards(p.cards)}
${p.proposed?.length ? `\n## Decisions earlier passes of this ticket proposed\n\nNo cited card made these, so an earlier pass decided them and proposed each as a card. The person rules on them later. Until then, hold to each as if it were decided, and so do the grader and the reviewers.\n\n${renderCards(p.proposed)}\n` : ''}
## Options that were weighed and rejected

${p.rejected.length ? p.rejected.map((r) => `- for #${r.card}: ${r.title}${r.whyNot ? ` — rejected because ${r.whyNot}` : ''}`).join('\n') : '(none)'}

## Checks

${p.checks.map((c) => `- \`${c}\``).join('\n')}

## The map

The cards above are the ones this ticket cites. The rest of the map holds other decided cards, and one of them may already answer a question this ticket raises. Here is every decided card, by id and title:

${p.index?.length ? p.index.map((n) => `- #${n.id} — ${n.title}`).join('\n') : '(none)'}

Before you decide anything that no card above gives — a name, a boundary, a data shape, an address, a trade-off — search the map for the terms of the question, and read every card that matches:

    ${cli} search "<term>" ["<term>" ...]
    ${cli} show <card-id>

A decided card that answers the question binds you the same as a cited card. Only when the search finds no answer, decide it yourself.

This build has a card obligation, \`${p.obligation}\`. Close it before you finish, in one of two ways.

A. Each time you make a decision that no card gives — not a cited card, not a card your search found, and not a decision listed above — record it at the moment you make it, and build on it. Never stop to ask: no person is here, and the person reviews every recorded decision after the run. Do not add, link or change cards yourself.

${DECISION_SCOPE}

Pick the answer by this guideline, in order: the answer a careful engineer would recommend; the one that is safest when it turns out wrong; the easiest to undo; the smallest change; the closest to what the code already does.

${decideCommand(cli, p.ticketId ?? '<ticket-id>', '<the question no card answers>', '<another answer> — <why it loses>')}

Write --chosen exactly as the label of its option, the words before the dash. Give --review the condition under which a person should review the choice: what they would see, try or learn that shows it was wrong. ${BASIS_HINT}

B. When every choice in your diff came from a cited card, a card your search found, or a recorded decision, or is not a decision by the rule above, record that, and name those cards.

    ${cli} followed ${p.obligation} --cards <card-id>,<card-id>

WERK_LOG and WERK_BOARD are already set, so the decision or the record lands in the project's board and map, not in this worktree.
${p.decision ? `\n${decisionSection(cli, p.ticketId ?? '<ticket-id>', p.decision)}\n` : ''}${p.decisions ? `\n${p.decisions}` : ''}${p.earlier ? `\n${p.earlier}\n` : ''}
## Last failure

${p.repeat ? `${p.repeat}\n\n` : ''}${renderFailure(p.lastFailure)}${p.lastFailure && asksCause(p.lastFailure) ? `\n\n${causeAsk(p.lastFailure, cli, p.ticketId ?? '<ticket-id>')}` : ''}`
}
