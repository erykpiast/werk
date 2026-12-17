import type * as React from 'react'
import { cn } from '../../lib/cn.ts'

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'field-sizing-content min-h-16 w-full resize-none rounded-md border bg-background px-2.5 py-1.5 text-sm',
        'placeholder:text-muted-foreground focus-visible:outline-1 focus-visible:outline-ring disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
