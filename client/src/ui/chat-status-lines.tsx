import { firstLine } from '@werk/headless'
import { Button } from '../components/ui/button.tsx'

/** The red line of a dead conversation: the first line of the error, and a button that copies the whole error (#chat-pane-dead). */
export function DeadLine({ error, onCopy }: { error: string; onCopy: () => void }) {
  return (
    <div data-dead-line="" role="alert" className="flex items-center gap-2 border-t px-3 py-1.5 text-xs text-status-stale">
      <span aria-hidden="true">✕</span>
      <span className="min-w-0 flex-1 truncate" title={firstLine(error)}>
        The agent stopped: {firstLine(error)}
      </span>
      <Button size="sm" variant="outline" onClick={onCopy}>
        Copy error
      </Button>
    </div>
  )
}

/** The line pinned under the chat log while a background task runs (#chat-background-agents). */
export function BackgroundLine({ count }: { count: number }) {
  return (
    <div data-background-line="" role="status" className="flex items-center gap-1.5 border-t px-3 py-1.5 text-xs text-muted-foreground">
      <span aria-hidden="true" className="size-2 shrink-0 animate-pulse rounded-full bg-status-decided" />
      <span className="min-w-0 truncate">
        Background work runs · {count} {count === 1 ? 'task' : 'tasks'}
      </span>
    </div>
  )
}
