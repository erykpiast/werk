import { addressOf } from '@werk/headless'
import type { IndexNode } from '@werk/map'
import { renderTitle } from '@werk/markdown'
import { Skeleton } from '../components/ui/skeleton.tsx'
import { cn } from '../lib/cn.ts'
import type { Crumb } from './crumbs.tsx'
import { headingFor, TAG } from './hero.tsx'
import { KindIcon } from './kind-icon.tsx'

/** The nodes from the top card down to the card, read from the header index. A card that the index lacks has no known path. */
function lineOf(nodes: readonly IndexNode[], id: string): IndexNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const line: IndexNode[] = []
  for (let at = byId.get(id); at && !line.includes(at); at = at.parent === null ? undefined : byId.get(at.parent)) line.unshift(at)
  return line
}

/** The crumbs of a card that is still being read: Home, each ancestor as a link, and the card as the open segment (#ui-crumbs). */
export function loadingTrail(nodes: readonly IndexNode[], id: string, view: string): Crumb[] {
  const line = lineOf(nodes, id)
  const open = line.at(-1)
  return [
    { label: 'Home', href: addressOf(view) },
    ...line.slice(0, -1).map((node) => ({ label: node.title, href: addressOf(view, node.id) })),
    { label: open?.title ?? id },
  ]
}

/** How many cards sit above this one, as the hero counts them, so the loading title has the size that the loaded title will have. */
export const depthOf = (nodes: readonly IndexNode[], id: string) => Math.max(lineOf(nodes, id).length - 1, 0)

/**
 * The page of a card whose read has not answered: the title row from the header index at once, and grey shimmering blocks in the places
 * of the why, the body and the neighbour lists (#ui-card-page-loading). The boxes keep the hero's classes, so nothing moves when the text arrives.
 */
export function CardLoading({ id, nodes }: { id: string; nodes: readonly IndexNode[] }) {
  const node = nodes.find((each) => each.id === id)
  const { Tag, size } = headingFor(depthOf(nodes, id))
  return (
    <div data-page="card" data-state="loading" aria-busy="true" className="p-3">
      <section data-loading-card={id} className="relative rounded-md border bg-card p-4">
        <div data-row="tags" className="flex flex-wrap items-center gap-1.5 pr-24">
          <span data-tag="id" className={cn(TAG, 'h-7 bg-primary px-1.5 font-mono text-primary-foreground')}>
            {id}
          </span>
          {node && (
            <>
              <span data-tag="kind" className={TAG}>
                {node.kind}
              </span>
              <span data-tag="status" className={TAG}>
                <KindIcon kind={node.kind} status={node.status} />
                {node.status}
              </span>
            </>
          )}
        </div>
        {/* The renderer escapes every character of the title and makes only code spans. */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the HTML comes from the shared title renderer, which escapes all text. */}
        <Tag className={cn('mt-2 font-semibold', size)} dangerouslySetInnerHTML={{ __html: renderTitle(node?.title ?? id) }} />
        <div data-skeleton="why" className="mt-2 flex flex-col gap-1.5">
          <Skeleton className="h-3.5 w-11/12" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
        <div data-skeleton="body" className="mt-3 flex flex-col gap-1.5 border-t pt-3">
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-5/6" />
          <Skeleton className="h-3.5 w-3/4" />
        </div>
      </section>
      <div data-skeleton="neighbours" className="mt-4 flex flex-col gap-1.5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  )
}
