import { addressOf } from '@werk/headless'
import type { KillRow } from '@werk/map'
import { renderTitle } from '@werk/markdown'
import { cn } from '../lib/cn.ts'
import { cardPanels } from './panels.ts'

const TAG = 'inline-flex items-center rounded-sm border px-1.5 text-xs whitespace-nowrap'
const RING = 'inline-block size-2 shrink-0 rounded-full border border-muted-foreground'

const TRIGGERS = { metric: 'metric', manual: 'manual test', 'no-metric': 'no metric', revisit: 'revisit at any time' } as const

/** The criterion in plain words: a metric's fields, a review date, or the text the author wrote. */
function wordsOf({ criterion: c }: KillRow): string[] {
  const lines: string[] = []
  if (c.form === 'metric')
    lines.push(`${c.metric} from ${c.source}: revisit at ${c.threshold} over ${c.window}, with at least ${c.minSample} samples.`)
  else if (c.form === 'revisit') lines.push('Revisit at any time.')
  if (c.form === 'no-metric' && c.reason) lines.push(`No metric (${c.reason}).`)
  if (c.text) lines.push(c.text)
  if (c.reviewDate) lines.push(`Review date: ${c.reviewDate}.`)
  if (c.detail) lines.push(c.detail)
  return lines
}

/** One criterion as two lines: the ring, the state and trigger chips and the fallback link, then the words. The row offers no click (#ui-kill-rows). */
function Row({ row, view }: { row: KillRow; view: string }) {
  const { criterion, fallback } = row
  return (
    <li data-kill={row.n} data-kill-state={criterion.state ?? ''} className="rounded-md border bg-card p-2.5">
      <div data-row="kill-head" className="flex flex-wrap items-center gap-1.5">
        <span role="img" aria-label="kill criterion" data-mark="kill" className={RING} />
        <span data-tag="kill-state" className={TAG}>
          {criterion.state ?? 'not checked'}
        </span>
        <span data-tag="kill-trigger" className={TAG}>
          {TRIGGERS[criterion.form]}
        </span>
        {fallback && (
          <a
            href={addressOf(view, fallback.id)}
            data-fallback={fallback.id}
            className="ml-auto min-w-0 truncate text-xs underline underline-offset-2"
          >
            falls back to{' '}
            {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared title renderer, which escapes all text. */}
            <span dangerouslySetInnerHTML={{ __html: renderTitle(fallback.title) }} />
          </a>
        )}
      </div>
      <p data-row="kill-words" className="mt-1 text-muted-foreground">
        {wordsOf(row).join(' ')}
      </p>
    </li>
  )
}

cardPanels.register({
  id: 'kills',
  slot: 'section',
  order: 10,
  render: ({ card, view }) => {
    if (card.hero.kind !== 'card') return null
    const { kills } = card.sections
    const decided = card.hero.status === 'decided'
    return (
      <section data-section="kills" className="mt-4">
        <h2 className="mb-2 text-sm font-semibold">Kill criteria</h2>
        {kills.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {kills.map((row) => (
              <Row key={row.n} row={row} view={view} />
            ))}
          </ul>
        ) : (
          <div
            data-kill-empty={decided ? 'decided' : 'open'}
            className={cn('flex items-center gap-2 rounded-md border p-2.5 text-muted-foreground', !decided && 'border-dashed')}
          >
            {decided ? (
              <>
                <span role="img" aria-label="no option weighed" data-mark="no-kill" className={RING} />
                Nothing marks when to revisit this decision.
              </>
            ) : (
              'No kill criterion is recorded yet.'
            )}
          </div>
        )}
      </section>
    )
  },
})
