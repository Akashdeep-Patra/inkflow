import * as ToastPrimitive from '@radix-ui/react-toast'
import { cva, type VariantProps } from 'class-variance-authority'
import { X } from 'lucide-react'
import * as React from 'react'

import { cn } from '@/client/lib/utils'

/**
 * shadcn-style snackbar on the Radix toast primitive. Colours come from the
 * theme tokens only, so the light orange-gold theme and the dark theme each
 * restyle the snackbar with no code change.
 */
const snackbarVariants = cva(
  'group pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-xl border px-4 py-3 shadow-[0_18px_40px_-16px_rgba(20,20,40,0.35)] backdrop-blur-md data-[state=open]:animate-snackbar-in data-[state=closed]:animate-snackbar-out data-[swipe=end]:animate-snackbar-out data-[swipe=cancel]:translate-x-0 data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=direction=left]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=direction=right]:translate-x-[var(--radix-toast-swipe-move-x)]',
  {
    variants: {
      variant: {
        default: 'border-line bg-paper/95 text-foreground',
        success: 'border-success/35 bg-success-soft text-success',
        error: 'border-danger/35 bg-danger-soft text-destructive',
        info: 'border-info/35 bg-info-soft text-info',
        warning: 'border-warning/40 bg-warning-soft text-warning',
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
        'fixed bottom-0 left-1/2 z-[200] flex w-full max-w-[420px] -translate-x-1/2 flex-col items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] outline-none',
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

function SnackbarTitle({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Title>) {
  return (
    <ToastPrimitive.Title
      data-slot="snackbar-title"
      className={cn('text-[13px] leading-snug font-semibold tracking-tight text-foreground', className)}
      {...props}
    />
  )
}

function SnackbarDescription({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Description>) {
  return (
    <ToastPrimitive.Description
      data-slot="snackbar-description"
      className={cn('text-xs leading-relaxed text-muted [&_p]:leading-relaxed', className)}
      {...props}
    />
  )
}

function SnackbarAction({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Action>) {
  return (
    <ToastPrimitive.Action
      data-slot="snackbar-action"
      className={cn(
        'inline-flex h-7 shrink-0 items-center rounded-md bg-foreground px-2.5 text-xs font-medium text-paper transition-colors hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        className,
      )}
      {...props}
    />
  )
}

function SnackbarClose({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Close>) {
  return (
    <ToastPrimitive.Close
      data-slot="snackbar-close"
      aria-label="Dismiss"
      className={cn(
        'absolute top-2 right-2 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        className,
      )}
      {...props}
    >
      <X size={14} strokeWidth={1.9} />
    </ToastPrimitive.Close>
  )
}

export { Snackbar, SnackbarAction, SnackbarClose, SnackbarDescription, SnackbarProvider, SnackbarTitle, SnackbarViewport }
