import { renderTitle } from '@werk/markdown'
import { Button } from '../components/ui/button.tsx'
import { cn } from '../lib/cn.ts'
import { KindIcon } from './kind-icon.tsx'
import { Markdown } from './markdown.tsx'
import { PendingReadings } from './pending.tsx'
import { cardPanels, type PanelContext } from './panels.ts'
import { markClasses } from './tile.tsx'
import { WhoLabel } from './who.tsx'

const HEADINGS = [
  { Tag: 'h1', size: 'text-2xl' },
  { Tag: 'h2', size: 'text-xl' },
  { Tag: 'h3', size: 'text-lg' },
] as const

export const TAG = 'inline-flex items-center gap-1 rounded-sm border px-1.5 text-xs whitespace-nowrap'

/** The heading tag and size of a card's title. Both the hero and its loading state use it, so the title row does not move when the card arrives. */
export const headingFor = (depth: number) => HEADINGS[Math.min(depth, HEADINGS.length - 1)] ?? HEADINGS[2]

/** The open card as a hero box: a row of tags that spell every mark as a word, the title, and the full text (#ui-card-hero). */
export function Hero({ context }: { context: PanelContext }) {
  const { hero } = context.card
  const { Tag, size } = headingFor(hero.depth)
  const actions = cardPanels.panels('action').map((panel) => ({ id: panel.id, content: panel.render(context) }))
  const inside = cardPanels.panels('inside').map((panel) => ({ id: panel.id, content: panel.render(context) }))
  const change = hero.change
  const edit = change?.kind === 'words' ? change : null
  const text = (
    <>
      {/* The renderer escapes every character of the title and makes only code spans. */}
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared title renderer, which escapes all text. */}
      <Tag className={cn('mt-2 font-semibold', size)} dangerouslySetInnerHTML={{ __html: renderTitle(hero.title) }} />
      {hero.reason && (
        <div data-text="why" className="mt-2">
          <Markdown text={hero.reason} ids={context.ids} />
        </div>
      )}
      {hero.body && (
        <div data-text="body" className="mt-3 border-t pt-3">
          <Markdown text={hero.body} ids={context.ids} />
        </div>
      )}
    </>
  )
  return (
    <section
      data-card={hero.id}
      data-hero={hero.id}
      data-pending={change?.kind}
      data-reading={edit?.reading}
      className={cn('relative rounded-md border bg-card p-4', markClasses(hero))}
    >
      <div data-slot="actions" className="absolute top-3 right-3 flex items-center gap-1.5">
        {actions.map((action) => (
          <div key={action.id} data-panel={action.id}>
            {action.content}
          </div>
        ))}
      </div>
      <div data-row="tags" className="flex flex-wrap items-center gap-1.5 pr-24">
        <Button data-copy-id={hero.id} title="Copy the id" className={cn(TAG, 'font-mono hover:bg-muted')}>
          {hero.id}
        </Button>
        <span data-tag="kind" className={TAG}>
          {hero.kind}
        </span>
        <span data-tag="status" className={TAG}>
          <KindIcon kind="card" status={hero.status} />
          {hero.status}
        </span>
        {hero.stale && (
          <span data-tag="stale" title="A card it depends on or refines changed after it was decided." className={cn(TAG, 'border-stale text-stale')}>
            stale
          </span>
        )}
        {hero.reviewing && (
          <span data-tag="under-review" title="A reviewer reads this card now." className={cn(TAG, 'border-stale text-stale')}>
            <span data-review-ring aria-hidden="true" className="size-3 animate-spin rounded-full border-2 border-stale border-t-transparent" />
            under review
          </span>
        )}
        {(hero.postponed || hero.paused) && (
          <span
            data-tag={hero.postponed ? 'postponed' : 'paused'}
            title="The work waits and the content still holds."
            className={cn(TAG, 'bg-muted')}
          >
            {hero.postponed ? 'postponed' : 'paused'}
          </span>
        )}
        {hero.proposed && (
          <span
            data-tag="proposed"
            title={change?.kind === 'removal' ? 'A removal waits for the person.' : 'A change waits for the person.'}
            className={cn(TAG, change?.kind === 'removal' ? 'border-stale text-stale' : 'border-proposed text-proposed')}
          >
            proposed
          </span>
        )}
        {hero.unchallenged && (
          <span data-tag="unchallenged" title="The author stated that no option was weighed." className={TAG}>
            no option weighed
          </span>
        )}
        {hero.who && (
          <span data-tag="who" className={TAG}>
            <WhoLabel who={hero.who} unchallenged={false} />
          </span>
        )}
      </div>
      {edit ? <PendingReadings edit={edit} before={text} heading={{ tag: Tag, size }} ids={context.ids} /> : text}
      {change?.kind === 'removal' && (
        <p data-text="removal" className="mt-3 text-stale">
          Accepting takes this card out of the map
          {change.reparent
            ? change.children > 0
              ? `, and moves its ${change.children} ${change.children === 1 ? 'child' : 'children'} up to its parent`
              : ''
            : change.cards > 1
              ? ` with ${change.cards - 1} more ${change.cards === 2 ? 'card' : 'cards'} below it`
              : ''}
          . A restore brings it back.
        </p>
      )}
      {inside.map((part) => (
        <div key={part.id} data-panel={part.id}>
          {part.content}
        </div>
      ))}
    </section>
  )
}
