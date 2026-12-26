/**
 * The judgement of a finding of the run monitor. See #build-run-monitor.
 *
 * Plain code finds the signal (run-monitor.ts). It cannot say what is wrong. So a short agent
 * session reads the evidence, says whether the problem is real and can be fixed in the built
 * project, and names the cause. The program composes the ticket from that answer: the numbers,
 * the list of tests, the limits, the checks and the rules of the ticket stay the program's.
 *
 * Pure: the prompts of the session, its answer, and the fit of its text into a ticket.
 * run-monitor-run.ts starts the session and files the ticket.
 */
import { extractJson } from './grade-parse.ts'
import { NO_QUESTIONS } from './loop-prompt.ts'
import { fenced } from './quoted.ts'
import { MAX_TICKET_CHARS } from './ticket.ts'

/** The agent's words in a ticket. `evidence` alone may name files: it is quoted. */
export type Judged = { title: string; cause: string; changes: string[]; evidence: string[]; criteria: string[] }

/** The answer of the session. `file`: the finding gets a ticket. `skip`: the flaky tests that
 *  get none. */
export type Judgement = Judged & { file: boolean; why: string; skip: string[] }

/** The folder of the evidence files, in the tree that the session reads. */
export const EVIDENCE_DIR = 'monitor-evidence'

const TITLE = 120
const CAUSE = 600
const CHANGES = 4
const CHANGE = 220
const EVIDENCE = 8
const EVIDENCE_LINE = 160
const CRITERIA = 3
const CRITERION = 160

/** One line of at most `max` characters, with no mark that would make it a heading, a quote or
 *  a fence of the ticket. */
