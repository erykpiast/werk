export interface Crumb {
  label: string
  /** The address a click opens. The open card, the last crumb, has none. */
  href?: string
}

/** The path from Home to the open card, one line high (#ui-crumbs). The open card is bold and does not click. Each label is cut with an ellipsis and shows its full text on hover. */
export function Crumbs({ trail }: { trail: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumbs" className="min-w-0">
      <ol className="m-0 flex min-w-0 list-none items-center gap-1.5 p-0 whitespace-nowrap">
        {trail.map((crumb, index) => {
          const last = index === trail.length - 1
          const key = `${index}:${crumb.label}`
          return (
            <li
              key={key}
              className={`flex min-w-0 items-center gap-1.5 ${index === 0 ? 'shrink-0' : 'shrink'} ${last ? 'font-semibold' : 'text-muted-foreground'}`}
            >
              {index > 0 && (
                <span aria-hidden="true" className="shrink-0 text-muted-foreground">
                  /
                </span>
              )}
              {crumb.href && !last ? (
                <a className="min-w-0 truncate hover:text-foreground" href={crumb.href} title={crumb.label}>
                  {crumb.label}
                </a>
              ) : (
                <span aria-current={last ? 'page' : undefined} className="min-w-0 truncate" title={crumb.label}>
                  {crumb.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
