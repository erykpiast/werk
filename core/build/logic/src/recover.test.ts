import { expect, test } from 'bun:test'
import type { Ticket } from '@werk/board'
import { recoveryEvents } from './recover.ts'

const t = (id: string, column: Ticket['column'], session?: Ticket['session']): Ticket => ({
  id,
  title: id,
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
  ...(session ? { session } : {}),
})

test('a building ticket closes its open session and moves to ready, and a merging ticket moves to ready', () => {
  const events = recoveryEvents(
    [t('w/01', 'building', { id: 's1', pid: 5, log: 'l' }), t('w/02', 'merging'), t('w/03', 'ready'), t('w/04', 'done'), t('w/05', 'blocked')],
    'w',
    'the loop stopped',
  )
  expect(events).toEqual([
    { type: 'board:session-ended', id: 'w/01', session: 's1' },
    { type: 'board:moved', id: 'w/01', to: 'ready', maker: 'builder-loop', reason: 'the loop stopped' },
    { type: 'board:moved', id: 'w/02', to: 'ready', maker: 'builder-loop', reason: 'the loop stopped' },
  ])
})

test('a ticket of another subtree is left where it is', () => {
  expect(recoveryEvents([t('x/01', 'building'), t('wx/01', 'merging')], 'w', 'r')).toEqual([])
})
