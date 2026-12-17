import type { IndexNode } from '@werk/wire'

const STATUS_ROLE = { open: 'text-status-open', proto: 'text-status-proto', decided: 'text-status-decided' } as const
const KIND_ROLE = { option: 'text-kind-option', source: 'text-kind-source', excerpt: 'text-kind-excerpt' } as const

/** The colour role and the word of a node's dot: stale is red, postponed is split, a card shows its status, and any other kind shows its kind. */
function look(node: Pick<IndexNode, 'kind' | 'status' | 'stale' | 'postponed'>): { role: string; label: string; split: boolean } {
  if (node.kind !== 'card') return { role: KIND_ROLE[node.kind], label: node.kind, split: false }
  if (node.stale) return { role: 'text-status-stale', label: 'stale', split: false }
  if (node.postponed) return { role: STATUS_ROLE[node.status], label: 'postponed', split: true }
  return { role: STATUS_ROLE[node.status], label: node.status, split: false }
}

/** A small filled dot for a node in a list: the status colour, red when stale, split diagonally with grey when postponed, and the kind colour for an option, a source or an excerpt (#ui-search). */
export function NodeDot({ node }: { node: Pick<IndexNode, 'kind' | 'status' | 'stale' | 'postponed'> }) {
  const { role, label, split } = look(node)
  return (
    <svg viewBox="0 0 14 14" width="10" height="10" role="img" aria-label={label} data-dot={label} className={`shrink-0 ${role}`}>
      {split ? (
        <>
          <circle cx="7" cy="7" r="6" className="fill-muted-foreground" />
          <path d="M2.76 2.76A6 6 0 0 1 11.24 11.24Z" fill="currentColor" />
        </>
      ) : (
        <circle cx="7" cy="7" r="6" fill="currentColor" />
      )}
    </svg>
  )
}
