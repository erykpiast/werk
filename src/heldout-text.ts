/**
 * The pure half of the held-out set: where the steps live, what the step author and the binder
 * are told, how their answers are read, and the follow-up ticket's text. Split from heldout.ts
 * so the 90% line gate can hold it without holding git and the agents — see
 * #how-test-coverage.
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { PORTS_LINE } from './build-prompt.ts'
import { DECISION_MARK } from './decision-pass.ts'
import { extractJson } from './grade-parse.ts'
import { NO_QUESTIONS, renderCards } from './loop-prompt.ts'
import { fenced } from './quoted.ts'
import type { ParsedTicket } from './ticket.ts'
import type { GraphNode } from './types.ts'

/** One held-out step: a Given/When/Then scenario. `id` is "<ticket number>.<k>". */
export type Step = { id: string; ticket: string; text: string }

/** `unbuilt`: the step needs a capability that the ticket named in `owner` builds, and that ticket
 *  is not merged yet (#val-heldout-unbuilt). `flaky`: the step's test was red, then
 *  green when it ran once more on the same candidate (#val-heldout-own-rerun). */
export type StepVerdict = {
  id: string
  result: 'pass' | 'fail' | 'binder-error' | 'unbuilt'
  detail: string
  owner?: string
  flaky?: boolean
}

/** A ticket of the run that is not merged yet: what the binder may name as the owner of a
 *  capability the main line lacks. */
export type Unmerged = { id: string; title: string }

/** The directory the binder writes its tests into, inside its throwaway worktree. */
export const BOUND_DIR = '.werk-heldout'

export const heldoutDir = (cwd: string, run: string) => join(cwd, '.werk', 'heldout', run)

/** #val-heldout-bind-new: a step is bound once. Its bound test stays in this directory under
 *  the run, with the command that runs it, so a later merge runs it without the binder. */
export const keptDir = (cwd: string, run: string) => join(heldoutDir(cwd, run), 'bound-kept')

/** The file in `keptDir` that records, per step id, the text the step had when it was bound and
 *  the command that runs its bound test. */
export const KEPT_FILE = 'kept.json'

/** The file the binder writes in `BOUND_DIR`: per step id, the shell command that runs the
 *  step's test and exits 0 when the step passes. */
export const COMMANDS_FILE = 'commands.json'

/** The file the binder writes in `BOUND_DIR`: its report, one verdict per step. The run reads
 *  it instead of the last reply, which a later turn replaces (#val-heldout-binder-report-file). */
export const VERDICTS_FILE = 'verdicts.json'

/** #val-heldout-binder-base: the setup script the binder keeps beside the bound tests. After a
 *  merge the run executes it once, from the checkout root, with `BASE_VAR` set to an empty
 *  folder; it builds the base project there. Each bound test copies the base and works in its
 *  copy. */
export const SETUP_FILE = 'setup.sh'
export const BASE_VAR = 'WERK_BASE'

export type Kept = Record<string, { print: string; run: string }>

/** A step's text as one value: a bound test is good for the text it was written for. */
export const stepPrint = (s: Step) => createHash('sha1').update(s.text).digest('hex')

export function parseKept(text: string | undefined): Kept {
  try {
    const raw = JSON.parse(text ?? '{}')
    const kept: Kept = {}
    for (const [id, v] of Object.entries(raw ?? {})) {
      const e = v as { print?: unknown; run?: unknown }
      if (typeof e?.print === 'string' && typeof e?.run === 'string' && e.run.trim()) kept[id] = { print: e.print, run: e.run }
    }
    return kept
  } catch {
    return {}
  }
}

/** The commands a binder recorded, by step id. A missing or unreadable file records none. */
export function parseCommands(text: string | undefined): Record<string, string> {
  try {
    const raw = JSON.parse(text ?? '{}')
    return Object.fromEntries(
      Object.entries(raw ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''),
    )
  } catch {
    return {}
  }
}

