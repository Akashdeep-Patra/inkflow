import type { ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog'
import { cn } from '@/client/lib/utils'

/**
 * A plain modal on the shared Radix Dialog: focus is trapped, Escape closes
 * it, and the backdrop scrolls without moving the page behind it. The title
 * stays available to screen readers only, because these panels draw their
 * own heading.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  className,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  className?: string
  children: ReactNode
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={cn(
          'grid max-h-[calc(100vh-60px)] w-[min(560px,100%)] max-w-[560px] gap-0 overflow-y-auto overscroll-contain rounded-2xl p-[22px] shadow-[0_30px_80px_-30px_rgba(10,10,20,0.5)] [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[17px] [&_h3]:my-3.5 [&_h3]:mb-[7px] [&_h3]:text-xs [&_h3]:text-muted',
          className,
        )}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">{description ?? title}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  )
}
