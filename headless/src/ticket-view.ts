import type { BoardView, DrawerBuild, DrawerStep, Ticket, TicketDetail } from '@werk/wire'
import { isLive, openBlockers, statusLine } from './board.ts'
import { passOf, passStarts, stagesOf, stageName } from './pass-columns.ts'

/** The classes of a red pass that cost the ticket a pass of the cap. A red pass of any other class is free and drawn in grey (#build-retry-cap). */
const COUNTED_CLASSES = ['code', 'judge', 'looping']

export type TabState = 'running' | 'failed' | 'passed' | 'free' | 'not-started'

/** One tab of the row of passes: the label `build - pass`, its colour state, and whether it opens a build (#ui-board-pipeline). */
export interface PassTab {
  build: number
  pass: number
  /** The two numbers with a spaced dash: `1 - 2`. */
  label: string
  state: TabState
  /** The first tab of a build after the first build: a small gap sits before it. */
  gap: boolean
}

const passStepOf = (build: DrawerBuild, pass: number): DrawerStep | undefined =>
  build.steps.find((step) => step.kind === 'pass' && step.id.endsWith(`.p${pass}`))

/** The tabs of a ticket: every pass of every build, oldest first. A pass counts as running only while the ticket's builder session is live. */
export function passTabs(builds: DrawerBuild[], live: boolean): PassTab[] {
  const tabs: PassTab[] = []
  builds.forEach((build, index) => {
    const numbers = new Set<number>()
    for (const key of passStarts(build).keys()) numbers.add(key)
    for (const step of build.steps) if (step.pass !== undefined) numbers.add(step.pass)
    const last = index === builds.length - 1
    ;[...numbers]
      .sort((a, b) => a - b)
      .forEach((pass, place, all) => {
        const step = passStepOf(build, pass)
        let state: TabState
        if (step === undefined || step.endedAt === undefined) state = live && last && place === all.length - 1 ? 'running' : 'not-started'
        else if (step.result === 'green') state = 'passed'
        else state = step.cause !== undefined && !COUNTED_CLASSES.includes(step.cause) ? 'free' : 'failed'
        tabs.push({ build: build.n, pass, label: `${build.n} - ${pass}`, state, gap: index > 0 && place === 0 })
      })
  })
  return tabs
}

/** The tab that a drawer selects: the person's own choice while it is still there, else the running pass, else the last (#ui-board-pipeline). */
export function selectedTab(tabs: PassTab[], chosen: string | undefined): PassTab | undefined {
  return tabs.find((tab) => tab.label === chosen) ?? tabs.find((tab) => tab.state === 'running') ?? tabs.at(-1)
}

export type Tone = 'building' | 'failed' | 'blocked' | 'done' | 'plain'

/** The status line of a ticket: its colour, its first sentence and its second line (#ui-board-status). */
export interface Status {
  tone: Tone
  headline: string
  detail: string
}

/** How long ago a time was, in the largest whole unit: `just now`, `5 min ago`, `3 h ago` or `2 days ago`. An empty or unreadable time gives an empty text. */
export function ago(since: string, now: number): string {
  const start = Date.parse(since)
  if (Number.isNaN(start) || Number.isNaN(now)) return ''
  const minutes = Math.max(0, Math.floor((now - start) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} h ago`
  return `${Math.floor(minutes / (60 * 24))} days ago`
}

/** What the failed stage of a pass says: the gate, and the card or check that it failed on (#ms-fail). */
export function failureOf(build: DrawerBuild, pass: number): { gate: string; what: string } {
  const starts = passStarts(build)
  const stages = stagesOf(build).filter((step) => passOf(step, starts) === pass)
  const red = stages.find((step) => step.result === 'red') ?? stages.find((step) => step.endedAt !== undefined && step.result !== 'green')
  const own = passStepOf(build, pass)
  if (!red) return { gate: own?.gate ?? 'pass', what: [own?.gate, own?.cause].filter(Boolean).join(' ') || 'it ended red' }
  switch (red.kind) {
    case 'check':
      return { gate: 'check', what: `check ${stageName(red)} red` }
    case 'grade': {
      const failed = (build.grades.find((grade) => grade.pass === pass)?.lines ?? []).filter((line) => !line.passed)
      const named = failed.map((line) => (line.item.startsWith('card:') ? `#${line.item.slice(5)}` : line.item.replace(/^criterion-/, 'criterion ')))
      return {
        gate: 'grader',
        what: named.length === 0 ? 'grader gap' : `grader gap on ${named.slice(0, 3).join(', ')}${named.length > 3 ? ' and more' : ''}`,
      }
    }
    case 'review':
    case 'visual': {
      const first = /^- \[([^\]]*)\] ([^,]*),/.exec(red.findings?.[0] ?? '')
      const judge = red.kind === 'review' ? 'review' : 'visual judge'
      return { gate: red.kind, what: first ? `${judge} finding, ${first[1]} ${first[2]}` : `${judge} finding` }
    }
    case 'held-out':
      return { gate: 'held-out', what: 'a held-out step red' }
    case 'agent':
      return { gate: 'agent', what: `the builder session ${red.cause ?? 'failed'}` }
    default:
      return { gate: red.gate ?? red.kind, what: `${stageName(red)} red` }
  }
}