/** The steps that already have a bound test for their current text, and the steps that have
 *  none. A step whose text changed has none: its old bound test is dropped (#val-heldout-fresh). */
export function splitBound(steps: Step[], kept: Kept): { bound: Step[]; fresh: Step[] } {
  const bound = steps.filter((s) => kept[s.id]?.print === stepPrint(s))
  return { bound, fresh: steps.filter((s) => !bound.includes(s)) }
}

/** The record after a binder run: a step that passed or failed and has a command is bound for
 *  its current text. Any other binder step loses its old entry, so the next merge binds it. */
export function keptAfter(kept: Kept, fresh: Step[], verdicts: StepVerdict[], commands: Record<string, string>): Kept {
  const next = { ...kept }
  for (const s of fresh) {
    const v = verdicts.find((x) => x.id === s.id)
    const run = commands[s.id]
    if ((v?.result === 'pass' || v?.result === 'fail') && run) next[s.id] = { print: stepPrint(s), run }
    else delete next[s.id]
  }
  return next
}

/** #val-heldout-final-writers: how many tickets' steps one test writer session of the final run
 *  writes tests for. */
export const TICKETS_PER_WRITER = 5
/** #val-heldout-final-writers: the most test writer sessions the final run runs at once. */
export const WRITERS_AT_ONCE = 3

/** The steps that need a test, split into groups of `perGroup` tickets, in ticket order. A
 *  ticket's steps stay in one group. */
export function writerGroups(steps: Step[], perGroup = TICKETS_PER_WRITER): Step[][] {
  const tickets = [...new Set(steps.map((s) => s.ticket))]
  const out: Step[][] = []
  for (let i = 0; i < tickets.length; i += Math.max(1, perGroup)) {
    const these = new Set(tickets.slice(i, i + Math.max(1, perGroup)))
    out.push(steps.filter((s) => these.has(s.ticket)))
  }
  return out
}

/** The files a group's test writer wrote that an earlier group of the same run wrote with other
 *  content. Both maps go from a path under the test folder to a print of the file's content. */
export function writerClashes(earlier: ReadonlyMap<string, string>, wrote: ReadonlyMap<string, string>): string[] {
  return [...wrote].filter(([path, print]) => earlier.has(path) && earlier.get(path) !== print).map(([path]) => path)
}

/** #val-heldout-rebind-red: the file in the run's held-out folder that lists the steps already
 *  bound a second time in this run. */
export const REBOUND_FILE = 'rebound.json'

/** #val-heldout-rebind-per-final: each final held-out run has its own list, so a plan's second
 *  final run binds its red steps again. Every other run shares the plan's list. */
export const reboundFile = (label: string) => (label.startsWith('final-') ? `rebound-${label}.json` : REBOUND_FILE)

