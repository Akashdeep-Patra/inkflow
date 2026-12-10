import * as React from 'react'
import { Primitive } from '@radix-ui/react-primitive'
import { Icon } from './Icon'
import { IconButton } from './IconButton'

export type BannerVariant = 'default' | 'info' | 'warning' | 'success' | 'danger'

export interface BannerProps extends React.ComponentPropsWithoutRef<typeof Primitive.div> {
  onDismiss?: () => void
  variant?: BannerVariant
  icon?: React.ReactNode
  heading?: React.ReactNode
  action?: React.ReactNode
}

const variantIcon: Record<BannerVariant, string | null> = {
  default: null,
  info: null,
  warning: null,
  success: 'check',
  danger: null,
}

export const Banner = React.forwardRef<React.ElementRef<typeof Primitive.div>, BannerProps>(
  ({ children, onDismiss, variant = 'default', icon, heading, action, className, ...rest }, ref) => {
    React.useEffect(() => {
      if (!onDismiss) return
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onDismiss()
      }
      document.addEventListener('keydown', onKey)
      return () => document.removeEventListener('keydown', onKey)
    }, [onDismiss])

    const resolvedIcon =
      icon === undefined
        ? variantIcon[variant]
          ? <Icon name={variantIcon[variant]!} size={16} />
          : null
        : icon

    return (
      <Primitive.div
        ref={ref}
        className={`banner banner-${variant} ${className ?? ''}`.trim()}
        role="alert"
        aria-live="polite"
        {...rest}
      >
        {resolvedIcon && <span className="banner-icon" aria-hidden="true">{resolvedIcon}</span>}
        <div className="banner-content">
          {heading && <div className="banner-title">{heading}</div>}
          {children}
        </div>
        {action && <div className="banner-action">{action}</div>}
        {onDismiss && (
          <IconButton variant="ghost" size="sm" className="banner-dismiss" aria-label="Dismiss" onClick={onDismiss}>
            <Icon name="x" size={14} />
          </IconButton>
        )}
      </Primitive.div>
    )
  },
)
Banner.displayName = 'Banner'