/** A build ended in failure when its step ended red for a cause inside the ticket's reach. A stop and a build that ends outside its code and starts again are not failures (#ui-board-failed-state). */
const failedBuild = (build: DrawerBuild | undefined): build is DrawerBuild =>
  build !== undefined && build.endedAt !== undefined && build.result === 'red' && build.cause !== 'env'

const lowercase = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/**
 * The status line (#ui-board-status). Red when the latest build ended in failure and no new build has started, whatever column the ticket is in (#ui-board-failed-state).
 * Without the detail of the ticket it falls back to the one-line text of its column.
 */
export function ticketStatus(view: BoardView, ticket: Ticket, detail: TicketDetail | undefined, now: number): Status {
  const live = isLive(view, ticket)
  const fallback = (tone: Tone): Status => ({ tone, headline: statusLine(view, ticket), detail: '' })
  if (ticket.archived) return fallback('plain')
  const builds = detail?.builds ?? []
  const latest = builds.at(-1)
  const age = detail === undefined ? '' : ago(detail.since, now)
  const since = (word: string) => (age === '' ? '' : ` ${word} ${age}.`)

  if (ticket.column === 'done') {
    const how = ticket.branch === undefined ? '' : ` from ${ticket.branch}`
    return {
      tone: 'done',
      headline: 'Done: it is merged.',
      detail: `Merged${how}: ${ticket.reason === '' ? 'merged' : ticket.reason}.${since('Done')}`,
    }
  }
  if (ticket.column === 'building' || ticket.column === 'merging') {
    if (ticket.column === 'merging')
      return { tone: 'building', headline: 'Merging: it waits in the merge queue.', detail: since('In the queue since').trim() }
    if (!live || latest === undefined) return fallback('building')
    const tabs = passTabs(builds, live)
    const running = tabs.find((tab) => tab.state === 'running')
    if (!running) return { tone: 'building', headline: `Building ${latest.n} - 1: the builder starts.`, detail: since('Building since').trim() }
    const starts = passStarts(latest)
    const open = stagesOf(latest).filter((step) => passOf(step, starts) === running.pass)
    const stage = open.findLast((step) => step.endedAt === undefined) ?? open.at(-1)
    return {
      tone: 'building',
      headline: `Building ${running.label}: ${stage === undefined ? 'starting' : lowercase(stageName(stage))}`,
      detail: since('Building since').trim(),
    }
  }
  if (failedBuild(latest)) {
    const tabs = passTabs(builds, false).filter((tab) => tab.build === latest.n)
    const last = tabs.at(-1)
    const pass = last?.pass ?? 1
    const { gate, what } = failureOf(latest, pass)
    const before = tabs.filter((tab) => tab.pass < pass && tab.state !== 'passed').at(-1)
    const earlier = before === undefined ? '' : ` ${before.label} stopped at ${failureOf(latest, before.pass).what}.`
    const stuck = ticket.reason.startsWith('stuck') ? ` ${ticket.reason}.` : ''
    return { tone: 'failed', headline: `Failed at ${latest.n} - ${pass}: ${what}`, detail: `Gate: ${gate}.${earlier}${stuck}${since('Failed')}` }
  }
  if (ticket.column === 'blocked') {
    const open = openBlockers(view, ticket)
    if (open.length === 0)
      return { tone: 'blocked', headline: ticket.reason === '' ? 'Blocked.' : `Blocked: ${ticket.reason}`, detail: since('Blocked').trim() }
    const named = open.map((id) => `${id} (${view.tickets.find((other) => other.id === id)?.column ?? 'missing'})`)
    return { tone: 'blocked', headline: `Blocked: it waits for ${named.join(', ')}`, detail: since('Blocked').trim() }
  }
  return { tone: 'plain', headline: statusLine(view, ticket), detail: since('Ready').trim() }
}

/** The wall time of a box: milliseconds below a second, seconds with one digit below a minute, then minutes and seconds. */
export function wallText(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`
}
