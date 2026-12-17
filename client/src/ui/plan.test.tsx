import { afterEach, expect, test } from 'bun:test'
import type { CardView } from '@werk/map'
import type { BoardView, BuildOffer, Column, Plan, Run, Ticket } from '@werk/wire'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { BoardPage, type BoardPageProps } from './board.tsx'
import { BuildControl, PlanningMarker } from './build-control.tsx'
import { CardPage } from './card-page.tsx'

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

function mount(element: React.ReactElement): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(element))
  return host
}
const click = (element: Element | null) => act(() => (element as HTMLElement).click())
const settle = () => act(async () => void (await Promise.resolve()))

const ticket = (id: string, column: Column, fields: Partial<Ticket> = {}): Ticket => ({
  id,
  title: `title of ${id}`,
  blockedBy: [],
  touches: [],
  cites: {},
  column,
  reason: '',
  builds: 0,
  passes: 0,
  cost: 0,
  spent: 0,
  free: 0,
  cap: 5,
  fingerprints: [],
  repeat: 0,
  masked: [],
  rulings: [],
  waived: [],
  blocks: 0,
  advice: [],
  ...fields,
})
const plan = (fields: Partial<Plan> = {}): Plan => ({
  id: 'plan-w',
  subtree: 'w',
  pid: 10,
  stamp: { commit: 'abcdef0123' },
  startedAt: '2026-01-01T00:00:00Z',
  steps: [{ step: 'placing', at: '2026-01-01T00:00:01Z' }],
  step: 'placing',
  ...fields,
})
const run = (fields: Partial<Run> = {}): Run => ({
  id: 'w.r1',
  subtree: 'w',
  pid: 11,
  stamp: { commit: 'abc' },
  startedAt: '2026-01-01T00:01:00Z',
  mainChecks: [],
  cost: 0,
  arbiter: { gap: 0, dispute: 0 },
  ...fields,
})
const board = (fields: Partial<BoardView> = {}): BoardView => ({
  tickets: [],
  runs: [],
  plans: [],
  liveRuns: [],
  livePlans: [],
  obligations: [],
  decisions: [],
  pulsing: [],
  setAside: [],
  target: null,
  ...fields,
})
const offer = (fields: Partial<BuildOffer> = {}): BuildOffer => ({
  subtree: 'w',
  action: 'build',
  reason: null,
  cards: [],
  blockedBy: null,
  planning: null,
  ...fields,
})
const props = (view: BoardView, over: Partial<BoardPageProps> = {}): BoardPageProps => ({ board: view, railFolded: false, actions: {}, ...over })
const building = board({
  plans: [plan()],
  runs: [run()],
  liveRuns: ['w.r1'],
  livePlans: ['plan-w'],
  tickets: [ticket('w/01', 'done'), ticket('w/02', 'building'), ticket('w/03', 'ready')],
})

test('Build works when nothing blocks it, and a grey Build stays visible and says what blocks it', () => {
  const ready = renderToStaticMarkup(<BuildControl offer={offer()} />)
  expect(ready).toContain('data-build="w"')
  expect(ready).toContain('>Build<')
  expect(ready).not.toContain('disabled=""')
  const grey = renderToStaticMarkup(<BuildControl offer={offer({ reason: 'Blocked by open cards: #x, #y', cards: ['x', 'y'] })} />)
  expect(grey).toContain('disabled=""')
  expect(grey).toContain('Blocked by open cards: #x, #y')
  expect(grey).toContain('data-grey')
})

test('a subtree with unfinished tickets shows Resume and no Restart; a blocked one links to the plan card of the blocking run', () => {
  const resume = renderToStaticMarkup(<BuildControl offer={offer({ action: 'resume' })} />)
  expect(resume).toContain('>Resume<')
  expect(resume).not.toContain('Build<')
  expect(resume).not.toContain('Restart')
  const blocked = renderToStaticMarkup(
    <BuildControl
      offer={offer({ action: 'resume', reason: 'Blocked by the run on Billing', blockedBy: { run: 'b.r1', subtree: 'b', plan: 'plan-b' } })}
    />,
  )
  expect(blocked).toContain('disabled=""')
  expect(blocked).toContain('Blocked by the run on Billing')
  expect(blocked).toContain('href="/board#plan-b"')
})

