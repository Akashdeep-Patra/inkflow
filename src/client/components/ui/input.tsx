import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'

import { cn } from '@/client/lib/utils'

/** shadcn Input on the Inkflow control scale (32px, 8px corners). */
function Input({ className, type, asChild = false, ...props }: React.ComponentProps<'input'> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'input'
  return (
    <Comp
      type={type}
      data-slot="input"
      className={cn(
        'h-8 w-full min-w-0 rounded-lg border border-line bg-paper px-3 py-1 text-sm text-foreground shadow-sm transition-colors outline-none placeholder:text-muted focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

function Textarea({ className, asChild = false, ...props }: React.ComponentProps<'textarea'> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'textarea'
  return (
    <Comp
      data-slot="textarea"
      className={cn(
        'min-h-16 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm text-foreground shadow-sm transition-colors outline-none placeholder:text-muted focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

export type InputProps = React.ComponentProps<'input'>
export type TextareaProps = React.ComponentProps<'textarea'>
export { Input, Textarea }
