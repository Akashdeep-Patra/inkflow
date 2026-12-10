/**
 * App-level IconButton. Implementation is the shadcn ui/icon-button;
 * old variant names map onto it (outline → bordered button).
 */
import { forwardRef, type ComponentProps } from 'react'
import { IconButton as UiIconButton } from './ui/icon-button'

export type IconButtonProps = ComponentProps<typeof UiIconButton> & {
  variant?: 'outline' | 'ghost' | 'default'
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton({ variant = 'outline', size = 'md', ...props }, ref) {
    const uiVariant = variant === 'ghost' ? 'ghost' : 'default' as const
    return <UiIconButton ref={ref} variant={uiVariant} size={size} {...props} />
  },
)
