import * as React from 'react'
import { Primitive } from '@radix-ui/react-primitive'

export const Card = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<typeof Primitive.div>>((props, ref) => {
  const { className, ...rest } = props
  return <Primitive.div ref={ref} className={`card ${className ?? ''}`.trim()} {...rest} />
})
Card.displayName = 'Card'

export const CardHeader = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<typeof Primitive.div>>((props, ref) => {
  const { className, ...rest } = props
  return <Primitive.div ref={ref} className={`card-header ${className ?? ''}`.trim()} {...rest} />
})
CardHeader.displayName = 'CardHeader'

export const CardContent = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<typeof Primitive.div>>((props, ref) => {
  const { className, ...rest } = props
  return <Primitive.div ref={ref} className={`card-content ${className ?? ''}`.trim()} {...rest} />
})
CardContent.displayName = 'CardContent'

export const CardFooter = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<typeof Primitive.div>>((props, ref) => {
  const { className, ...rest } = props
  return <Primitive.div ref={ref} className={`card-footer ${className ?? ''}`.trim()} {...rest} />
})
CardFooter.displayName = 'CardFooter'