import { runningTurn, type Thread, turnSeconds } from '@werk/headless'
import { useState } from 'react'
import { Button } from '../components/ui/button.tsx'
import { endLine } from './chat-log.tsx'

/** The tokens of a turn, as the header row shows them: 840, then 2.1k. */
export function tokenText(tokens: number): string {
  return tokens < 1000 ? `${tokens}` : `${(tokens / 1000).toFixed(1)}k`
}

function StopIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 10 10" className="size-2.5 fill-current">
      <rect width="10" height="10" rx="1.5" />
    </svg>
  )
}

export interface ChatHeaderProps {
  thread: Thread
  now: number
  onStop: () => void
  /** A question is open: the dot stops pulsing and turns amber (#chat-pane-waiting). */
  waiting?: boolean
  /** The conversation is dead: the mark sits beside the turn state (#v0-onechat). */
  dead?: boolean
  /** The count of background tasks that run. Above zero, the conversation reads as running with no turn open (#chat-background-agents). */
  background?: number
}

/** The chat header row: the turn state, then the slots of the context and the model. The pulse is the stop control while a turn runs (#chat-pane-layout, #chat-stop-hover). */
export function ChatHeader({ thread, now, onStop, waiting = false, dead = false, background = 0 }: ChatHeaderProps) {
  const [over, setOver] = useState(false)
  const [focused, setFocused] = useState(false)
  const running = runningTurn(thread)
  const last = thread.turns.findLast((turn) => turn.end !== null)

  let text = 'idle'
  if (waiting) text = running ? `waits for you · ${turnSeconds(running, now)}s` : 'waits for you'
  else if (running) {
    const state = running.status?.state ?? 'thinking'
    text = [state, `${turnSeconds(running, now)}s`, `${tokenText(running.status?.tokens ?? 0)} tokens`].join(' · ')
  } else if (background > 0) text = 'background work runs'
  else if (last?.end) text = endLine(last.end)
  const state = waiting ? 'waiting' : running || background > 0 ? 'running' : 'idle'

  return (
    <div data-slot="chat-header" className="flex h-9 shrink-0 items-center gap-2 border-t px-3 text-xs text-muted-foreground">
      {/* The pointer over the dot or over the state text turns the dot into the stop icon. */}
      <div
        data-turn-state={state}
        className="flex min-w-0 flex-1 items-center gap-1.5"
        onPointerEnter={() => setOver(true)}
        onPointerLeave={() => setOver(false)}
      >
        {running ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Stop the turn"
            data-icon={over || focused ? 'stop' : 'dot'}
            onClick={onStop}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            className="size-5 text-foreground"
          >
            {over || focused ? (
              <StopIcon />
            ) : waiting ? (
              <span data-pulse="still" className="size-2 rounded-full bg-status-open" />
            ) : (
              <span data-pulse="" className="size-2 animate-pulse rounded-full bg-status-decided" />
            )}
          </Button>
        ) : (
          // No turn is open, so there is nothing to stop: a question or a background task alone gives a plain dot.
          <span data-pulse={waiting || background === 0 ? 'still' : ''} aria-hidden="true" className="flex size-5 items-center justify-center">
            <span
              className={
                waiting
                  ? 'size-2 rounded-full bg-status-open'
                  : background > 0
                    ? 'size-2 animate-pulse rounded-full bg-status-decided'
                    : 'size-2 rounded-full bg-border'
              }
            />
          </span>
        )}
        <span data-turn-text="" className="min-w-0 truncate">
          {text}
        </span>
        {dead && (
          <span data-dead="" className="shrink-0 rounded-sm border border-status-stale px-1 text-status-stale">
            dead
          </span>
        )}
      </div>
      <div data-slot="context" className="shrink-0" />
      <div data-slot="model" className="shrink-0" />
    </div>
  )
}
