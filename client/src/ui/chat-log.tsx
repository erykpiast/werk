import {
  type Block,
  callInProgress,
  callSeconds,
  imageAddress,
  offeredReplies,
  runLine,
  type Thread,
  type ThreadTurn,
  type ToolCall,
  waitsForReply,
} from '@werk/headless'
import { Button } from '../components/ui/button.tsx'
import { Markdown } from './markdown.tsx'

/** The starter messages of an empty conversation (#chat-pane-empty). */
export const STARTERS = ['Explain this card', 'Find gaps under this card', 'Propose the next decision'] as const

const json = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2))

/** The words that end a turn: its duration and cost, or what went wrong (#chat-stream). */
export function endLine(end: NonNullable<ThreadTurn['end']>): string {
  const parts = [
    end.durationMs === null ? undefined : `${Math.round(end.durationMs / 1000)}s`,
    end.costUsd === null ? undefined : `$${end.costUsd.toFixed(2)}`,
  ].filter((part) => part !== undefined)
  if (!end.ok) return [end.error ?? 'the turn ended with an error', ...parts].join(' · ')
  return parts.length === 0 ? 'done' : parts.join(' · ')
}

function ToolRun({ calls, now, live }: { calls: ToolCall[]; now: number; live: ToolCall | undefined }) {
  const line = runLine(calls)
  const seconds = live ? callSeconds(live, now) : null
  return (
    <details data-run="" className="group rounded-md border text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1 text-muted-foreground marker:hidden hover:text-foreground">
        <span aria-hidden className="transition-transform group-open:rotate-90">
          ▸
        </span>
        <span data-run-line="" className="min-w-0 flex-1 truncate">
          {line.call}
        </span>
        <span className="shrink-0">· {line.count}</span>
        {seconds !== null && (
          <span data-timer="" className="shrink-0 tabular-nums text-foreground">
            · {seconds}s
          </span>
        )}
      </summary>
      <ul className="space-y-1.5 border-t px-2 py-1.5">
        {calls.map((call) => {
          const took = callSeconds(call, now)
          return (
            <li key={call.id} data-call="" className="min-w-0">
              <p className="flex gap-1.5">
                <span className="min-w-0 flex-1 truncate font-medium">{runLine([call]).call}</span>
                {call.endedAt !== undefined && took !== null && <span className="shrink-0 tabular-nums text-muted-foreground">{took}s</span>}
              </p>
              <pre className="mt-0.5 max-h-40 overflow-auto rounded-sm bg-muted p-1.5 break-words whitespace-pre-wrap">{json(call.input)}</pre>
              {call.output !== undefined && (
                <pre className="mt-0.5 max-h-40 overflow-auto rounded-sm bg-muted p-1.5 break-words whitespace-pre-wrap">{call.output}</pre>
              )}
            </li>
          )
        })}
      </ul>
    </details>
  )
}

function Part({ block, ids, now, live }: { block: Block; ids: ReadonlySet<string>; now: number; live: ToolCall | undefined }) {
  if (block.type === 'tools') return <ToolRun calls={block.calls} now={now} live={live && block.calls.includes(live) ? live : undefined} />
  return (
    <div data-part={block.done ? 'text' : 'streaming'}>
      <Markdown text={block.text} ids={ids} />
    </div>
  )
}

function Turn({
  thread,
  turn,
  ids,
  now,
  onReply,
}: {
  thread: Thread
  turn: ThreadTurn
  ids: ReadonlySet<string>
  now: number
  onReply: (reply: string) => void
}) {
  const live = callInProgress(turn)
  const replies = offeredReplies(thread, turn)
  return (
    <section data-turn={turn.turn} className="space-y-2">
      {turn.message !== null && (
        <div data-role="message" className="ml-6 rounded-md bg-muted px-2.5 py-1.5 break-words">
          <Markdown text={turn.message} ids={ids} />
          {turn.images.length > 0 && (
            <div data-slot="message-images" className="mt-1.5 flex flex-wrap gap-2">
              {turn.images.map((image) => (
                <figure key={image.token} data-image={image.token} className="m-0 min-w-0">
                  <img src={imageAddress(image.name)} alt={image.token} className="max-h-32 max-w-full rounded border" />
                  <figcaption className="font-mono text-xs text-muted-foreground">{image.token}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      )}
      {waitsForReply(thread, turn) && (
        <p data-waiting="" className="ml-6 text-xs text-muted-foreground">
          ○ waits for the reply above
        </p>
      )}
      {turn.blocks.map((block) => (
        <Part key={block.id} block={block} ids={ids} now={now} live={live} />
      ))}
      {replies.length > 0 && (
        <div data-next-replies="" className="flex flex-wrap gap-1.5">
          {replies.map((reply) => (
            <Button key={reply} variant="outline" size="sm" data-next-reply="" className="max-w-full" onClick={() => onReply(reply)}>
              <span className="truncate">{reply}</span>
            </Button>
          ))}
        </div>
      )}
      {turn.end !== null && (
        <p data-turn-end="" data-ok={turn.end.ok} className={turn.end.ok ? 'text-xs text-muted-foreground' : 'text-xs text-status-open'}>
          {endLine(turn.end)}
        </p>
      )}
    </section>
  )
}

/** The placeholder of a conversation that is being read: the shape of a message and a reply, not a blank (#how-ui-states). */
function Loading() {
  return (
    <div data-state="loading" role="status" aria-busy="true" aria-label="Reading the conversation" className="space-y-3">
      <div className="ml-6 h-8 animate-pulse rounded-md bg-muted" />
      <div className="h-4 w-4/5 animate-pulse rounded-md bg-muted" />
      <div className="h-4 w-3/5 animate-pulse rounded-md bg-muted" />
    </div>
  )
}

export interface ChatLogProps {
  thread: Thread
  /** The ids that the map can open, from the header index, so a reference links only to a card that opens (#chat-render-in-page). */
  ids: ReadonlySet<string>
  /** The time in milliseconds, which moves the timers of a turn that runs. */
  now: number
  /** Why the conversation could not be read, or null. */
  failed: string | null
  onRetry: () => void
  /** A click on a starter fills the composer. */
  onStarter: (text: string) => void
  /** A click on an offered reply sends it as a message (#chat-next-button). */
  onReply: (reply: string) => void
}

/** The chat log: the turns in order, or the state that stands for them: loading, empty, or failed (#chat-pane-empty, #how-ui-states). */
export function ChatLog({ thread, ids, now, failed, onRetry, onStarter, onReply }: ChatLogProps) {
  if (failed !== null && thread.turns.length === 0) {
    return (
      <div data-state="failed" role="alert" className="space-y-2">
        <p className="font-medium text-status-open">The conversation could not be read</p>
        <p className="text-muted-foreground">{failed}</p>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    )
  }
  if (!thread.loaded) return <Loading />
  if (thread.turns.length === 0) {
    return (
      <div data-state="empty" className="space-y-3 pt-6 text-center">
        <p className="font-medium">Talk to the agent about this card</p>
        <p className="text-muted-foreground">It reads the map and writes what you settle.</p>
        <div className="flex flex-wrap justify-center gap-1.5">
          {STARTERS.map((starter) => (
            <Button key={starter} variant="outline" size="sm" onClick={() => onStarter(starter)}>
              {starter}
            </Button>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div data-state="turns" className="space-y-4">
      {thread.turns.map((turn) => (
        <Turn key={turn.turn} thread={thread} turn={turn} ids={ids} now={now} onReply={onReply} />
      ))}
    </div>
  )
}
