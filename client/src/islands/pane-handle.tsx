import { CHAT_WIDTH_KEY, chatWidthAfterDrag, clampChatWidth, MIN_CHAT_WIDTH, storedChatWidth } from '@werk/headless'
import { useEffect, useRef, useState } from 'react'

const STEP = 16

/** The width of the frame that holds both panes. */
const frameWidth = () => document.querySelector('[data-frame]')?.clientWidth || window.innerWidth

/** The drag handle on the border between the panes. A drag moves the border within the minimum widths, and the chat width is kept (#ui-layout-resize). */
export function PaneHandle({ initialWidth }: { initialWidth: number }) {
  const [width, setWidth] = useState(initialWidth)
  const drag = useRef<{ startWidth: number; startX: number } | null>(null)

  const apply = (next: number) => {
    const clamped = clampChatWidth(next, frameWidth())
    document.documentElement.style.setProperty('--chat-width', `${clamped}px`)
    setWidth(clamped)
    return clamped
  }
  const keep = (value: number) => {
    try {
      localStorage.setItem(CHAT_WIDTH_KEY, String(value))
    } catch {
      // A browser that refuses storage still resizes; it only forgets the width.
    }
  }

  useEffect(() => {
    const stored = storedChatWidth(localStorage.getItem(CHAT_WIDTH_KEY))
    setWidth(clampChatWidth(stored, frameWidth()))
    // The window can shrink after the width was chosen: the left pane keeps its minimum.
    const onResize = () => setWidth(clampChatWidth(storedChatWidth(localStorage.getItem(CHAT_WIDTH_KEY)), frameWidth()))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    // biome-ignore lint/a11y/useSemanticElements: a window splitter is focusable and takes the arrow keys, which an hr is not.
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the chat pane"
      aria-valuemin={MIN_CHAT_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      data-handle=""
      className="relative z-20 -mx-0.5 w-1 shrink-0 cursor-col-resize touch-none bg-transparent hover:bg-border focus-visible:bg-ring focus-visible:outline-none"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { startWidth: width, startX: event.clientX }
      }}
      onPointerMove={(event) => {
        if (drag.current) apply(chatWidthAfterDrag({ ...drag.current, x: event.clientX, total: frameWidth() }))
      }}
      onPointerUp={(event) => {
        if (!drag.current) return
        const { startWidth, startX } = drag.current
        drag.current = null
        keep(apply(chatWidthAfterDrag({ startWidth, startX, x: event.clientX, total: frameWidth() })))
      }}
      onKeyDown={(event) => {
        const direction = event.key === 'ArrowLeft' ? 1 : event.key === 'ArrowRight' ? -1 : 0
        if (direction === 0) return
        event.preventDefault()
        keep(apply(width + direction * STEP))
      }}
    />
  )
}