test('a press on the control calls the island handler', () => {
  let pressed = 0
  const host = mount(<BuildControl offer={offer()} onPress={() => pressed++} />)
  click(host.querySelector('[data-build]'))
  expect(pressed).toBe(1)
})

test('the planning marker links to the plan card', () => {
  const html = renderToStaticMarkup(<PlanningMarker plan="plan-w" />)
  expect(html).toContain('data-marker="planning"')
  expect(html).toContain('href="/board#plan-w"')
})

const card = {
  hero: {
    id: 'w',
    kind: 'card',
    title: 'W',
    reason: 'why',
    status: 'decided',
    ghost: false,
    pending: null,
    stale: false,
    postponed: false,
    paused: false,
    who: 'you',
    unchallenged: false,
    below: 0,
    evidence: 0,
    body: '',
    proposed: false,
    change: null,
    remove: null,
    depth: 1,
    rollup: { cards: 1, open: 0, proto: 0, decided: 1, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 },
  },
  trail: [{ id: 'w', title: 'W' }],
  subcards: [],
  options: [],
  ids: ['w'],
  sections: { kills: [], links: [], targets: [], stale: [], paused: [], notes: [] },
} as unknown as CardView

test('the card page of a decided card carries the Build control, and the planning marker while its plan runs', () => {
  const html = renderToStaticMarkup(<CardPage card={card} view="map" build={offer({ planning: 'plan-w', reason: 'Blocked by the run on W' })} />)
  expect(html).toContain('data-panel="build"')
  expect(html).toContain('data-panel="planning"')
  expect(renderToStaticMarkup(<CardPage card={card} view="map" />)).not.toContain('data-build=')
})

test('the plan row sits above the columns, and a plan card is at most four lines with the state, the ticket count and a link to its subtree', () => {
  const html = renderToStaticMarkup(<BoardPage {...props(building)} />)
  expect(html.indexOf('data-board="plans"')).toBeLessThan(html.indexOf('data-board="columns"'))
  expect(html).toContain('data-plan-card="plan-w"')
  expect(html).toContain('data-chip-state="building"')
  expect(html).toContain('1 of 3 tickets done')
  expect(html).toContain('href="/map/w"')
  expect(html).toContain('max-h-28')
  expect(renderToStaticMarkup(<BoardPage {...props(board())} />)).not.toContain('data-board="plans"')
})

test('each state of a plan card has its own chip, and a stopped card says why', () => {
  const creating = board({ plans: [plan()], livePlans: ['plan-w'] })
  expect(renderToStaticMarkup(<BoardPage {...props(creating)} />)).toContain('placing the tickets')
  const stopped = board({ plans: [plan({ pid: null, endedAt: '2026-01-01T03:00:00Z', result: 'stopped', reason: 'stopped by a person' })] })
  const html = renderToStaticMarkup(<BoardPage {...props(stopped)} />)
  expect(html).toContain('data-chip-state="stopped"')
  expect(html).toContain('stopped: stopped by a person')
  expect(html).not.toContain('data-action="stop"')
  const dead = board({ plans: [plan()] })
  expect(renderToStaticMarkup(<BoardPage {...props(dead)} />)).toContain('its process is gone and wrote no end')
})

test('the card shows the gate with the operation that passes it, and links to the digest', () => {
  const ended = board({ plans: [plan()], runs: [run({ endedAt: '2026-01-01T02:00:00Z', gate: 'open', digest: 'the digest' })] })
  const html = renderToStaticMarkup(<BoardPage {...props(ended)} />)
  expect(html).toContain('G2 is open')
  expect(html).toContain('data-link="digest"')
  expect(html).toContain('data-chip-state="done"')
})

test('the plan card shows the same control as the map card, from the same offer', () => {
  const html = renderToStaticMarkup(
    <BoardPage {...props(building, { offers: { w: offer({ action: 'resume', reason: 'Blocked by the run on W' }) } })} />,
  )
  expect(html).toContain('data-build-control="w"')
  expect(html).toContain('>Resume<')
})

