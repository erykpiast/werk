import type { CardStatus } from '@werk/map'

const ROLE: Record<CardStatus, string> = {
  open: 'text-status-open',
  proto: 'text-status-proto',
  decided: 'text-status-decided',
}

/** The icon before a card's title: an amber ring for open, a violet half disc for proto, a green disc with a check for decided (#ui-marks). */
export function StatusIcon({ status }: { status: CardStatus }) {
  return (
    <svg
      viewBox="0 0 14 14"
      width="14"
      height="14"
      role="img"
      aria-label={status}
      data-status={status}
      className={`shrink-0 ${ROLE[status]}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      {status === 'open' && <circle cx="7" cy="7" r="5.5" />}
      {status === 'proto' && (
        <>
          <circle cx="7" cy="7" r="5.5" />
          <path d="M7 3a4 4 0 0 1 0 8z" fill="currentColor" stroke="none" />
        </>
      )}
      {status === 'decided' && (
        <>
          <circle cx="7" cy="7" r="6.25" fill="currentColor" stroke="none" />
          <path d="M4.2 7.2l2 2 3.6-4" className="stroke-background" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  )
}