export function parseRebound(text: string | undefined): string[] {
  try {
    const raw = JSON.parse(text ?? '[]')
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** The files under the binder's folder that a kept test's command names. */
export function testFiles(command: string): string[] {
  return [...new Set(command.match(new RegExp(`${BOUND_DIR.replace(/[.]/g, '\\.')}/[^\\s'"]+`, 'g')) ?? [])]
}

/** The record after a second binding (#val-heldout-rebind-red): only a step whose new test
 *  passed, with a command, takes the new test. Any other step keeps its old test: a new test
 *  that failed proves nothing about the step, and the one rebind of the step is used up, so a
 *  second binding that failed or could not run never leaves the step for a third. */
export function keptAfterRebind(kept: Kept, steps: Step[], verdicts: StepVerdict[], commands: Record<string, string>): Kept {
  const next = { ...kept }
  for (const s of steps) {
    const v = verdicts.find((x) => x.id === s.id)
    const run = commands[s.id]
    if (v?.result === 'pass' && run) next[s.id] = { print: stepPrint(s), run }
  }
  return next
}

const KEYWORD = /^(Scenario|Given|When|Then|And|But)\b/

/** The scenarios in an author's answer. A block with no Then is not a step. */
export function parseSteps(text: string): string[] {
  const lines = text
    .replace(/```[a-z]*\n?/g, '')
    .split('\n')
    .map((l) => l.trim())
  const blocks: string[][] = []
  let cur: string[] | undefined
  for (const l of lines) {
    if (!KEYWORD.test(l)) {
      if (l === '') cur = undefined
      continue
    }
    // A new scenario starts at "Scenario:", or at a Given that follows a Then.
    const startsNew = l.startsWith('Scenario') || (l.startsWith('Given') && !!cur && cur.some((x) => x.startsWith('Then')))
    if (!cur || startsNew) {
      cur = []
      blocks.push(cur)
    }
    cur.push(l)
  }
  return blocks
    .filter((b) => b.some((l) => l.startsWith('Then')) && b.some((l) => /^(Given|When)\b/.test(l)))
    .map((b) => (b[0].startsWith('Scenario') ? b : [`Scenario: ${b.find((l) => l.startsWith('When')) ?? b[0]}`, ...b]).join('\n'))
}

export const ticketNum = (id: string) => id.split('/').pop()!

export function stepsFile(cwd: string, run: string, ticketId: string): string {
  return join(heldoutDir(cwd, run), `${ticketNum(ticketId)}.steps.md`)
}

/** #val-heldout-fresh: beside each steps file, the version of each card its steps were
 *  written from, by card id. */
export function sourcesFile(cwd: string, run: string, ticketId: string): string {
  return join(heldoutDir(cwd, run), `${ticketNum(ticketId)}.sources.json`)
}

/** The source cards whose version changed since the steps were written, or that are no longer
 *  a decided card of the ticket. A steps file with no record has an unknown source: every
 *  recorded-nothing file counts as changed, with the reason given. */
export function changedSources(recorded: Record<string, string> | undefined, now: Record<string, string>): string[] {
  if (!recorded) return ['the steps record no source cards']
  return Object.keys(recorded).filter((id) => now[id] !== recorded[id])
}

/** The step author's answer when every step is dropped. */
export const NO_STEPS = 'NO STEPS'

export const stepName = (s: Step) => `${s.id} ${s.text.split('\n')[0].replace(/^Scenario:\s*/, '')}`

export function authorPrompt(p: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[] }): string {
  return `You are the step author of a held-out test set. ${NO_QUESTIONS}

A builder agent is building the ticket below right now. You will never see its code. Write the user paths that must work once the ticket is built, as Given/When/Then scenarios. Another agent turns them into tests later, and the builder never sees them.

Rules for a scenario:

- It follows one path through the whole product, the way a user does. It does not test one part alone.
- Each line names a user action or a thing the user sees. It names no selector, file, function, or command-line flag the user would not type.
- Each scenario starts with "Scenario: <name>", then Given, When, Then lines; And and But continue the line above.
- It states what the product does once this ticket is built. It never states that a capability is missing or not built yet ("no server exists yet", "the command does nothing yet"): a later ticket builds it, and the scenario is then red with nothing to fix. Check only what this ticket builds.
- For each entry point this ticket adds or changes — an address a user types or reloads in a browser, or a command a user types in a shell — write one scenario that reaches it directly, not through a link inside the product, and one that reaches a near miss the product does not have, such as the address with an extra path part. The near-miss scenario names what the user sees, such as a not-found message. Skip both when the ticket adds or changes no entry point.

Write between two and five scenarios, the entry-point scenarios included. Answer with only the scenarios, separated by blank lines.

## The ticket: ${p.ticket.title}

### What to build

${p.ticket.whatToBuild}

### Acceptance criteria

${p.ticket.acceptance.map((a) => `- ${a}`).join('\n')}

### User stories it delivers

${p.stories.length ? p.stories.join('\n') : '(none)'}

## Decided cards it builds

${renderCards(p.cards)}`
}

/** #val-heldout-fresh: the step author again, after a card its steps came from changed. */
export function rewritePrompt(p: {
  ticket: ParsedTicket
  stories: string[]
  cards: GraphNode[]
  steps: string[]
  changed: string[]
}): string {
  return `${authorPrompt(p)}

## Your earlier scenarios

You wrote the scenarios below for this ticket. Since then these cards changed or went: ${p.changed.map((c) => (c.includes(' ') ? c : `#${c}`)).join(', ')}. The cards above are the current ones.

Check each scenario against the current cards. Keep a scenario the cards still ask for, word for word. Rewrite a scenario the cards now ask for in another way. Drop a scenario that asks for what the cards no longer ask for, or forbid. Do not add a new scenario. The rule of two to five scenarios does not apply here.

Answer with only the scenarios you keep or rewrite, in their old order, separated by blank lines. If you drop every one, answer with only ${NO_STEPS}.

${p.steps.join('\n\n')}`
}

/** #val-heldout-own-leaves: the step author again, for one step that the judge found to ask for
 *  what a decided card rules out, or for what the judge's own pick (`rule`) rules out. The judge's
 *  quote is checked, so the author gets it. */
export function judgedRewritePrompt(p: {
  ticket: ParsedTicket
  stories: string[]
  cards: GraphNode[]
  step: string
  card?: string
  quote?: string
  rule?: string
  why: string
}): string {
  const out = p.rule
    ? `No decided card settles what it asks, and this was decided for this run: "${p.rule}".`
    : `The decided card #${p.card} rules it out, in these words: "${p.quote}".`
  return `${authorPrompt(p)}

## Your earlier scenario

A judge read this scenario after its test was red. ${out} ${p.why}

${p.step}

Rewrite it for the same user path, so that it asks for what ${p.rule ? 'the cards and that decision say' : 'the cards say'}. Answer with only that one scenario. The rule of two to five scenarios does not apply here. If ${p.rule ? 'nothing is left' : 'the cards leave nothing'} to check on this path, answer with only ${NO_STEPS}.`
}

/** A red step with what the binder saw, for the step author to read against its cards. */
export type RedStep = Step & { detail: string }

/** #st-heldout-step-contradiction: the step author reads each red step against the cards it was
 *  written from, before the step files anything. */
export function contradictionPrompt(p: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[]; red: RedStep[] }): string {
  return `${authorPrompt(p)}

## Red steps

Each scenario below was red on the merged product. A step can be red because the code is wrong, or because you misread a decided card when you wrote it. Read each one against the cards above. Does a decided card say something the scenario contradicts, so that no code could satisfy both? A scenario the code fails to do is not a contradiction.

Answer with only a JSON array, one object per scenario: {"id": "<step id>", "verdict": "agrees" | "contradicts", "card": "<card id, for contradicts>", "why": "<what the card says and what the step says>"}. Do not write new scenarios here.

${p.red.map((s) => `### ${s.id}\n\n${s.text}\n\nWhat the binder saw: ${s.detail || '(nothing)'}`).join('\n\n')}`
}

/** #val-heldout-repeat-red: what the held-out set remembers about a red step that reached the
 *  point of filing a follow-up: the shape of its failure output, and whether its author already
 *  read it and kept it as it was. */
export type RedRecord = { print: string; reviewed?: boolean }
export type Reds = Record<string, RedRecord>

/** A failure output as one value. Digits go first: a timing, a port or a temporary folder name
 *  differs between two runs of the same failure. */
export const redPrint = (detail: string) => createHash('sha1').update(detail.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()).digest('hex')

export function parseReds(text: string | undefined): Reds {
  try {
    const raw = JSON.parse(text ?? '{}')
    const out: Reds = {}
    for (const [id, v] of Object.entries(raw ?? {})) {
      const e = v as { print?: unknown; reviewed?: unknown }
      if (typeof e?.print === 'string') out[id] = { print: e.print, ...(e.reviewed === true ? { reviewed: true } : {}) }
    }
    return out
  } catch {
    return {}
  }
}

/** One pass of a ticket's own steps against the steps red on the pass before (#val-heldout-own).
 *  A step red again leaves the gate as repeated; a step red for the first time goes back to the
 *  builder. A green or not-run step ends its count of red passes in a row. A flaky pass, red then
 *  green on its second run, neither ends nor adds to the count (#val-heldout-own-rerun): red,
 *  flaky, red is two red passes in a row. */
export function countRed(
  redBefore: ReadonlySet<string>,
  verdicts: StepVerdict[],
): { redNow: Set<string>; red: StepVerdict[]; repeated: string[] } {
  const redNow = new Set(redBefore)
  const red: StepVerdict[] = []
  const repeated: string[] = []
  for (const v of verdicts) {
    if (v.result === 'fail') {
      if (redBefore.has(v.id)) repeated.push(v.id)
      else {
        redNow.add(v.id)
        red.push(v)
      }
    } else if (!v.flaky) redNow.delete(v.id)
  }
  return { redNow, red, repeated }
}

/** A step is red again with the same output as the last time it would have filed a follow-up. */
export const redAgain = (reds: Reds, id: string, detail: string) => reds[id]?.print === redPrint(detail)

/** The step author's second reading of a step that is red again with the same output, after a
 *  build follow-up for it merged or was archived and changed nothing. */
export function reviewPrompt(p: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[]; steps: string[]; red: RedStep[] }): string {
  return `${authorPrompt(p)}

## Your earlier scenarios

You wrote the scenarios below for this ticket. The ones listed under "Red again" were red on the merged product, a build was made for them, and they are red again with the same output. So the build did not fix them, and the scenario may be at fault.

Read each red scenario against the cards above and what the binder saw. Look for these faults: the scenario asks for what no card says; it asks for a state that a later ticket changed, for example that something is absent or not built yet, which the output shows is now there; the output shows the product doing what the cards ask. Keep a scenario that the cards ask for and that the product does not do, word for word. Rewrite a scenario whose fault you can name, so that it says what the cards say now. Drop a scenario that asks for what no card asks for. Leave every scenario that is not red as it is. Do not add a scenario.

Answer with only the scenarios you keep or rewrite, in their old order, separated by blank lines. If you drop every one, answer with only ${NO_STEPS}.

${p.steps.join('\n\n')}

## Red again

${p.red.map((s) => `### ${s.id}\n\nWhat the binder saw: ${s.detail || '(nothing)'}`).join('\n\n')}`
}

/** The steps the author found to contradict a decided card. A step the answer leaves out, or an
 *  answer that cannot be read, agrees: the build follow-up is the safe default. */
export function parseContradictions(text: string, ids: string[]): Map<string, { card: string; why: string }> {
  const out = new Map<string, { card: string; why: string }>()
  const raw = extractJson(text)
  if (!Array.isArray(raw)) return out
  for (const x of raw) {
    if (x?.verdict !== 'contradicts' || typeof x.id !== 'string' || !ids.includes(x.id)) continue
    out.set(x.id, { card: typeof x.card === 'string' ? x.card.replace(/^#/, '') : '', why: typeof x.why === 'string' ? x.why : '' })
  }
  return out
}

/** What a capped step follow-up's red steps were red for (#st-followup-diagnose). */
export type Cause = 'code' | 'step' | 'test' | 'setup'
export type Diagnosis = { cause: Cause; why: string }

/** #st-followup-diagnose: a step follow-up used its whole cap and its steps are still red. A
 *  separate agent names, per step, the part that is wrong. */
export function diagnosisPrompt(p: {
  ticket: ParsedTicket
  stories: string[]
  cards: GraphNode[]
  red: RedStep[]
  stopped: string
  commands: Record<string, string>
}): string {
  return `${authorPrompt(p)}

## Steps that stay red

A ticket was built to make the scenarios below pass, and it stopped: ${p.stopped}. Name, per scenario, the part that is wrong:

- "code": the cards ask for what the scenario says, and the product does not do it yet.
- "step": the scenario asks for what no card says, or for something a card rules out.
- "test": the scenario agrees with the cards, but the bound test checks something else, or checks it in a way no product could pass.
- "setup": the test cannot reach the scenario's behaviour because the base project that the setup script builds, its data, its install or its environment, is wrong.

Choose the answer that is easiest to undo. When two are equally safe, choose the one that changes the fewest decided cards. Answer "code" only when you can say what the code must do that it does not.

Answer with only a JSON array, one object per scenario: {"id": "<step id>", "cause": "code" | "step" | "test" | "setup", "why": "<the evidence>"}.

${p.red.map((s) => `### ${s.id}\n\n${s.text}\n\nWhat the binder saw: ${s.detail || '(nothing)'}\nThe command of its bound test: ${p.commands[s.id] ?? '(none)'}`).join('\n\n')}`
}

/** The cause of each step. A step the answer leaves out, or an answer that cannot be read, is
 *  "code": the parked follow-up then waits for a person. */
export function parseDiagnosis(text: string, ids: string[]): Map<string, Diagnosis> {
  const out = new Map<string, Diagnosis>()
  const raw = extractJson(text)
  if (!Array.isArray(raw)) return out
  for (const x of raw) {
    if (typeof x?.id !== 'string' || !ids.includes(x.id) || !['code', 'step', 'test', 'setup'].includes(x.cause)) continue
    out.set(x.id, { cause: x.cause as Cause, why: typeof x.why === 'string' ? x.why : '' })
  }
  return out
}

/** Beside each steps file, the steps that wait for a decision follow-up: their ids, the ticket
 *  that judges them, and the card each contradicts. */
export function holdFile(cwd: string, run: string, ticketId: string): string {
  return join(heldoutDir(cwd, run), `${ticketNum(ticketId)}.held.json`)
}
/** #val-heldout-repeat-red: one file per run holds what the set remembers about its red steps. */
export const redsFile = (cwd: string, run: string) => join(heldoutDir(cwd, run), 'reds.json')
export type Hold = { decision: string; steps: string[]; cards: string[] }

/** The decision follow-up's ticket text: judge the step against the card, propose a card, and
 *  build the code the proposal asks for when it changed a decided card. */
export function decisionStepText(o: {
  of: string
  steps: Array<{ step: Step; card: string; why: string }>
  cites: string[]
  checks: string[]
  touches?: string[]
}): string {
  return `title: Judge ${o.steps.length === 1 ? 'a held-out step' : `${o.steps.length} held-out steps`} against a decided card
cites: ${[...new Set([...o.cites, ...o.steps.map((s) => s.card).filter(Boolean)])].join(', ')}
blocked_by:
stories:
touches: ${(o.touches ?? []).join(', ')}

## What to build

${DECISION_MARK} a held-out step of ${o.of} contradicts a decided card, so no code can satisfy both. Decide whether the card or the step is right, and propose the answer as a card. If the answer changes what the product does, build it.

${o.steps.map((s) => `${s.step.text}\n\nIt contradicts #${s.card}: ${s.why}`).join('\n\n')}

## Acceptance criteria

${o.steps.map((s) => `- [ ] A proposed card answers whether #${s.card} or "${s.step.text.split('\n')[0].replace(/^Scenario:\s*/, '')}" is right, and the code follows the card that holds`).join('\n')}

## Checks

${o.checks.map((c) => `- \`${c}\``).join('\n')}
`
}

/** #val-heldout-judge-wrong-test: what the test writer reads under a step whose test a judge
 *  found wrong. */
const repairNote = (why: string) =>
  `\n\nA judge read this step after its test was red. It found that the step is right and that the test was wrong. Write the test again from the step. A file of the earlier test can still be there: replace it. The judge's reason:

> ${why.replaceAll('\n', '\n> ')}

The reason does not change the step, and rule 2 still holds: when the product does not do what the step says, the answer is "fail".`

/** `repair`: the judge's reason, by step id, for each step whose test is written again. */
export function binderPrompt(steps: Step[], unmerged: Unmerged[] = [], repair: Record<string, string> = {}): string {
  return `You are the binder of a held-out test set. ${NO_QUESTIONS}

This checkout is the merged product. Below are user paths written as Given/When/Then steps. For each step, read the code, find what the step names, and write a test for it in this project's own stack. Put every test under \`${BOUND_DIR}/\` and run them.

Tests of earlier steps may already be under \`${BOUND_DIR}/\`. Leave them as they are: they are run without you. Bind only the steps below.

For each step you bind, record the shell command that runs its test, from the checkout root, and exits 0 only when the step passes. Write them as one JSON object in \`${BOUND_DIR}/${COMMANDS_FILE}\`, step id to command. A step with no command is bound again on the next merge.

Two rules you must keep:

1. You cannot change the text of a step. You only map it to actions and checks.
2. You do not make a test pass. When a test fails, record the failure and move on. Fix only your own errors, such as a wrong name or a typo in your test. Do not change any file outside \`${BOUND_DIR}/\`; a change there voids your whole report. Do not add a wait, a reload, or a retry that a user would not do.

Write each test so that it stays true while the product grows. Find an element by the name or role that the step gives it, never by its place among others or by a selector that also matches other things. Check the outcome that the step states and nothing more: do not compare a whole list, a whole object, or wording that the step does not quote.

The command you record runs later from a fresh checkout of the main line with its dependencies installed, and nothing you built in this tree is there. Make the command build whatever its test reads, such as a browser client, before the test starts.

Every test starts from one base project, which one setup script builds. Write it as \`${BOUND_DIR}/${SETUP_FILE}\` when it does not exist yet. It runs once from the checkout root with \`$${BASE_VAR}\` set to an empty folder, and builds the base project in that folder with this checkout's own command line. A test copies \`$${BASE_VAR}\` into its own folder made with \`mktemp -d\`, and works in the copy: it never changes the base, and never builds its own base. Change the setup script only when a step needs a state the base lacks; every kept test still starts from it. In this session \`$${BASE_VAR}\` is already set to an empty folder, in every shell command you run: build the base there once with \`sh ${BOUND_DIR}/${SETUP_FILE}\`, and copy from it. Never set, export or change \`${BASE_VAR}\` yourself. Every script that reads \`$${BASE_VAR}\` starts with the line \`: "$\{${BASE_VAR}:?}"\`, so it stops when the base is missing instead of copying from the root folder. ${PORTS_LINE} A test starts this checkout's own command line from the checkout root. Never use a fixed name in \`/tmp\`, a script that an earlier run left behind, or a \`werk\` found on \`PATH\`: those start another product, and other binders run at the same time. A project is a folder with a git repository, so every scratch project runs \`git init\` before the first command, in the setup script and in any helper that makes a folder. Never remove the repository, and never expect the product to accept a folder without one.

"Not found" can be your error or a missing feature. Say which one you think it is.
${
  unmerged.length
    ? `
A step can fail because the product lacks a capability it reaches the product through: an operation of the command line, a screen or route, a field or kind of event in the log, a behaviour of an agent. When that capability is the job of one of these tickets, which are not merged yet, answer "unbuilt" and put the ticket's id in "owner". When it is the job of the step's own ticket, or of none of them, answer "fail".

${unmerged.map((t) => `- ${t.id}: ${t.title}`).join('\n')}
`
    : ''
}
Write your report to \`${BOUND_DIR}/${VERDICTS_FILE}\` as one JSON array, one object per step, every step below included. The run reads that file, not your reply, so write the whole file again whenever a verdict changes:

[{"id": "<step id>", "result": "pass" | "fail" | "binder-error"${unmerged.length ? ' | "unbuilt"' : ''}, "detail": "<what the test did and what it saw>"${unmerged.length ? ', "owner": "<ticket id, for unbuilt only>"' : ''}}]

"fail" means the product does not do what the step says. "binder-error" means you could not write a working test for the step.

## Steps

${steps.map((s) => `### ${s.id}\n\nTicket: ${s.ticket}\n\n${s.text}${repair[s.id] ? repairNote(repair[s.id]!) : ''}`).join('\n\n')}`
}

/** The verdict for each step, or why the answer is unreadable. A step left out is a binder error.
 *  An `unbuilt` step counts only when its owner is one of `unmerged` and not the step's own
 *  ticket: a capability the source ticket forgot is a red step (#val-heldout-unbuilt). */
export function parseVerdicts(text: string, steps: Step[], unmerged: string[] = []): StepVerdict[] | string {
  const raw = extractJson(text)
  if (!Array.isArray(raw)) return 'the binder did not answer with a JSON array'
  const byId = new Map<string, StepVerdict>()
  for (const x of raw) {
    if (typeof x?.id !== 'string') continue
    const detail = typeof x.detail === 'string' ? x.detail : ''
    const step = steps.find((s) => s.id === x.id)
    if (x.result === 'unbuilt') {
      const owned = typeof x.owner === 'string' && unmerged.includes(x.owner) && x.owner !== step?.ticket
      byId.set(x.id, owned ? { id: x.id, result: 'unbuilt', detail, owner: x.owner } : { id: x.id, result: 'fail', detail })
      continue
    }
    const result = x.result === 'pass' || x.result === 'fail' ? x.result : 'binder-error'
    byId.set(x.id, { id: x.id, result, detail })
  }
  return steps.map((s) => byId.get(s.id) ?? { id: s.id, result: 'binder-error', detail: 'the binder gave no verdict for this step' })
}

/** The follow-up ticket's text: the failed steps word for word, nothing else of the set. */
/** `touches` is the followed ticket's: the fix lands in the modules whose merge went red, and
 *  the scheduler keeps the follow-up apart from tickets that touch them (#build-parallel). */
export function followUpText(o: { steps: Step[]; cites: string[]; checks: string[]; touches?: string[] }): string {
  return `title: Make ${o.steps.length === 1 ? 'a failed user path' : `${o.steps.length} failed user paths`} work
cites: ${o.cites.join(', ')}
blocked_by:
stories:
touches: ${(o.touches ?? []).join(', ')}

## What to build

After a merge, a user path that must work does not work on the merged product. Make it work. Each path, word for word:

${fenced(o.steps.map((s) => s.text).join('\n\n'))}

## Before you build (#val-heldout-unbuilt)

Check two facts for each path. First, the path needs a capability that the main line does not provide and that another ticket, one that is not merged yet, builds. A capability is an operation of the command line, a screen or route, a field or kind of event in the log, or a behaviour of an agent. Second, the seam behind the path has unit tests that state its outcome, and they pass on the main line. When both facts hold for every path, change no code: the paths are not run until that ticket merges. When the second fact fails for a path, write the missing unit test at the seam and change nothing else for that path.

## Acceptance criteria

${o.steps.map((s) => `- [ ] A user can follow "${s.text.split('\n')[0].replace(/^Scenario:\s*/, '')}" from start to end, or both facts above hold for it and a passing unit test at its seam states its outcome`).join('\n')}

## Checks

${o.checks.map((c) => `- \`${c}\``).join('\n')}
`
}

/** #build-followup-file: the steps of one follow-up, split so that each ticket's text passes the
 *  size check. The steps keep their order. A step too long to share a ticket has one of its own. */
export function splitSteps(steps: Step[], textOf: (chunk: Step[]) => string, max: number): Step[][] {
  const out: Step[][] = []
  for (const s of steps) {
    const last = out.at(-1)
    if (last && textOf([...last, s]).length <= max) last.push(s)
    else out.push([s])
  }
  return out
}

/** The paths in `git status --porcelain -z` output, as git wrote them. A rename or a copy
 *  carries its old path as the next entry, and that entry is skipped. */
export function changedPaths(z: string): string[] {
  const out: string[] = []
  const entries = z.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (e.length < 4) continue
    out.push(e.slice(3))
    if (e[0] === 'R' || e[0] === 'C') i++
  }
  return out
}
