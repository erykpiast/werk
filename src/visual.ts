/**
 * The visual judge: a read-only agent that looks at the screenshots of a candidate after its
 * code review passed (#pipe-visual-review).
 *
 * Each pass gives its checks a fresh, empty folder in WERK_SHOTS, and the project's browser
 * tests write their screenshots there (#pipe-visual-shots). The judge reads the ones that differ
 * from the main line, beside the main-line screenshot of the same screen (#pipe-visual-before),
 * the UI principles (#pipe-visual-global) and the images on the ticket's cards
 * (#pipe-visual-ticket). A merge keeps the ticket's last screenshots as the new main line.
 *
 * CRITICAL or HIGH fails the pass like a review finding: the failure is a review failure with
 * the area `visual`, so the next brief, the failure record and the reports read it unchanged.
 */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Gate } from './build.ts'
import { paths } from './project.ts'
import { parseFindings } from './review-parse.ts'
import { BLOCKING } from './rubric.ts'
import { changedShots, MAX_SHOTS, visualPrompt } from './visual-parse.ts'

/** The setting that names a pass's screenshot folder to its checks (#pipe-visual-shots). */
export const SHOTS_ENV = 'WERK_SHOTS'

/** #pipe-judge-read-only: the judge reads images and cards, not the diff, so it needs Read alone. */
const VISUAL_TOOLS = ['Read']

/** The screenshots of the main line: the ones the last merged ticket left. */
export const mainShotsDir = () => join(paths.werk, 'visual-main')

/** An empty screenshot folder for one pass, inside the build's own run folder. */
export function freshShotsDir(runDir: string, pass: number): string {
  const dir = join(runDir, `shots-${pass}`)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Each PNG in a folder, by name, with a hash of its bytes. */
export function hashShots(dir: string): Record<string, string> {
  if (!existsSync(dir)) return {}
  const out: Record<string, string> = {}
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.png')))
    out[name] = createHash('sha1')
      .update(readFileSync(join(dir, name)))
      .digest('hex')
  return out
}

/** On a merge: the screenshots of the build's last pass that took any become the main line's,
 *  screen by screen. A screen the ticket did not take keeps its main-line screenshot. */
export function keepMainShots(runDir: string): string[] {
  if (!existsSync(runDir)) return []
  const last = readdirSync(runDir)
    .map((n) => ({ n, pass: Number(n.match(/^shots-(\d+)$/)?.[1]) }))
    .filter((x) => x.pass > 0 && Object.keys(hashShots(join(runDir, x.n))).length > 0)
    .sort((a, b) => b.pass - a.pass)[0]
  if (!last) return []
  const from = join(runDir, last.n)
  const names = Object.keys(hashShots(from))
  mkdirSync(mainShotsDir(), { recursive: true })
  for (const name of names) copyFileSync(join(from, name), join(mainShotsDir(), name))
  return names
}

export const visualJudge: Gate = async (ctx) => {
  const now = ctx.shots ? hashShots(ctx.shots) : {}
  const main = hashShots(mainShotsDir())
  const changed = changedShots(now, main)
  // #pipe-visual-review: a change that shows no changed screen has nothing to judge.
  if (!changed.length) return { record: {} }
  const judged = changed.slice(0, MAX_SHOTS)
  const shots = judged.map((name) => ({
    name,
    path: join(ctx.shots!, name),
    ...(main[name] ? { before: join(mainShotsDir(), name) } : {}),
  }))
  const prompt = visualPrompt({
    ticket: ctx.ticket,
    shots,
    principles: ctx.principles ?? [],
    cards: ctx.judged,
    attachments: paths.attachments,
  })
  const dirs = [ctx.shots!, mainShotsDir(), paths.attachments].filter((d) => existsSync(d))
  const out = await ctx.session(`visual-${ctx.pass}`, prompt, VISUAL_TOOLS, { role: 'visual-judge', onlyTools: true, dirs })
  const record = { visualShots: judged, ...(changed.length > judged.length ? { visualUnjudged: changed.slice(MAX_SHOTS) } : {}) }
  if (out.silent)
    return {
      record: { ...record, visual: null },
      failure: { kind: 'step', step: 'visual judge', detail: `cancelled for silence (${out.error})` },
    }
  if (out.error) return { record: { ...record, visual: null }, failure: { kind: 'step', step: 'visual judge', detail: out.error } }
  const findings = parseFindings(out.result ?? '', 'visual')
  if (typeof findings === 'string')
    return {
      record: { ...record, visual: null },
      failure: { kind: 'step', step: 'visual judge', detail: findings.replace('reviewer', 'visual judge') },
    }
  const visual = findings.map((f) => ({ ...f, area: 'visual' }))
  const blocking = visual.filter((f) => BLOCKING.includes(f.severity))
  return { record: { ...record, visual }, ...(blocking.length ? { failure: { kind: 'review' as const, findings: blocking } } : {}) }
}
