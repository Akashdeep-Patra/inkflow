import * as React from 'react'
import { Primitive } from '@radix-ui/react-primitive'
import { Slot } from '@radix-ui/react-slot'

export type InputProps = React.ComponentPropsWithoutRef<typeof Primitive.input> & {
  asChild?: boolean
}

export const Input = React.forwardRef<
  React.ElementRef<typeof Primitive.input>,
  InputProps
>((props, ref) => {
  const { className, asChild, ...rest } = props
  return (
    <Primitive.input
      {...rest}
      asChild={asChild}
      ref={ref}
      className={`input ${className ?? ''}`.trim()}
    />
  )
})
Input.displayName = 'Input'

export type TextareaProps = React.ComponentPropsWithoutRef<'textarea'> & {
  asChild?: boolean
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (props, ref) => {
    const { className, asChild, ...rest } = props
    const Comp = asChild ? Slot : 'textarea'
    return (
      <Comp
        {...rest}
        ref={ref}
        className={`textarea ${className ?? ''}`.trim()}
      />
    )
  },
)
Textarea.displayName = 'Textarea'