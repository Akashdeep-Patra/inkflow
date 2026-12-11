import { useEffect, type ReactNode } from 'react'
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from './ui/alert'
import { IconButton } from './ui/icon-button'
import { cn } from '@/client/lib/utils'
import { activeIsWritable, isWritableElement } from '@/client/lib/keyboard'

export type BannerVariant = 'default' | 'info' | 'warning' | 'success' | 'danger'

const variantIcon: Record<BannerVariant, ReactNode> = {
  default: <Info size={18} />,
  info: <Info size={18} />,
  warning: <TriangleAlert size={18} />,
  success: <CheckCircle2 size={18} />,
  danger: <CircleAlert size={18} />,
}

const variantMap: Record<BannerVariant, 'default' | 'info' | 'warning' | 'success' | 'destructive'> = {
  default: 'default',
  info: 'info',
  warning: 'warning',
  success: 'success',
  danger: 'destructive',
}

export function Banner({
  children,
  onDismiss,
  variant = 'default',
  icon,
  heading,
  action,
  className,
}: {
  children?: ReactNode
  onDismiss?: () => void
  variant?: BannerVariant
  icon?: ReactNode
  heading?: ReactNode
  action?: ReactNode
  className?: string
}) {
  useEffect(() => {
    if (!onDismiss) return
    const onKey = (e: KeyboardEvent) => {
      // Escape is the exempt key at canvas level, but inside a field it
      // belongs to that field. Only dismiss when focus is not in a form.
      if (e.key === 'Escape' && !isWritableElement(e.target) && !activeIsWritable()) onDismiss()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onDismiss])

  const resolvedIcon = icon === undefined ? variantIcon[variant] : icon

  return (
    <Alert variant={variantMap[variant]} className={cn('flex items-start gap-3', className)}>
      {resolvedIcon && (
        <span className="mt-0.5 shrink-0" aria-hidden="true">
          {resolvedIcon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        {heading && <AlertTitle className="col-start-auto">{heading}</AlertTitle>}
        <div className="flex flex-wrap items-center gap-3">
          <AlertDescription className="col-start-auto">{children}</AlertDescription>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      </div>
      {onDismiss && (
        <IconButton variant="ghost" size="sm" aria-label="Dismiss" onClick={onDismiss}>
          <X size={15} />
        </IconButton>
      )}
    </Alert>
  )
}
