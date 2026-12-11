import * as ToastPrimitive from '@radix-ui/react-toast'
import { cva, type VariantProps } from 'class-variance-authority'
import { X } from 'lucide-react'
import * as React from 'react'

import { cn } from '@/client/lib/utils'

/**
 * shadcn Toast on the Radix toast primitive, styled as Inkflow's snackbar.
 *
 * The card stays a quiet paper surface with a hairline border and one soft
 * shadow, like Dialog and the dropdown menus. A message never tints the whole
 * card: only its icon carries the status colour, the same way Alert and
 * Banner do. Every colour is a theme token, so both themes restyle it.
 */
const snackbarVariants = cva(
  [
    'group pointer-events-auto relative grid w-full grid-cols-[auto_1fr_auto] items-start gap-3',
    'rounded-lg border px-4 py-3 text-sm antialiased',
    'shadow-lg outline-none',
    'data-[state=open]:animate-snackbar-in data-[state=closed]:animate-snackbar-out',
    'data-[swipe=cancel]:translate-x-0 data-[swipe=end]:animate-snackbar-out',
    'data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)]',
    'data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)]',
  ],
  {
    variants: {
      variant: {
        // Neutral surface for every kind of message.
        default: 'border-line bg-elevated text-foreground',
        // A failure keeps the same surface and marks itself with the danger
        // border and icon, not with a red card.
        destructive: 'border-destructive/40 bg-elevated text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function SnackbarProvider(props: React.ComponentProps<typeof ToastPrimitive.Provider>) {
  return <ToastPrimitive.Provider data-slot="snackbar-provider" {...props} />
}

function SnackbarViewport({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Viewport>) {
  return (
    <ToastPrimitive.Viewport
      data-slot="snackbar-viewport"
      className={cn(
        'fixed inset-x-0 bottom-0 z-[200] mx-auto flex w-full max-w-[400px] flex-col gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] outline-none',
        className,
      )}
      {...props}
    />
  )
}

function Snackbar({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof ToastPrimitive.Root> & VariantProps<typeof snackbarVariants>) {
  return (
    <ToastPrimitive.Root
      data-slot="snackbar"
      data-variant={variant ?? 'default'}
      className={cn(snackbarVariants({ variant }), className)}
      {...props}
    />
  )
}

/** Status mark. It sits in the first grid column and shares one optical line with the title. */
function SnackbarIcon({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="snackbar-icon"
      aria-hidden="true"
      className={cn('mt-0.5 inline-flex size-4 shrink-0 items-center justify-center [&_svg]:size-4', className)}
      {...props}
    />
  )
}

/** Column two: title and optional description, so both start on the same left edge. */
function SnackbarContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="snackbar-content" className={cn('col-start-2 min-w-0', className)} {...props} />
}

function SnackbarTitle({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Title>) {
  return (
    <ToastPrimitive.Title
      data-slot="snackbar-title"
      className={cn('text-sm leading-5 font-medium tracking-tight text-foreground', className)}
      {...props}
    />
  )
}

function SnackbarDescription({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Description>) {
  return (
    <ToastPrimitive.Description
      data-slot="snackbar-description"
      className={cn('mt-0.5 text-sm leading-5 text-muted [&_p]:leading-5', className)}
      {...props}
    />
  )
}

function SnackbarAction({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Action>) {
  return (
    <ToastPrimitive.Action
      data-slot="snackbar-action"
      className={cn(
        'inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-line bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none',
        className,
      )}
      {...props}
    />
  )
}

/** Column three: the dismiss control, on the same 28px scale as IconButton. */
function SnackbarClose({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Close>) {
  return (
    <ToastPrimitive.Close
      data-slot="snackbar-close"
      aria-label="Dismiss"
      className={cn(
        'col-start-3 -mt-1 -mr-1.5 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none [&_svg]:size-3.5',
        className,
      )}
      {...props}
    >
      <X />
      <span className="sr-only">Dismiss</span>
    </ToastPrimitive.Close>
  )
}

export {
  Snackbar,
  SnackbarAction,
  SnackbarClose,
  SnackbarContent,
  SnackbarDescription,
  SnackbarIcon,
  SnackbarProvider,
  SnackbarTitle,
  SnackbarViewport,
}
