import type * as React from 'react'
import { cn } from '../../lib/cn.ts'

const VARIANTS = {
  default: 'bg-primary text-primary-foreground hover:bg-primary/90',
  ghost: 'hover:bg-muted',
  outline: 'border bg-background hover:bg-muted',
} as const

const SIZES = {
  default: 'h-7 px-3',
  sm: 'h-6 px-2 text-xs',
  icon: 'size-6',
} as const

export interface ButtonProps extends React.ComponentProps<'button'> {
  variant?: keyof typeof VARIANTS
  size?: keyof typeof SIZES
}

function Button({ className, variant = 'default', size = 'default', type = 'button', ...props }: ButtonProps) {
  return (
    <button
      data-slot="button"
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md text-sm font-medium whitespace-nowrap',
        'focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  )
}

export { Button }
