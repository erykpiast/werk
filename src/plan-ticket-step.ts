/**
 * The ticket step of a plan: an outline first, then the ticket bodies in parallel batches, then
 * one reviewer over all of them. See #plan-tickets-outline, #plan-tickets-body-input,
 * #plan-tickets-review, #plan-tickets-answers.
 *
 * Only the outline writer chooses how the tickets fit together, so only it is checked against
 * the plan's shape and the set checks, and only it is sent back with what is wrong. A body
 * writer fills in the sections of its own tickets and never sees the others' work; the
 * reviewer brings them back together.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentRole } from './instructions.ts'
import {
  batchCites,
  batches,
  composeTicket,
  orderEdges,
  outlineText,
  parseOutline,
  parseReview,
  rewritePartners,
  rewrites,
  stubTicket,
} from './plan-outline.ts'
import type { OutlineEntry } from './plan-outline.ts'
import { BODY_CONTRACT, bodyFeedback, OUTLINE_CONTRACT, outlineFeedback, REVIEW_AGAIN_CONTRACT, REVIEW_CONTRACT } from './plan-prompts.ts'
import { planShape, shapeProblems } from './plan-shape.ts'
import type { HeadlessResult } from './prototype.ts'
import { checkTicketFile, checkTicketFiles, parseTicket } from './ticket.ts'

/** #plan-shape: the rewrites an outline may take after its first attempt. */
const MAX_OUTLINE_ROUNDS = 2
/** How many body writers run at once. */
const MAX_PARALLEL = 6

const OUTLINE_TOOLS = ['Read', 'Grep', 'Glob', 'Write']
/** #plan-tickets-body-input: a body writer may read a card that a cited card points to. */
const BODY_TOOLS = ['Read', 'Grep', 'Glob', 'Write', 'Bash(werk show:*)']
const REVIEW_TOOLS = ['Read', 'Grep', 'Glob']

export type SessionOpts = { role: AgentRole; tools: string[]; onlyTools?: boolean; instructions?: boolean }

export type TicketStepCtx = {
  dir: string
  outlinePath: string
  decisionsPath: string
  subtreeId: string
  /** The card ids the tickets must cite, and the spec's story numbers. */
  ids: string[]
  stories: number[]
  spec: string
  /** What the outline writer reads besides the spec: the scope in full, the map index, the
   *  existing tickets and the code, as one text. */
  outlineBrief: string
  /** The code section, for the body writers. Empty when there is no code. */
  codeText: string
  /** Open tickets of an earlier plan: the outline rewrites them or leaves them out. */
  open: Set<number>
  /** Tickets the plan may not change: started, archived, follow-ups. */
  fixed: Set<number>
  /** A card in full, by id, or undefined when the map has no such card. */
  card: (id: string) => string | undefined
  /** Run one agent session under the plan's limits, logged under `name`. */
  session: (name: string, prompt: string, opts: SessionOpts) => Promise<HeadlessResult>
}

/** `reverted`: one sentence per review rewrite that failed its checks and gave way to the text
 *  it rewrote, with the conflict that stays open (#plan-tickets-keep-passing). `open`: one
 *  sentence per conflict the second read still found (#plan-tickets-review), and per missing
 *  order edge the program did not add (#plan-tickets-review-order). The entries hold the order
 *  edges the program added, as blocked_by or as a soft order. */
export type TicketStepResult = { ok: true; entries: OutlineEntry[]; reverted: string[]; open: string[] } | { ok: false; error: string }

const nn = (num: number) => String(num).padStart(2, '0')

/** Run the ticket step. The ticket files are in `ctx.dir` when it returns ok. */
export async function writeTickets(ctx: TicketStepCtx): Promise<TicketStepResult> {
  const outline = await writeOutline(ctx)
  if (!outline.ok) return outline
  // Every body writer's session is `body-writer-<n>`, so the cost panel counts them as one stage.
  let n = 0
  const name = () => `body-writer-${++n}`
  const bodies = await writeAllBodies(ctx, outline.entries, name)
  if (bodies) return { ok: false, error: bodies }
  return { ok: true, ...(await review(ctx, outline.entries, name)) }
}

/** #plan-tickets-outline, #plan-shape: the outline, sent back to a fresh writer while a check
 *  fails, at most twice. Whatever the outline then is goes on. */