test('a stop asks for a confirmation that names the subtree; Keep running closes it and stops nothing', () => {
  const stopped: string[] = []
  const host = mount(<BoardPage {...props(building, { actions: { onStopPlan: async (id) => void stopped.push(id) } })} />)
  click(host.querySelector('[data-action="stop"]'))
  const confirm = host.querySelector('[data-confirm="stop"]')
  expect(confirm?.textContent).toContain('Stop w?')
  expect(confirm?.textContent).toContain('the tickets stay on the board')
  expect(stopped).toEqual([])
  click(host.querySelector('[data-action="keep-running"]'))
  expect(host.querySelector('[data-confirm="stop"]')).toBeNull()
  expect(stopped).toEqual([])
})

test('Stop sends the stop and closes the confirmation, and a refused stop keeps it open with the reason', async () => {
  const stopped: string[] = []
  let refuse: string | undefined = 'plan plan-w has no process that works'
  const host = mount(
    <BoardPage
      {...props(building, {
        actions: {
          onStopPlan: async (id) => {
            stopped.push(id)
            return refuse
          },
        },
      })}
    />,
  )
  click(host.querySelector('[data-action="stop"]'))
  click(host.querySelector('[data-action="confirm-stop"]'))
  await settle()
  expect(stopped).toEqual(['plan-w'])
  expect(host.querySelector('[data-text="stop-refused"]')?.textContent).toContain('has no process that works')
  expect(host.querySelector('[data-confirm="stop"]')).not.toBeNull()
  refuse = undefined
  click(host.querySelector('[data-action="confirm-stop"]'))
  await settle()
  expect(stopped).toEqual(['plan-w', 'plan-w'])
  expect(host.querySelector('[data-confirm="stop"]')).toBeNull()
})

test('a click on the card opens its drawer, and a click on its control does not', () => {
  const opened: string[] = []
  const host = mount(
    <BoardPage {...props(building, { offers: { w: offer() }, actions: { onOpenPlan: (id) => opened.push(id), onBuildPlan: () => {} } })} />,
  )
  click(host.querySelector('[data-text="detail"]'))
  expect(opened).toEqual(['plan-w'])
  click(host.querySelector('[data-build]'))
  expect(opened).toEqual(['plan-w'])
  click(host.querySelector('a[data-link="plan"]'))
  expect(opened).toEqual(['plan-w', 'plan-w'])
})

test('the drawer shows the plan log, the final held-out log, the tickets, the end and the digest', () => {
  const ended = board({
    plans: [plan({ pid: null, endedAt: '2026-01-01T03:00:00Z', result: 'ok', reason: 'the run ended and G2 is open' })],
    runs: [run({ endedAt: '2026-01-01T02:00:00Z', gate: 'open' })],
    tickets: [ticket('w/01', 'done')],
  })
  const html = renderToStaticMarkup(
    <BoardPage
      {...props(ended, {
        openPlan: 'plan-w',
        planDetail: { id: 'plan-w', digest: 'the digest text', finalLog: [JSON.stringify({ at: 't', type: 'text', text: 'running steps' })] },
      })}
    />,
  )
  expect(html).toContain('data-plan-drawer="plan-w"')
  expect(html).toContain('step: placing the tickets')
  expect(html).toContain('running steps')
  expect(html).toContain('data-plan-ticket="w/01"')
  expect(html).toContain('ok: the run ended and G2 is open')
  expect(html).toContain('the digest text')
  expect(html).toContain('max-h-36')
  const loading = renderToStaticMarkup(<BoardPage {...props(board({ plans: [plan()] }), { openPlan: 'plan-w' })} />)
  expect(loading).toContain('No lines yet.')
  expect(loading).toContain('stopped: its process is gone')
})

test('a ticket links to its plan card from the board and from its drawer, and a click opens the plan', () => {
  const opened: string[] = []
  const view = board({ plans: [plan()], tickets: [ticket('w/01', 'ready'), ticket('z/01', 'ready')] })
  const host = mount(<BoardPage {...props(view, { openId: 'w/01', actions: { onOpenPlan: (id) => opened.push(id) } })} />)
  const links = host.querySelectorAll('[data-ticket="w/01"] a[data-link="plan"]')
  expect(links).toHaveLength(1)
  click(links[0] ?? null)
  expect(opened).toEqual(['plan-w'])
  click(host.querySelector('[data-drawer="w/01"] a[data-link="plan"]'))
  expect(opened).toEqual(['plan-w', 'plan-w'])
  expect(host.querySelector('[data-ticket="z/01"] a[data-link="plan"]')).toBeNull()
})
