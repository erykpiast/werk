import type * as React from 'react'
import { cn } from '../../lib/cn.ts'

/** The component set's button. A screen draws every button through it (#how-stack-ui). */
function Button({ className, type = 'button', ...props }: React.ComponentProps<'button'>) {
  return (
    <button
      type={type}
      data-slot="button"
      className={cn('inline-flex items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring', className)}
      {...props}
    />
  )
}

export { Button }