async function writeOutline(ctx: TicketStepCtx): Promise<{ ok: true; entries: OutlineEntry[] } | { ok: false; error: string }> {
  const prompt = `${OUTLINE_CONTRACT(ctx.outlinePath, ctx.decisionsPath, ctx.subtreeId, ctx.ids, ctx.stories)}\n\n${ctx.outlineBrief}`
  rmSync(ctx.outlinePath, { force: true })
  const first = await ctx.session('outline-writer', prompt, { role: 'outline-writer', tools: OUTLINE_TOOLS, instructions: true })
  if (first.error) return { ok: false, error: first.error }
  for (let round = 1; round <= MAX_OUTLINE_ROUNDS; round++) {
    const problems = outlineProblems(ctx)
    if (!problems.length) break
    console.error(`  outline, round ${round}: ${problems.join(' ')}`)
    const again = await ctx.session(`outline-writer-${round + 1}`, `${prompt}\n\n${outlineFeedback(problems)}`, {
      role: 'outline-writer',
      tools: OUTLINE_TOOLS,
      instructions: true,
    })
    if (again.error) break
  }
  const entries = readOutline(ctx)
  if (typeof entries === 'string') return { ok: false, error: entries }
  return { ok: true, entries: entries.filter((e) => !ctx.fixed.has(e.num)) }
}

function readOutline(ctx: TicketStepCtx): OutlineEntry[] | string {
  if (!existsSync(ctx.outlinePath)) return `the outline writer wrote no outline at ${ctx.outlinePath}`
  return parseOutline(readFileSync(ctx.outlinePath, 'utf8'))
}

/** Every check the outline fails: its form, a ticket it may not hold, the shape, and the ticket
 *  checks on a stub of each line beside the tickets the plan keeps (#plan-ticket-set-checks). */
function outlineProblems(ctx: TicketStepCtx): string[] {
  const entries = readOutline(ctx)
  if (typeof entries === 'string') return [entries]
  const taken = entries
    .filter((e) => ctx.fixed.has(e.num))
    .map((e) => `ticket ${nn(e.num)} already exists and may not change; give a new ticket the next free number`)
  const nums = new Set(entries.map((e) => e.num))
  const kept = existingFiles(ctx.dir).filter((f) => !nums.has(f.num) && !ctx.open.has(f.num))
  const files = [...kept, ...entries.map((e) => ({ name: `${nn(e.num)}.md`, text: stubTicket(e) }))]
  const failed = checkTicketFiles(files, { cardIds: ctx.ids, stories: ctx.stories }).filter((c) => !c.ok)
  const shape = files.flatMap((f) => {
    const t = parseTicket(f.name, f.text)
    return t ? [{ num: t.num, blockedBy: t.blockedBy }] : []
  })
  return [...taken, ...shapeProblems(planShape(shape)), ...failed.map((c) => `${c.file}: the ${c.check} check failed: ${c.detail}`)]
}

function existingFiles(dir: string): Array<{ name: string; num: number; text: string }> {
  return readdirSync(dir)
    .filter((f) => /^\d+\.md$/.test(f))
    .sort()
    .map((f) => ({ name: f, num: Number(f.slice(0, -3)), text: readFileSync(join(dir, f), 'utf8') }))
}

/** #plan-tickets-outline: every batch at the same time; a batch that fails goes once more to a
 *  fresh writer. The error of a batch that fails twice, or undefined. A ticket that still fails
 *  its own checks stops the plan with the ticket and the check named, so it never reaches the
 *  board to block every ticket that waits on it (#plan-tickets-keep-passing). */
async function writeAllBodies(ctx: TicketStepCtx, entries: OutlineEntry[], name: () => string): Promise<string | undefined> {
  const prior = new Map(
    entries.filter((e) => ctx.open.has(e.num)).map((e) => [e.num, readFileSync(join(ctx.dir, `${nn(e.num)}.md`), 'utf8')]),
  )
  for (const e of entries) rmSync(join(ctx.dir, `${nn(e.num)}.md`), { force: true })
  const errors = await inParallel(
    batches(entries).map((batch) => async () => {
      const first = await writeBodies(ctx, entries, batch, name(), '', prior)
      if (!first.error && !first.problems.size) return undefined
      const feedback = first.problems.size ? `\n\n${bodyFeedback(first.problems)}` : ''
      const again = await writeBodies(ctx, entries, batch, name(), feedback, prior)
      if (again.error) return again.error
      if (!again.problems.size) return undefined
      return [...again.problems].map(([num, fs]) => `ticket ${num} still fails after a second writer: ${fs.join('; ')}`).join('. ')
    }),
  )
  return errors.find((e) => e !== undefined)
}

/** One body writer over `batch`. It reads the spec, the whole outline, the earlier text of an
 *  open ticket it rewrites, and only the cards its batch cites (#plan-tickets-body-input). */
