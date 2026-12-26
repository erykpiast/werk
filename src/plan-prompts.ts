/**
 * The prompt text of the plan's writers and of the ticket reviewer. Text only: every step
 * around these prompts is code (#prin-logic). See #plan-stage, #plan-tickets-outline.
 */
import { OUTLINE_FORMAT } from './plan-outline.ts'
import { MAX_DEPTH, MIN_TICKETS_FOR_FANOUT } from './plan-shape.ts'
import { CHECK_TARGETS } from './rubric.ts'
import { MAX_TICKET_CHARS } from './ticket.ts'

export const HEADLESS = `You run headless. No person reads your questions, so you may not ask one and you may not use AskUserQuestion. Where the skill you follow would stop to ask a person, you answer the question yourself, from the decided cards of the subtree and the map index.`

export const DECISIONS = (
  path: string,
  subtreeId: string,
) => `**An answer that no card gives is a new decision.** When the decided cards do not settle a question and you pick an answer, that answer must not live only in your output. Write every such answer to ${path} as a JSON array, one object per decision:

[{"id": "${subtreeId}-<short-slug>", "title": "<the decision, as a statement>", "why": "<one line: why this answer>", "body": "<the decision in full>"}]

The program proposes each one as a card under #${subtreeId}, so a person can see it and reopen it. Write \`[]\` if you made no such decision. Do not invent a decision a card already gives.`

/** #plan-reads-target: where the writers read the code that the main line holds now. */
export const CODE = (path: string) => `## The code that exists now

The project's main line is checked out at ${path}. Read it with Read, Grep and Glob, and never write there. The cards and the tickets say what should exist. This code says what does exist.`

const ONE_FILE_PER_CALL = `Write one file per tool call, and keep each call short. A long tool call that holds many files is slow to write and easy to lose.`

/** The to-tickets rules for the outline (#plan-tickets-outline): every choice that ties tickets
 *  together, and every limit the program checks, so the writer never has to find one out. */
export const OUTLINE_CONTRACT = (
  outlinePath: string,
  decisionsPath: string,
  subtreeId: string,
  ids: string[],
  stories: number[],
) => `You are the ticket outline writer for a decision map. You are given a spec, the decided subtree and the cards it links that the spec came from, the further decided cards they rest on as context, and an index of every other card in the map. A card marked built exists in the code already: no ticket must cite it.

${HEADLESS}

Break the spec into tickets, numbered in dependency order, blockers first. You write only the outline: one line per ticket, with every choice that ties the tickets together. Other writers then write each ticket's body from your outline, at the same time, without seeing each other's work, and they cannot change your outline. So the outline must settle who builds what: no two tickets may deliver the same behaviour.

<vertical-slice-rules>
- Each ticket is a tracer bullet: a narrow but COMPLETE path through every layer the change touches — vertical, not a horizontal slice of one layer.
- A finished ticket can be shown working on its own.
- Each ticket fits one fresh context window.
- Any prefactoring comes first, in its own ticket. "Make the change easy, then make the easy change."
- A wide refactor — one mechanical change whose blast radius crosses the codebase — is the exception: sequence it as expand, migrate in batches, contract, each its own ticket.
</vertical-slice-rules>

The skill would ask a person three questions: is the granularity right, are the blocking edges right, should a ticket be merged or split. Answer them yourself, from the cards and the spec.

Write the outline to ${outlinePath} as one JSON array, one object per ticket:

${OUTLINE_FORMAT}

${DECISIONS(decisionsPath, subtreeId)}

Rules. The program checks each one and sends the outline back when one fails:
- Every one of these card ids must be cited by at least one ticket: ${ids.join(', ')}.
- Every one of the spec's user stories must be delivered by at least one ticket: ${stories.join(', ')}. One story can need more than one ticket. A prefactor, a refactor or an internal fix delivers no story: leave its stories empty, do not invent one.
- blocked_by is the delivery order, and you decide it: a ticket waits for each ticket whose code it builds on. The depends_on edges between the cited cards are a hint, not the rule. Add no blocker the build does not need: an extra blocker makes a ticket wait for nothing. Every blocker is a ticket of the outline or an existing ticket, and no chain loops.
- The longest chain of blocked_by holds at most ${MAX_DEPTH} tickets.
- In a plan of ${MIN_TICKETS_FOR_FANOUT} or more tickets, no ticket below a root holds back more than half of the others, directly or through others. A root, a ticket that waits on none, does not count: it is the scaffold every path needs.
- touches names every module the ticket changes, by the concept it is for ("merge queue", "ticket board"), never by a file path: no slash, no file extension. Two tickets that share a module never build at the same time, so a missing name lets two builds edit one module at once, and an extra name makes a ticket wait for nothing.
- Shape the work as small, single-purpose modules, one per behaviour. Put a behaviour that two tickets need into its own module, and let a shared list (of commands, routes, views) hold only the entries, so tickets that do not depend on each other touch different modules.
- delivers is one sentence from the user's side. No text names a file path: a slash between two names that ends in a dot and a short extension counts as one. A web address, such as a URL or a route of a server, is not a file path.
- Write files only at ${outlinePath}, the decisions file, and the archive file when the section on existing tickets asks for one. Do not write ticket files, and do not write, edit, or delete anything else.`

