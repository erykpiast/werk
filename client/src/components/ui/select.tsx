import { useCallback, useState } from 'react'
import { cn } from '../../lib/cn.ts'
import { Button } from './button.tsx'
import { Popover } from './popover.tsx'

export interface SelectOption {
  value: string
  /** The full words of the option in the list. */
  label: string
  /** The words on the trigger when it has little room. */
  short?: string
}

export interface SelectProps {
  value: string
  options: readonly SelectOption[]
  onChange: (value: string) => void
  /** The name of the control, for the person who cannot see it. */
  label: string
  disabled?: boolean
  className?: string
}

/** A choice of one value: a button that shows the chosen one and opens a list above it. */
function Select({ value, options, onChange, label, disabled = false, className }: SelectProps) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const chosen = options.find((option) => option.value === value)
  return (
    <Popover
      open={open && !disabled}
      onClose={close}
      trigger={
        <Button
          variant="ghost"
          size="sm"
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={open && !disabled}
          disabled={disabled}
          title={chosen?.label}
          data-slot="select-trigger"
          className={cn('max-w-full gap-1 px-1.5 text-xs text-muted-foreground', className)}
          onClick={() => setOpen((now) => !now)}
        >
          <span className="truncate">{chosen?.short ?? chosen?.label ?? value}</span>
          <span aria-hidden="true">▾</span>
        </Button>
      }
    >
      <div role="listbox" aria-label={label} className="flex flex-col">
        {options.map((option) => (
          <Button
            key={option.value}
            variant="ghost"
            size="sm"
            role="option"
            aria-selected={option.value === value}
            className={cn('justify-start text-xs', option.value === value && 'bg-muted')}
            onClick={() => {
              setOpen(false)
              if (option.value !== value) onChange(option.value)
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </Popover>
  )
}

export { Select }
