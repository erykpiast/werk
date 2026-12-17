import type { IndexNode } from '@werk/map'
import { addressOf } from '@werk/headless'
import { Markdown } from './markdown.tsx'
import { StatusIcon } from './status-icon.tsx'

/** One card of the home as a column: its title, then its why. With no card the column is an empty box. */
export function CardColumn({ node, ids, view }: { node: IndexNode | undefined; ids: ReadonlySet<string>; view: string }) {
  if (!node) return <section data-column="empty" className="min-h-24 min-w-0 rounded-md border border-dashed bg-card" />
  return (
    <section data-card={node.id} className="min-w-0 rounded-md border bg-card p-3">
      <h2 className="flex min-w-0 items-center gap-1.5 text-base font-semibold" title={node.title}>
        <StatusIcon status={node.status} />
        <a className="truncate" href={addressOf(view, node.id)}>
          {node.title}
        </a>
      </h2>
      {node.reason && (
        <div className="mt-2 text-muted-foreground">
          <Markdown text={node.reason} ids={ids} />
        </div>
      )}
    </section>
  )
}