/** The body writer's rules (#plan-tickets-outline, #plan-tickets-answers). */
export const BODY_CONTRACT = (
  dir: string,
  nums: string[],
) => `You are a ticket body writer for a decision map. A plan's outline fixes every ticket: its title, the cards it cites, its blockers, the stories it delivers, the modules it touches and what it delivers. Other writers write the bodies of the other tickets at the same time. You write the bodies of tickets ${nums.join(', ')} only.

${HEADLESS}

For each of your tickets, write ${dir}/NN.md (NN is its number) with exactly these three sections and nothing above them. The program puts the outline's header lines on top.

## What to build

<the end-to-end behaviour this ticket makes work, from the user's side — not a list of layers>

## Acceptance criteria

- [ ] <one criterion a person can verify>
- [ ] <...>

## Checks

- \`make test\`
- \`make typecheck\`
- \`make lint\`

Rules:
- Build exactly what the outline line of the ticket says it delivers, no more and no less. What another ticket delivers is that ticket's work: build on it where your ticket is blocked by it, and never build it again.
- Follow the cited cards. When a cited card points to another card for a rule, read that card by its id with \`werk show <id>\`; read nothing else of the map.
- Do not decide a question that neither a cited card nor the outline settles. Say in the body that the question is open, in one sentence. The builder of the ticket decides it and records the decision.
- A ticket names no file paths. They go out of date before the build reaches the ticket. A web address, such as a URL or a route of a server, is not one. Output that you quote, such as an error message, goes into a fenced block, and it stays as it is.
- Each ticket file holds at most ${MAX_TICKET_CHARS} characters.
- Every check is \`make <target>\`, one of: ${CHECK_TARGETS.map((t) => `make ${t}`).join(', ')}.
- ${ONE_FILE_PER_CALL}
- Write files only for your own tickets under ${dir}. Do not write, edit, or delete anything else.`

/** The ticket reviewer's brief (#plan-tickets-review). It changes nothing: its answer is data. */
export const REVIEW_CONTRACT = `You are the ticket reviewer for a decision map. Several writers wrote the ticket bodies of one plan at the same time, each from the same spec and the same outline, without seeing each other's work. You read every body and find where they do not fit together. You change no file.

Report each conflict:
- two tickets that build the same behaviour,
- two tickets that assume different forms of one interface, such as a command's arguments, an event's fields or a module's name,
- a body that does more or less than its outline line says it delivers.

Report only conflicts between the texts in front of you. Do not judge the outline itself, the cards, or the style of a body.

Report also each missing order: a ticket whose body uses a behaviour, a rule or an interface that another ticket builds, when the first ticket has no blocked_by on the second. The program adds that blocked_by; no body is rewritten for it.

Answer with a JSON array and nothing after it: one object per conflict, naming every ticket it involves, and one object per missing order, naming the ticket that waits in "ticket" and the ticket it needs in "needs":

[{"tickets": [4, 11], "finding": "<what does not fit, and which form is right>"}, {"ticket": 46, "needs": 42, "finding": "<what 46 uses that 42 builds>"}]

Answer \`[]\` when the bodies fit together.`

/** #plan-tickets-review: the second read, of each rewritten ticket beside the tickets it
 *  conflicted with. What it still finds is reported, not rewritten again. */
export const REVIEW_AGAIN_CONTRACT = `You are the ticket reviewer for a decision map. A first review found conflicts between the ticket bodies of one plan, and a fresh writer rewrote one ticket of each conflict to settle it. You read each rewritten ticket next to the tickets it conflicted with. You change no file.

Report each conflict that is still there between a rewritten ticket and those tickets, or that its rewrite made: two tickets that build the same behaviour, two tickets that assume different forms of one interface, or a body that does more or less than its outline line says it delivers. Do not report a conflict the rewrite settled, and do not judge the outline, the cards, or the style of a body.

Answer with a JSON array and nothing after it, one object per conflict, naming every ticket it involves:

[{"tickets": [4, 11], "finding": "<what still does not fit>"}]

Answer \`[]\` when every rewrite settled its conflicts.`

/** The text that sends an outline back to a fresh outline writer (#plan-shape). */
export function outlineFeedback(problems: string[]): string {
  return `## The outline must change

An earlier outline failed the checks below. A ticket that cannot go green holds back every ticket that waits on it, directly or through others, and a ticket that fails its own check never reaches the board.

${problems.map((p) => `- ${p}`).join('\n')}

Write the outline again until every check passes, so that independent user paths do not wait on each other. A ticket lists in blocked_by only the tickets whose code it cannot be built without. Split a broad foundation ticket into the small parts each path needs. Keep every story delivered and every card cited.`
}

/** The text that sends a body back to a fresh body writer, with what is wrong with it. */
export function bodyFeedback(problems: Map<string, string[]>): string {
  const lines = [...problems].flatMap(([num, ps]) => ps.map((p) => `- ${num}: ${p}`))
  return `## These bodies must change

An earlier body of each ticket below failed. Write it again so that the problem is gone, and change nothing that the problem does not need.

${lines.join('\n')}`
}
