import { addressOf } from '@werk/headless'
import type { TileView } from '@werk/map'
import { renderInlineMarkdown, renderTitle } from '@werk/markdown'
import { cn } from '../lib/cn.ts'
import { AcceptButton } from './map-actions.tsx'
import { KindIcon } from './kind-icon.tsx'
import { WhoLabel } from './who.tsx'

/** The classes that mark a card the same way wherever it is drawn: the red tint of a stale card, the stripes of a postponed or paused one, the blue of a proposed one (#ui-marks). */
export const markClasses = (card: Pick<TileView, 'stale' | 'postponed' | 'paused' | 'ghost' | 'pending'>) =>
  cn(
    card.stale && 'border-stale/40 bg-stale/10',
    (card.postponed || card.paused) && 'mark-stripes',
    card.ghost && 'border-proposed bg-proposed/10',
    // An edit has a blue border only. A removal takes the stale colours, because its accept takes the card out (#align-diff-look).
    card.pending === 'words' && 'border-proposed',
    card.pending === 'removal' && 'border-stale bg-stale/10',
  )

/**
 * One card as a tile: one link to the card, so nothing inside it links (#ui-subcards). A proposed card has no page, so its ✓ sits in the corner of its tile,
 * beside the link and not inside it (#ui-accept-btn).
 */
export function Tile({ tile, ids, view }: { tile: TileView; ids: ReadonlySet<string>; view: string }) {
  const link = <TileLink tile={tile} ids={ids} view={view} />
  if (!tile.ghost) return link
  return (
    <div data-tile-wrap={tile.id} className="relative min-w-0">
      {link}
      <div className="absolute top-2 right-2">
        <AcceptButton id={tile.id} />
      </div>
    </div>
  )
}

function TileLink({ tile, ids, view }: { tile: TileView; ids: ReadonlySet<string>; view: string }) {
  return (
    <a
      href={addressOf(view, tile.id)}
      data-tile={tile.id}
      data-ghost={tile.ghost ? '' : undefined}
      data-pending={tile.pending ?? undefined}
      data-stale={tile.stale ? '' : undefined}
      data-postponed={tile.postponed || tile.paused ? '' : undefined}
      className={cn('flex min-w-0 flex-col gap-1 rounded-md border bg-card p-2.5 hover:border-ring', tile.ghost && 'h-full pr-10', markClasses(tile))}
    >
      <span className="flex min-w-0 items-center gap-1.5 font-medium">
        <KindIcon kind={tile.kind} status={tile.status} />
        {/* The renderer escapes every character of the title and makes only code spans. */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared title renderer, which escapes all text. */}
        <span className="min-w-0 truncate" dangerouslySetInnerHTML={{ __html: renderTitle(tile.title) }} />
        {(tile.ghost || tile.pending) && (
          <span
            data-tag="proposed"
            className={cn(
              'shrink-0 rounded-sm border px-1 text-xs',
              tile.pending === 'removal' ? 'border-stale text-stale' : 'border-proposed text-proposed',
            )}
          >
            proposed
          </span>
        )}
      </span>
      {tile.reason && (
        // biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared Markdown renderer, which escapes all text.
        <span className="line-clamp-2 text-muted-foreground" dangerouslySetInnerHTML={{ __html: renderInlineMarkdown(tile.reason, ids) }} />
      )}
      <span data-row="meta" className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
        <span className="font-mono">{tile.id}</span>
        <span title="cards below this one">{tile.below} below</span>
        <span title="excerpts and sources cited">{tile.evidence} evidence</span>
        <WhoLabel who={tile.who} unchallenged={tile.unchallenged} />
        {(tile.postponed || tile.paused) && (
          <span data-tag="paused" title="The work waits and the content still holds." className="rounded-sm bg-muted px-1">
            {tile.postponed ? 'postponed' : 'paused'}
          </span>
        )}
      </span>
    </a>
  )
}
