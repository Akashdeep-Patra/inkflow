import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/client/lib/utils'

/**
 * shadcn Button, sized to Inkflow's control scale (24/28/32/36px) and warm
 * accent palette. One height per size, shared with IconButton and Input.
 */
const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  {
    variants: {
      variant: {
        default:
          'bg-accent text-accent-foreground shadow-sm hover:bg-accent-strong hover:text-white disabled:bg-hover disabled:text-muted disabled:shadow-none',
        outline:
          'border border-line bg-card text-foreground shadow-sm hover:bg-hover hover:text-foreground',
        secondary: 'bg-hover text-foreground hover:bg-side-chip',
        ghost: 'text-foreground hover:bg-hover hover:text-foreground',
        link: 'text-accent underline-offset-4 hover:underline',
        destructive: 'bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90',
      },
      size: {
        xs: 'h-6 gap-1 rounded-md px-2 text-xs [&_svg:not([class*="size-"])]:size-3.5',
        sm: 'h-7 gap-1.5 rounded-md px-2.5 text-xs [&_svg:not([class*="size-"])]:size-3.5',
        default: 'h-9 px-4',
        lg: 'h-9 px-5 text-sm',
        xl: 'h-10 px-6 text-sm',
        icon: 'size-9',
        'icon-xs': 'size-6 [&_svg:not([class*="size-"])]:size-3.5',
        'icon-sm': 'size-7 [&_svg:not([class*="size-"])]:size-3.5',
        'icon-lg': 'size-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : 'button'

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
