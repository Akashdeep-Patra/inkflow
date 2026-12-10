import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/client/lib/utils'

/**
 * Square icon button on the same control scale as Button (24/28/32/36px,
 * 8px corners for md and up). The app's old `.icon-button` classes.
 */
const iconButtonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  {
    variants: {
      variant: {
        default: 'border border-line bg-card shadow-sm hover:bg-hover',
        outline: 'border border-line bg-card shadow-sm hover:bg-hover',
        ghost: 'hover:bg-hover',
        active: 'bg-hover text-accent-strong',
      },
      size: {
        xs: 'size-6 rounded-md [&_svg:not([class*="size-"])]:size-3.5',
        sm: 'size-7 rounded-md [&_svg:not([class*="size-"])]:size-3.5',
        md: 'size-8 rounded-lg',
        lg: 'size-9 rounded-lg',
        xl: 'size-10 rounded-lg',
        tiny: 'size-6 rounded-md [&_svg:not([class*="size-"])]:size-3.5',
      },
    },
    defaultVariants: {
      variant: 'ghost',
      size: 'md',
    },
  },
)

function IconButton({
  className,
  variant = 'ghost',
  size = 'md',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof iconButtonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : 'button'

  return (
    <Comp
      data-slot="icon-button"
      className={cn(iconButtonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { IconButton, iconButtonVariants }
