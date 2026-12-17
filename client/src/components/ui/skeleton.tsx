import type * as React from 'react'
import { cn } from '../../lib/cn.ts'

/** A grey block that shimmers where text will be. It is hidden from the accessibility tree: it says nothing. */
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="skeleton" aria-hidden="true" className={cn('werk-shimmer rounded-md', className)} {...props} />
}

export { Skeleton }
