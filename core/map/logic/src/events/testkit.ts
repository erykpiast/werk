import { rootEvents } from '../create.ts'
import type { LogEvent } from '../events.ts'
import { foldEvents } from '../fold.ts'
import { createMapRegistry } from '../rules.ts'

const AT = '2026-01-01T00:00:00Z'

export const event = (type: string, fields: Record<string, unknown> = {}): LogEvent => ({ type, at: AT, actor: 'test', ...fields })

/** A node-added event with every field filled. A card sits under `what` unless the fields say otherwise. */
export const add = (id: string, fields: Record<string, unknown> = {}) =>
  event('map:node-added', {
    id,
    kind: 'card',
    title: id.toUpperCase(),
    why: '',
    body: '',
    status: 'open',
    who: null,
    parent: 'what',
    whyNot: '',
    url: '',
    finding: '',
    noBasis: '',
    unchallenged: '',
    obligation: '',
    ...fields,
  })

export const accept = (id: string) => event('map:accepted', { id })
export const link = (from: string, to: string, type: string, why = '') => event('map:linked', { from, to, link: type, why })

/** Folds the two top cards, then the given events. The first given event is log line 3. */
export const fold = (...events: LogEvent[]) => foldEvents([...rootEvents('shop', 'test', AT), ...events], createMapRegistry())

/** The rules of the lines the fold set aside, by line number. */
export const asideOf = (...events: LogEvent[]) => fold(...events).setAside.map((aside) => `${aside.line}: ${aside.rule}`)

/** A real decided card. It depends on each card in `deps` with a reason, and the links are made before it is decided. */
export const decided = (id: string, deps: string[] = [], fields: Record<string, unknown> = {}): LogEvent[] => [
  add(id, fields),
  ...deps.map((to) => link(id, to, 'depends_on', `${id} takes ${to}`)),
  event('map:edited', { id, who: 'me' }),
  event('map:kill-added', { id, form: 'revisit' }),
  event('map:status-set', { id, status: 'decided' }),
  accept(id),
]

export const reopen = (id: string, reason = 'invalidated', why = '') => event('map:reopened', { id, reason, why })