const oneLine = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? v
        .replace(/\s+/g, ' ')
        .replace(/`{3,}|~{3,}/g, '')
        .replace(/^[#> ]+/, '')
        .trim()
        .slice(0, max)
    : ''

const lines = (v: unknown, count: number, max: number): string[] =>
  Array.isArray(v)
    ? v
        .map((x) => oneLine(x, max))
        .filter(Boolean)
        .slice(0, count)
    : []

/** The answer of the session, or undefined when it cannot be used: no verdict, or a ticket
 *  with no title, cause, change or evidence. */
export function parseJudgement(text: string): Judgement | undefined {
  let raw: unknown = extractJson(text)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    try {
      raw = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    } catch {
      return undefined
    }
  }
  const o = (raw ?? {}) as Record<string, unknown>
  if (typeof o.file !== 'boolean') return undefined
  const out: Judgement = {
    file: o.file,
    why: oneLine(o.why, CAUSE),
    title: oneLine(o.title, TITLE),
    cause: oneLine(o.cause, CAUSE),
    changes: lines(o.changes, CHANGES, CHANGE),
    evidence: lines(o.evidence, EVIDENCE, EVIDENCE_LINE),
    criteria: lines(o.criteria, CRITERIA, CRITERION),
    // A test name is matched as a whole, so it is not cut.
    skip: Array.isArray(o.skip) ? o.skip.filter((x): x is string => typeof x === 'string') : [],
  }
  if (!out.file) return out.why ? out : undefined
  return out.title && out.cause && out.changes.length && out.evidence.length ? out : undefined
}

/** The words that go into the ticket. */
export const judged = (j: Judgement): Judged => ({
  title: j.title,
  cause: j.cause,
  changes: j.changes,
  evidence: j.evidence,
  criteria: j.criteria,
})

/** The cause and the changes, as prose of the ticket. */
export const analysis = (j: Judged): string => `${j.cause}\n\n${j.changes.map((c) => `- ${c}`).join('\n')}`

/** What the agent saw, quoted. */
export const seen = (j: Judged, lead: string): string => `${lead}\n\n${fenced(j.evidence.join('\n'))}`

export const criteriaOf = (j: Judged | undefined): string => (j?.criteria ?? []).map((c) => `\n- [ ] ${c}`).join('')

/** `compose` with `j`, with evidence lines dropped from the end until the ticket is under its
 *  size limit, one line kept at least. */
export function fitted(
  j: Judged,
  compose: (j: Judged) => { title: string; text: string },
): { title: string; text: string; judged: Judged } {
  let use = j
  let out = compose(use)
  while (out.text.length > MAX_TICKET_CHARS && use.evidence.length > 1) {
    use = { ...use, evidence: use.evidence.slice(0, -1) }
    out = compose(use)
  }
  return { ...out, judged: use }
}

const ANSWER = `Answer with only a JSON object:
{"file": true or false,
 "why": "<why you file it or not, in one or two sentences>",
 "title": "<what gets better, in everyday words, at most 90 characters>",
 "cause": "<first what gets better, in everyday words; then what is wrong and why, with numbers; two to four sentences in all>",
 "changes": ["<one concrete change>", "..."],
 "evidence": ["<file or test>: <number> - <what you saw there>", "..."],
 "criteria": ["<a result that a person can check>", "..."],
 "skip": []}

Rules for the ticket words:
- A person who does not know the code must understand "title" and the first sentence of "cause", which opens "What to build". Say in everyday words what gets better, such as "Make the command tests and the waiting tests faster". Use no technical terms of the fix there. Keep the precise detail for the rest of "cause" and for "changes".
- At most ${CHANGES} changes, ${EVIDENCE} evidence lines and ${CRITERIA} criteria. Keep each one short: the whole ticket is small.
- A file path may stand in "evidence" only. In every other field, name a part by what it does ("the command tests"), never by a path or a file name.
- Name only what you read. Do not guess a number.
- The folder ${EVIDENCE_DIR} is gone when the builder works, so do not name it or a file in it.
- The ticket already asks for a check under its line, or a test that gives the same result on every run, and for each behaviour still checked. Put only other results in "criteria", or none.
- Never ask to raise a time limit, to take a test out of the check, to skip or delete a test, or to add a retry.`

const ROLE = `You judge one finding of the run monitor of a build pipeline. Plain code found the signal. It cannot say what is wrong. You find that out, and a builder agent then works from your words and nothing else from this session.

This folder is a tree of the main line of the project that the run builds. The evidence is in the folder ${EVIDENCE_DIR}/. An output file can be long: search it first, then read the parts you need. Read the test files and the code they call. Do not change a file. You only read.

File a ticket ("file": true) when the problem is real and a builder can fix it in this project. File none ("file": false) when the signal is not real (a busy machine, one outlier, a limit that the machine passed), or the cause is outside this project (the pipeline tool, the machine, a program of the system).`

export function slowPrompt(p: {
  cmd: string
  medianS: number
  timesS: number[]
  lineS: number
  limitS: number
  slow: string[]
  files: string[]
}): string {
  return `${ROLE}

## The finding

The check \`${p.cmd}\` takes a median of ${p.medianS} s on the main line, over its last ${p.timesS.length} green full runs (${p.timesS.join(', ')} s). The line is ${p.lineS} s. The run kills the check at ${p.limitS} s, and every new ticket adds tests.

Find where the time goes: which test files and tests take it, and why. The ticket must bring the check under ${p.lineS} s with each behaviour still checked. "Make the tests faster" is not a ticket.

${p.files.length ? `The output of the last green full run of this check: ${p.files.join(', ')}.` : 'No output of a full run is on record. Read the check in the Makefile and the test files.'}
${p.slow.length ? `\nThe check marked these tests as slow:\n\n${fenced(p.slow.join('\n'))}\n` : ''}
${NO_QUESTIONS}

${ANSWER}`
}

export function flakyPrompt(p: { tests: string[]; cmds: string[]; files: string[] }): string {
  return `${ROLE}

## The finding

Each test below was red, and then green when the same check (${p.cmds.map((c) => `\`${c}\``).join(', ')}) ran again on the same code.

${fenced(p.tests.join('\n'))}

Find for each test why its result changes. Put one evidence line for each test that you keep. Put into "skip" the exact name of each test that gets no ticket: it is not in this tree, or it failed for a cause outside this project. When every test is skipped, answer "file": false.

${p.files.length ? `The output of the red runs: ${p.files.join(', ')}.` : 'No output of a red run is on record. Read the tests and the code they call.'}

${NO_QUESTIONS}

${ANSWER}`
}

/** The second try, with no tools: the first answer cannot be filed, and this is why. */
export function rewritePrompt(p: { answer: string; why: string }): string {
  return `You wrote this answer about one finding of a build pipeline. The program cannot file it:

${p.why}

Write it again so that it can be filed. Change no fact. You have no tools.

${fenced(p.answer)}

${NO_QUESTIONS}

${ANSWER}`
}
