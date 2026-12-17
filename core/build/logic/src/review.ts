import { failureText } from './failure.ts'

/** The only calls a reviewer or a visual judge may make: the same reads as the grader (#pipe-judge-read-only). */
export const REVIEWER_TOOLS = ['Read', 'Grep', 'Glob', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git show:*)']

/** A build runs at most two reviews, and what a later pass has is advice (#pipe-review-limit). */
export const REVIEW_LIMIT = 2

/** The five quality areas of the review (#pipe-review-areas). */
export const REVIEW_AREAS = ['design', 'maintainability', 'tests', 'security and dependencies', 'performance'] as const

/** The severities that fail a pass (#pipe-review-severity). Every other severity, named or not, blocks nothing. */
const BLOCKING = new Set(['CRITICAL', 'HIGH'])

/** One finding of a reviewer or a visual judge, as written. A field that the answer leaves out is an empty string. */
export interface Finding {
  area: string
  severity: string
  file: string
  line: number | null
  impact: string
  fix: string
}

/** Whether a finding fails the pass: only a severity of CRITICAL or HIGH does. A missing or unknown severity is recorded as written and blocks nothing. */
export const blocks = (finding: Finding): boolean => BLOCKING.has(finding.severity.trim().toUpperCase())

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** Reads the findings of an answer: one JSON object on a line, with an area, a severity, a file and line, the impact and a fix. A line that is anything else is passed over. */
export function parseFindings(answer: string): Finding[] {
  const found: Finding[] = []
  for (const raw of answer.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*]\s+/, '')
    if (!line.startsWith('{')) continue
    let data: unknown
    try {
      data = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof data !== 'object' || data === null) continue
    const record = data as Record<string, unknown>
    const finding: Finding = {
      area: text(record.area),
      severity: text(record.severity),
      file: text(record.file),
      line: typeof record.line === 'number' && Number.isInteger(record.line) && record.line > 0 ? record.line : null,
      impact: text(record.impact),
      fix: text(record.fix),
    }
    // An object that names neither an area nor an impact is not a finding.
    if (finding.area === '' && finding.impact === '') continue
    found.push(finding)
  }
  return found
}

/** One finding as one line of text, for the next builder pass and for the record. */
export const findingText = (finding: Finding): string => {
  const where = finding.file === '' ? 'no file named' : `${finding.file}${finding.line === null ? '' : `:${finding.line}`}`
  const severity = finding.severity === '' ? 'no severity' : finding.severity
  return `- [${severity}] ${finding.area === '' ? 'no area' : finding.area}, ${where}: ${finding.impact === '' ? 'no impact named' : finding.impact} Fix: ${finding.fix === '' ? 'none named' : finding.fix}`
}

/** What a red review tells the next pass, or undefined when no finding blocks. A finding of another severity is not in it. */
export function reviewFailure(judge: string, findings: Finding[]): { failure: string; lines: string[] } | undefined {
  const blocking = findings.filter(blocks)
  if (blocking.length === 0) return undefined
  return {
    failure: failureText(
      judge,
      `${blocking.length} finding${blocking.length === 1 ? '' : 's'} of severity CRITICAL or HIGH. Fix each one:\n${blocking.map(findingText).join('\n')}`,
    ),
    lines: blocking.map(
      (finding) => `${finding.area === '' ? 'finding' : finding.area}:${finding.file}${finding.line === null ? '' : `:${finding.line}`}`,
    ),
  }
}

export interface ReviewerPromptInput {
  /** The ticket's title and What to build, which the diff is read against for fit. */
  whatToBuild: string
  diff: string
}

const ANSWER = [
  '## How to answer',
  '',
  'Write one line of JSON for each finding, and no other line that starts with a brace. When you find nothing, write no such line:',
  '',
  '{"area": "design", "severity": "HIGH", "file": "src/a.ts", "line": 12, "impact": "what goes wrong", "fix": "what to change"}',
  '',
  'The severity is CRITICAL, HIGH, MEDIUM or LOW. Only CRITICAL and HIGH fail the pass, so use them for a defect that the next ticket would build on or that a person would not accept. Point at the diff, or at code that the diff directly affects.',
]

/** The prompt of the reviewer: the diff, and the five areas with what each one covers (#pipe-review-one-session, #pipe-review-areas). */
export function reviewerPrompt(input: ReviewerPromptInput): string {
  const lines = [
    'You are the reviewer of one build pass. Read the diff once, for every area below, and report what is wrong with how the change is written. Do not change any file: you can only read.',
    'Do not judge whether the diff does what its ticket asks: a grader did that already.',
    '',
    '## The diff against the main line',
    '',
    input.diff.trim() === '' ? 'The diff is empty.' : input.diff.trim(),
    '',
    '## What the ticket builds',
    '',
    input.whatToBuild === '' ? 'The ticket has no description.' : input.whatToBuild,
    '',
    '## The five areas',
    '',
    '- design: module boundaries, coupling, error handling and fit with the code around the change.',
    '- maintainability: duplication, complexity, dead code, and escape hatches such as suppressions and skipped tests.',
    '- tests: assertions that fail without the change, edge cases, failure paths, and any test the change made weaker.',
    '- security and dependencies: input validation, secret handling, and each new dependency with its reason.',
    '- performance: extra work, expensive queries, and unbounded loops on the input.',
    '',
    ...ANSWER,
  ]
  return `${lines.join('\n')}\n`
}

/** Whether a path is a file whose change alters what a screen shows: a component, a style or a page, and not a test of one. */
export function changesScreenFile(path: string): boolean {
  if (/\.(test|spec|e2e)\.[a-z]+$/.test(path) || /(^|\/)(e2e|tests?|__tests__)\//.test(path)) return false
  return /\.(tsx|jsx|css|scss|html|svg|vue|svelte)$/.test(path)
}

/** Whether a diff changes what a screen shows, from the paths it changes. */
export const changesScreen = (paths: string[]): boolean => paths.some(changesScreenFile)

/** The files of a folder that are screenshots. */
export const screenshotsOf = (names: string[]): string[] => names.filter((name) => /\.(png|jpe?g|webp)$/i.test(name)).sort()

export interface VisualPromptInput {
  diff: string
  /** The absolute paths of the screenshots the judge reads. */
  shots: string[]
}

/** The prompt of the visual judge: the changed screens' screenshots, read against the UI principles (#pipe-visual-review, #how-ui-bar). */
export function visualPrompt(input: VisualPromptInput): string {
  const lines = [
    'You are the visual judge of one build pass. Look at the screenshots below with your file reader, and judge how the changed screens look. Do not change any file: you can only read.',
    '',
    '## The screenshots',
    '',
    ...input.shots.map((shot) => `- ${shot}`),
    '',
    '## The diff against the main line',
    '',
    input.diff.trim() === '' ? 'The diff is empty.' : input.diff.trim(),
    '',
    '## The UI principles',
    '',
    '- A screen holds up at any content, width and theme: a long title, each pane at its minimum width, a running turn, the dark theme.',
    '- Every screen has a designed look for its empty, loading, running and failed states.',
    '- Hierarchy, spacing and alignment are even, and the screen reads at a glance.',
    '- Only status and marks carry colour.',
    'A fault that a program can detect, such as text that leaves its box or a missing colour role, is a check and not your finding. Judge only what a reader sees.',
    '',
    ...ANSWER,
    'Name the screenshot in "file".',
  ]
  return `${lines.join('\n')}\n`
}
