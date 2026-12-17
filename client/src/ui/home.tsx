import type { IndexNode } from '@werk/map'
import { CardColumn } from './card-column.tsx'

/** The home: the requirements card and the build-rules card in two equal columns (#ui-home). */
export function Home({ what, how, ids, view }: { what: IndexNode | undefined; how: IndexNode | undefined; ids: ReadonlySet<string>; view: string }) {
  return (
    <div data-page="home" className="grid grid-cols-2 items-start gap-3 p-3">
      <CardColumn node={what} ids={ids} view={view} />
      <CardColumn node={how} ids={ids} view={view} />
    </div>
  )
}
