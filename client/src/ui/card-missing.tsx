import { addressOf } from '@werk/headless'
import type { MissingCard } from '@werk/map'
import { renderTitle } from '@werk/markdown'
import { cn } from '../lib/cn.ts'
import { TAG } from './hero.tsx'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A log timestamp as a day, such as "3 Nov 2026". Text that is not a date is shown as it is. */
export function dayOf(at: string): string {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(at) ?? []
  const name = MONTHS[Number(month) - 1]
  return name ? `${Number(day)} ${name} ${year}` : at
}

const Title = ({ text }: { text: string }) => (
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared title renderer, which escapes all text.
  <span dangerouslySetInnerHTML={{ __html: renderTitle(text) }} />
)

/**
 * The page of an address that names no card the map holds (#ui-card-page-notfound). A removed card shows its last title greyed and struck through,
 * the removal date and a hint that a restore puts it back. An unknown id shows the id and the cards with the nearest ids as links.
 */
export function CardMissing({ missing, view }: { missing: MissingCard; view: string }) {
  if (missing.kind === 'removed') {
    return (
      <div data-page="card-missing" data-missing="removed" className="p-3">
        <section className="rounded-md border bg-card p-4">
          <div data-row="tags" className="flex flex-wrap items-center gap-1.5">
            <span data-tag="id" className={cn(TAG, 'font-mono')}>
              {missing.id}
            </span>
          </div>
          <h1 data-text="title" className="mt-2 text-xl font-semibold text-muted-foreground line-through">
            <Title text={missing.title} />
          </h1>
          <p data-text="removed" className="mt-2 font-medium">
            Removed from the map
            {missing.at && (
              <>
                , <time dateTime={missing.at}>{dayOf(missing.at)}</time>
              </>
            )}
          </p>
          <p data-text="restore-hint" className="mt-1 text-muted-foreground">
            A restore puts the card back, with the cards that went out with it.
          </p>
        </section>
      </div>
    )
  }
  return (
    <div data-page="card-missing" data-missing="unknown" className="p-3">
      <section className="rounded-md border bg-card p-4">
        <h1 data-text="title" className="text-xl font-semibold">
          {`No card #${missing.id}`}
        </h1>
        {missing.nearest.length > 0 ? (
          <div data-section="nearest" className="mt-3">
            <h2 className="mb-1 text-sm font-semibold">Nearest ids</h2>
            <ul className="flex flex-col gap-1.5">
              {missing.nearest.map((node) => (
                <li key={node.id} data-nearest={node.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <a href={addressOf(view, node.id)} className="font-mono text-xs underline underline-offset-2">
                    {`#${node.id}`}
                  </a>
                  <span className="min-w-0 truncate">
                    <Title text={node.title} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="mt-2 text-muted-foreground">The map holds no card to suggest.</p>
        )}
      </section>
    </div>
  )
}