async function writeBodies(
  ctx: TicketStepCtx,
  entries: OutlineEntry[],
  batch: OutlineEntry[],
  name: string,
  feedback: string,
  prior: Map<number, string>,
): Promise<{ error?: string; problems: Map<string, string[]> }> {
  const nums = batch.map((e) => nn(e.num))
  const earlier = batch.filter((e) => prior.has(e.num)).map((e) => `### ${nn(e.num)}.md\n\n${prior.get(e.num)}`)
  const cards = batchCites(batch).flatMap((id) => ctx.card(id) ?? [])
  const prompt = [
    BODY_CONTRACT(ctx.dir, nums),
    ctx.codeText,
    `## Spec\n\n${ctx.spec}`,
    `## Outline\n\n${outlineText(entries)}`,
    ...(earlier.length ? [`## The current text of tickets you rewrite\n\n${earlier.join('\n\n')}`] : []),
    `## Cards your tickets cite\n\n${cards.join('\n\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  const r = await ctx.session(name, `${prompt}${feedback}`, { role: 'body-writer', tools: BODY_TOOLS, instructions: true })
  return { ...(r.error ? { error: r.error } : {}), problems: composeBodies(ctx.dir, batch) }
}

/** Put the outline's header on each body the batch wrote, and name what is wrong with each. */
function composeBodies(dir: string, batch: OutlineEntry[]): Map<string, string[]> {
  const problems = new Map<string, string[]>()
  for (const e of batch) {
    const file = `${nn(e.num)}.md`
    const path = join(dir, file)
    if (!existsSync(path)) {
      problems.set(nn(e.num), ['no body file was written'])
      continue
    }
    const text = composeTicket(e, readFileSync(path, 'utf8'))
    writeFileSync(path, text)
    const failed = checkTicketFile(file, text).checks.filter((c) => !c.ok)
    if (failed.length)
      problems.set(
        nn(e.num),
        failed.map((c) => `the ${c.check} check failed: ${c.detail}`),
      )
  }
  return problems
}

type ReviewOutcome = { entries: OutlineEntry[]; reverted: string[]; open: string[] }

const ticketText = (ctx: TicketStepCtx, num: number) => {
  const path = join(ctx.dir, `${nn(num)}.md`)
  return `### ${nn(num)}.md\n\n${existsSync(path) ? readFileSync(path, 'utf8') : '(no body)'}`
}

/** #plan-tickets-review: one reader over every body. A missing order edge it reports is added
 *  with no rewrite (#plan-tickets-review-order). Each ticket it names in a conflict, but the
 *  earliest of a conflict, goes once to a fresh body writer with the finding. A rewrite that fails
 *  its own checks gives way to the text it rewrote, which passed (#plan-tickets-keep-passing).
 *  Then the reviewer reads each kept rewrite once more beside the tickets it conflicted with; a
 *  conflict it still finds is named, not rewritten. A reviewer that fails or gives no usable
 *  answer leaves the tickets as they are. */
async function review(ctx: TicketStepCtx, outlined: OutlineEntry[], name: () => string): Promise<ReviewOutcome> {
  const prompt = [
    REVIEW_CONTRACT,
    `## Spec\n\n${ctx.spec}`,
    `## Outline\n\n${outlineText(outlined)}`,
    `## Ticket bodies\n\n${outlined.map((e) => ticketText(ctx, e.num)).join('\n\n')}`,
  ].join('\n\n')
  const r = await ctx.session('ticket-reviewer', prompt, { role: 'ticket-reviewer', tools: REVIEW_TOOLS, onlyTools: true })
  const unchanged = { entries: outlined, reverted: [], open: [] }
  if (r.error) {
    console.error(`  ticket review: ${r.error}`)
    return unchanged
  }
  const answer = parseReview(r.result ?? '', new Set(outlined.map((e) => e.num)))
  if (typeof answer === 'string') {
    console.error(`  ticket review: ${answer}`)
    return unchanged
  }
  const { entries, refused } = addOrder(ctx, outlined, answer.order)
  const todo = rewrites(answer.conflicts)
  if (!todo.size) return { entries, reverted: [], open: refused }
  const named = entries.filter((e) => todo.has(e.num))
  const current = new Map(named.map((e) => [e.num, readFileSync(join(ctx.dir, `${nn(e.num)}.md`), 'utf8')]))
  const problems = new Map([...todo].map(([num, fs]) => [nn(num), fs]))
  const results = await inParallel(
    batches(named).map((batch) => () => writeBodies(ctx, entries, batch, name(), `\n\n${bodyFeedback(problems)}`, current)),
  )
  const reverted: string[] = []
  const kept: OutlineEntry[] = []
  for (const e of named) {
    const failed = results.flatMap((x) => x.problems.get(nn(e.num)) ?? [])
    if (!failed.length) {
      kept.push(e)
      continue
    }
    writeFileSync(join(ctx.dir, `${nn(e.num)}.md`), current.get(e.num)!)
    reverted.push(
      `ticket ${nn(e.num)} keeps its earlier text, because its rewrite failed (${failed.join('; ')}); the conflict stays open: ${todo.get(e.num)!.join(' ')}`,
    )
  }
  for (const line of reverted) console.error(`  ticket review: ${line}`)
  const still = await reviewAgain(ctx, entries, kept, rewritePartners(answer.conflicts), todo)
  return { entries, reverted, open: [...refused, ...still] }
}

/** #plan-tickets-review-order: add each reported edge the order may take, on the entry and on the
 *  header of the ticket file, as blocked_by, or as `after` when the plan's shape has no room for
 *  it, and say why each other one is not added. */
function addOrder(ctx: TicketStepCtx, entries: OutlineEntry[], edges: Array<{ ticket: number; needs: number; finding: string }>) {
  if (!edges.length) return { entries, refused: [] as string[] }
  const nums = new Set(entries.map((e) => e.num))
  const others = existingFiles(ctx.dir)
    .filter((f) => !nums.has(f.num) && !ctx.open.has(f.num))
    .flatMap((f) => {
      const t = parseTicket(f.name, f.text)
      return t ? [{ num: t.num, blockedBy: t.blockedBy, after: t.after }] : []
    })
  const { added, soft, refused } = orderEdges([...others, ...entries.map((e) => ({ num: e.num, blockedBy: e.blockedBy }))], edges)
  for (const line of refused) console.error(`  ticket review: ${line}`)
  if (!added.length && !soft.length) return { entries, refused }
  const out = entries.map((e) => {
    const more = added.filter((a) => a.ticket === e.num).map((a) => a.needs)
    const later = soft.filter((a) => a.ticket === e.num).map((a) => a.needs)
    if (!more.length && !later.length) return e
    const next = {
      ...e,
      blockedBy: [...e.blockedBy, ...more].sort((a, b) => a - b),
      ...(later.length ? { after: later.sort((a, b) => a - b) } : {}),
    }
    const path = join(ctx.dir, `${nn(e.num)}.md`)
    if (existsSync(path)) writeFileSync(path, composeTicket(next, readFileSync(path, 'utf8')))
    if (more.length) console.error(`  ticket review: ticket ${nn(e.num)} now waits on ${more.map(nn).join(', ')}`)
    if (later.length)
      console.error(
        `  ticket review: ticket ${nn(e.num)} builds after ${later.map(nn).join(', ')} when it can: a blocked_by would fail the plan's shape check`,
      )
    return next
  })
  return { entries: out, refused }
}

/** #plan-tickets-review: the second read. Each kept rewrite beside the tickets it conflicted
 *  with; one sentence per conflict still found. A reviewer that fails leaves the bodies as they
 *  are and names nothing. */
async function reviewAgain(
  ctx: TicketStepCtx,
  entries: OutlineEntry[],
  kept: OutlineEntry[],
  partners: Map<number, number[]>,
  todo: Map<number, string[]>,
): Promise<string[]> {
  if (!kept.length) return []
  const involved = [...new Set(kept.flatMap((e) => [e.num, ...(partners.get(e.num) ?? [])]))].sort((a, b) => a - b)
  const rewritten = kept.map((e) => {
    const beside = partners.get(e.num) ?? []
    const was = (todo.get(e.num) ?? []).map((f) => `- ${f}`).join('\n')
    return `### ${nn(e.num)}, rewritten${beside.length ? ` beside ${beside.map(nn).join(', ')}` : ''}, to settle:\n\n${was}`
  })
  const prompt = [
    REVIEW_AGAIN_CONTRACT,
    `## Outline\n\n${outlineText(entries)}`,
    `## The rewritten tickets\n\n${rewritten.join('\n\n')}`,
    `## Ticket bodies\n\n${involved.map((num) => ticketText(ctx, num)).join('\n\n')}`,
  ].join('\n\n')
  const r = await ctx.session('ticket-reviewer-2', prompt, { role: 'ticket-reviewer', tools: REVIEW_TOOLS, onlyTools: true })
  if (r.error) {
    console.error(`  ticket review, second read: ${r.error}`)
    return []
  }
  const answer = parseReview(r.result ?? '', new Set(involved))
  if (typeof answer === 'string') {
    console.error(`  ticket review, second read: ${answer}`)
    return []
  }
  const open = answer.conflicts.map((c) => {
    const ts = [...new Set(c.tickets)].sort((a, b) => a - b).map(nn)
    const who =
      ts.length > 1 ? `tickets ${ts.slice(0, -1).join(', ')} and ${ts.at(-1)} still conflict` : `ticket ${ts[0]} still has a conflict`
    return `${who} after the review's rewrite, and the builder meets it open: ${c.finding}`
  })
  for (const line of open) console.error(`  ticket review, second read: ${line}`)
  return open
}

/** Run `jobs` with at most MAX_PARALLEL at once, results in job order. */
async function inParallel<T>(jobs: Array<() => Promise<T>>): Promise<T[]> {
  const out: T[] = new Array(jobs.length)
  let next = 0
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++
      out[i] = await jobs[i]()
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, jobs.length) }, worker))
  return out
}
