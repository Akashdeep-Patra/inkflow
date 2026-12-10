import * as React from 'react'
import { Primitive } from '@radix-ui/react-primitive'
import { Slot } from '@radix-ui/react-slot'

export type IconButtonProps = React.ComponentPropsWithoutRef<typeof Primitive.button> & {
  asChild?: boolean
  variant?: 'outline' | 'ghost' | 'default'
  size?: 'sm' | 'md' | 'lg'
}

export const IconButton = React.forwardRef<
  React.ElementRef<typeof Primitive.button>,
  IconButtonProps
>((props, ref) => {
  const { className, asChild, variant = 'outline', size = 'md', ...rest } = props
  const Comp = asChild ? Slot : Primitive.button
  return (
    <Comp
      {...rest}
      asChild={asChild}
      ref={ref}
      className={`icon-button icon-button-${variant} icon-button-${size} ${className ?? ''}`.trim()}
    />
  )
})
IconButton.displayName = 'IconButton'