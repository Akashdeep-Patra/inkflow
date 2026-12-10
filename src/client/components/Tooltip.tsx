import type { ReactNode } from 'react'
import { Tooltip as UiTooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

type Side = 'top' | 'right' | 'bottom' | 'left'

/** App tooltip on the shadcn/Radix primitive. Same label/side API as before. */
export function Tooltip({
  label,
  children,
  side = 'right',
}: {
  label: string
  children: ReactNode
  side?: Side
  delay?: number
}) {
  return (
    <UiTooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} sideOffset={6}>
        {label}
      </TooltipContent>
    </UiTooltip>
  )
}
