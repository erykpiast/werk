import type { NodeKind } from '@werk/map'
import type { CardStatus } from '@werk/map'
import { StatusIcon } from './status-icon.tsx'

/** The icon before a title: the status icon of a card, and an icon of its own kind for an option, a source or an excerpt (#ui-marks). */
export function KindIcon({ kind, status }: { kind: NodeKind; status: CardStatus }) {
  if (kind === 'card') return <StatusIcon status={status} />
  return (
    <svg
      viewBox="0 0 14 14"
      width="14"
      height="14"
      role="img"
      aria-label={kind}
      data-kind={kind}
      className="shrink-0 text-muted-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      {kind === 'option' ? (
        <path d="M7 1.5L12.5 7L7 12.5L1.5 7z" strokeDasharray="2.5 1.5" />
      ) : (
        <>
          <rect x="2.5" y="1.5" width="9" height="11" rx="1.5" />
          <path d="M5 5h4M5 8h4" strokeLinecap="round" />
        </>
      )}
    </svg>
  )
}
