import type { Rollup } from '@werk/map'
import { cn } from '../lib/cn.ts'

/** The scope of every count: the open card and everything below it (#ui-counts). */
export const SCOPE_LABEL = 'this card and everything below it'

type Shape = 'dot' | 'ring'

interface Count {
  key: string
  value: number
  word: string
  shape: Shape
  role: string
  title: string
}

/** The counts in the order of #ui-counts: the dots for status, then the rings for marks. A zero is left out. */
function countsOf(rollup: Rollup): Count[] {
  const all: Count[] = [
    { key: 'open', value: rollup.open, word: 'open', shape: 'dot', role: 'bg-status-open', title: 'open cards' },
    { key: 'proto', value: rollup.proto, word: 'proto', shape: 'dot', role: 'bg-status-proto', title: 'cards that need a prototype' },
    { key: 'decided', value: rollup.decided, word: 'decided', shape: 'dot', role: 'bg-status-decided', title: 'decided cards' },
    {
      key: 'unchallenged',
      value: rollup.unchallenged,
      word: 'unchallenged',
      shape: 'ring',
      role: 'border-muted-foreground',
      title: `${rollup.unchallenged} of ${rollup.decided} decided cards: you decide and no option was weighed`,
    },
    { key: 'stale', value: rollup.stale, word: 'stale', shape: 'ring', role: 'border-status-stale', title: 'stale cards' },
    {
      key: 'postponed',
      value: rollup.postponed,
      word: 'postponed',
      shape: 'ring',
      role: 'border-muted-foreground border-dashed',
      title: 'postponed cards and the cards they pause, stale ones not counted',
    },
  ]
  return all.filter((count) => count.value > 0)
}

const Mark = ({ shape, role }: { shape: Shape; role: string }) => (
  <span aria-hidden="true" className={cn('inline-block size-2 shrink-0 rounded-full', shape === 'dot' ? role : cn('border', role))} />
)

/** The strip on the left of header row 2: bare numbers, each with a hover title. A card with no children shows none. */
export function HeaderCounts({ rollup }: { rollup: Rollup | null | undefined }) {
  if (!rollup || rollup.cards <= 1) return null
  return (
    <div data-counts="header" className="flex items-center gap-2.5 text-xs text-muted-foreground tabular-nums">
      <span data-count="cards" title={`cards in ${SCOPE_LABEL}`}>
        {rollup.cards}
      </span>
      {countsOf(rollup).map((count) => (
        <span key={count.key} data-count={count.key} title={count.title} className="inline-flex items-center gap-1">
          <Mark shape={count.shape} role={count.role} />
          {count.value}
        </span>
      ))}
    </div>
  )
}

/** The widths of the bar: decided, open and proto, and the postponed cards hatched grey, as shares of the cards counted. */
export function barParts(rollup: Rollup): { key: string; share: number }[] {
  const parts = [
    { key: 'decided', share: rollup.decided },
    { key: 'open', share: rollup.open },
    { key: 'proto', share: rollup.proto },
    { key: 'postponed', share: rollup.postponedCards },
  ]
  return parts.filter((part) => part.share > 0).map((part) => ({ ...part, share: (part.share / rollup.cards) * 100 }))
}

const FILL: Record<string, string> = {
  decided: 'bg-status-decided',
  open: 'bg-status-open',
  proto: 'bg-status-proto',
  postponed: 'bg-muted mark-stripes',
}

/** The bar and the labelled line under the body of a card. A card with no children shows neither. */
export function RollupPanel({ rollup }: { rollup: Rollup }) {
  if (rollup.cards <= 1) return null
  return (
    <section data-section="rollup" className="mt-4">
      <div role="img" aria-label="share of cards by status" data-bar="" className="flex h-2 overflow-hidden rounded-full bg-muted">
        {barParts(rollup).map((part) => (
          <div key={part.key} data-part={part.key} className={FILL[part.key]} style={{ width: `${part.share}%` }} />
        ))}
      </div>
      <p data-line="rollup" className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
        <span data-label="scope">{SCOPE_LABEL}</span>
        <span data-count="cards">{rollup.cards} cards</span>
        {countsOf(rollup).map((count) => (
          <span key={count.key} data-count={count.key} className="inline-flex items-center gap-1">
            <Mark shape={count.shape} role={count.role} />
            {count.value} {count.word}
          </span>
        ))}
      </p>
    </section>
  )
}
