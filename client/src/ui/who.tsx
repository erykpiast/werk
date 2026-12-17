import type { Who } from '@werk/map'

const WORDS: Record<Who, string> = { you: 'you decide', me: 'I decide', prototype: 'build it first' }

/** The who label: "you decide", "I decide" or "build it first". The unchallenged mark is a hollow ring beside it (#ui-marks). */
export function WhoLabel({ who, unchallenged }: { who: Who | null; unchallenged: boolean }) {
  if (who === null && !unchallenged) return null
  return (
    <span data-who={who ?? ''} className="inline-flex items-center gap-1 whitespace-nowrap">
      {who && WORDS[who]}
      {unchallenged && (
        <span
          role="img"
          aria-label="no option weighed"
          data-mark="unchallenged"
          title="no option weighed"
          className="inline-block size-2 shrink-0 rounded-full border border-muted-foreground"
        />
      )}
    </span>
  )
}
