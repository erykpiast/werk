import { type ReactNode, useEffect, useRef } from 'react'
import { cn } from '../../lib/cn.ts'

export interface PopoverProps {
  open: boolean
  onClose: () => void
  /** The control that opens the popover. It stays in the flow. */
  trigger: ReactNode
  children: ReactNode
  className?: string
}

/** A panel that opens above its trigger. A press outside it, or Escape, closes it. */
function Popover({ open, onClose, trigger, children, className }: PopoverProps) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (host.current && !host.current.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])
  return (
    <div ref={host} data-slot="popover" className="relative">
      {trigger}
      {open && (
        <div
          data-slot="popover-content"
          className={cn(
            'absolute right-0 bottom-full z-20 mb-1 min-w-32 rounded-md border bg-background p-1 text-xs text-foreground shadow-md',
            className,
          )}
        >
          {children}
        </div>
      )}
    </div>
  )
}

export { Popover }
