import * as React from 'react'
import { Primitive } from '@radix-ui/react-primitive'
import { Icon } from './Icon'

export function Banner({
  children,
  onDismiss,
  variant = 'default',
}: {
  children: React.ReactNode
  onDismiss?: () => void
  variant?: 'default' | 'info' | 'warning'
}) {
  return (
    <Primitive.div className={`banner banner-${variant}`} role="alert">
      <div className="banner-content">{children}</div>
      {onDismiss && (
        <button type="button" className="banner-dismiss" aria-label="Dismiss" onClick={onDismiss}>
          <Icon name="x" size={14} />
        </button>
      )}
    </Primitive.div>
  )
}