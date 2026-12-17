import { Fragment } from 'react'

export interface Crumb {
  label: string
  /** The address a click opens. The open card, the last crumb, has none. */
  href?: string
}

const Slash = () => (
  <span aria-hidden="true" className="shrink-0 text-muted-foreground">
    /
  </span>
)

/** One segment: a link above the open card, plain bold text for the open card. */
function Segment({ crumb, last, wrap }: { crumb: Crumb; last: boolean; wrap?: boolean }) {
  const cut = wrap ? 'break-words' : 'min-w-0 truncate'
  return crumb.href && !last ? (
    <a className={`${cut} hover:text-foreground`} href={crumb.href} title={crumb.label}>
      {crumb.label}
    </a>
  ) : (
    <span aria-current={last ? 'page' : undefined} className={cut} title={crumb.label}>
      {crumb.label}
    </span>
  )
}

/**
 * The path from Home to the open card, one line high (#ui-crumbs). The open card is bold and does not click. The line never wraps: Home
 * and the last two segments always show, a third shows when the left pane is at least 700 pixels wide, an ellipsis stands for the hidden ancestors, and each
 * label is cut with an ellipsis. Hovering the line opens the full path as an overlay just under it, which the pointer can enter.
 */
export function Crumbs({ trail }: { trail: Crumb[] }) {
  const count = trail.length
  const last = count - 1
  return (
    <nav aria-label="Breadcrumbs" className="group relative flex h-full min-w-0 flex-1 items-center">
      <ol data-crumbs="line" className="m-0 flex min-w-0 list-none items-center gap-1.5 p-0 whitespace-nowrap">
        {trail.map((crumb, index) => {
          const third = index === count - 3 && index > 0
          if (index > 0 && index < count - 2 && !third) return null
          const open = index === last
          const tone = open ? 'font-semibold' : 'text-muted-foreground'
          return (
            <Fragment key={crumb.href ?? 'open'}>
              <li
                className={`${third ? 'hidden @[700px]:flex' : 'flex'} min-w-0 items-center gap-1.5 ${index === 0 ? 'shrink-0' : 'shrink'} ${tone}`}
              >
                {index > 0 && <Slash />}
                <Segment crumb={crumb} last={open} />
              </li>
              {index === 0 && count >= 4 && (
                // The ancestors between Home and the shown segments: a wide pane shows one more, so a path with no more than that has none to stand for.
                <li
                  data-crumbs="ellipsis"
                  title="Hidden ancestors"
                  className={`${count >= 5 ? 'flex' : 'flex @[700px]:hidden'} shrink-0 items-center gap-1.5 text-muted-foreground`}
                >
                  <Slash />
                  <span aria-hidden="true">…</span>
                </li>
              )}
            </Fragment>
          )
        })}
      </ol>
      {count > 2 && (
        <ol
          data-crumbs="overlay"
          aria-label="Full path"
          className="absolute top-full left-0 z-30 m-0 hidden w-full list-none flex-col gap-0.5 rounded-b-md border bg-background p-2 shadow-md group-focus-within:flex group-hover:flex"
        >
          {trail.map((crumb, index) => (
            <li
              key={crumb.href ?? 'open'}
              style={{ paddingLeft: `${index * 0.75}rem` }}
              className={`min-w-0 ${index === last ? 'font-semibold' : 'text-muted-foreground'}`}
            >
              <Segment crumb={crumb} last={index === last} wrap />
            </li>
          ))}
        </ol>
      )}
    </nav>
  )
}
