import { type FillBand, fillBand, fillFraction } from '@werk/wire'
import { useCallback, useState } from 'react'
import { Button } from '../components/ui/button.tsx'
import { Popover } from '../components/ui/popover.tsx'

const BAND_COLOUR: Record<FillBand, string> = { blue: 'text-proposed', yellow: 'text-status-open', red: 'text-status-stale' }

/** The share of the window in use, rounded to a whole percent. */
export const percentText = (fraction: number): string => `${Math.round(fraction * 100)}%`

const RADIUS = 5
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export interface ContextPieProps {
  fill: number
  window: number
  /** A clear is refused while a turn is open, so the pane disables it for that span (#chat-model). */
  disabled?: boolean
  onClear: () => void
}

/** The pie of the context in use over the window. A click opens a popover with the percentage and Clear context (#chat-context-pie). */
export function ContextPie({ fill, window, disabled = false, onClear }: ContextPieProps) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const fraction = fillFraction(fill, window)
  const band = fillBand(fraction)
  return (
    <Popover
      open={open}
      onClose={close}
      trigger={
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Context ${percentText(fraction)} full`}
          aria-expanded={open}
          data-slot="context-pie"
          data-band={band}
          className={`size-5 ${BAND_COLOUR[band]}`}
          onClick={() => setOpen((now) => !now)}
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 -rotate-90">
            <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
            {/* The arc is a circle of half the radius whose stroke is as wide as the radius, so it draws a filled wedge. */}
            <circle
              cx="8"
              cy="8"
              r={RADIUS}
              fill="none"
              stroke="currentColor"
              strokeWidth={RADIUS * 2}
              strokeDasharray={`${fraction * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
              data-slot="context-pie-fill"
            />
          </svg>
        </Button>
      }
    >
      <div data-slot="context-popover" className="flex flex-col gap-1 p-1">
        <span data-slot="context-percent" className="text-center text-sm font-medium">
          {percentText(fraction)}
        </span>
        <span className="text-center text-muted-foreground">of the context window</span>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => {
            setOpen(false)
            onClear()
          }}
        >
          Clear context
        </Button>
      </div>
    </Popover>
  )
}
