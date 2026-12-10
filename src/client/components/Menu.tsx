import { useState, type ReactNode } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

/**
 * App popover menu on the shadcn/Radix DropdownMenu. Same trigger/content
 * API as the old hand-built Menu; Radix owns positioning, outside-click
 * and Escape handling now.
 */
export function Menu({
  trigger,
  children,
  align = 'end',
  contentClassName = '',
  open: controlledOpen,
  onOpenChange,
}: {
  trigger: (props: { onClick: () => void; open: boolean }) => ReactNode
  children: ReactNode
  align?: 'start' | 'end'
  className?: string
  contentClassName?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  // Uncontrolled: Radix clones the child and attaches its own handlers, so
  // the trigger must stay the same element type every render.
  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : internalOpen
  const setOpen = (next: boolean) => {
    if (!isControlled) setInternalOpen(next)
    onOpenChange?.(next)
  }
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <span>{trigger({ onClick: () => setOpen(!open), open })}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} sideOffset={6} className={contentClassName}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** One menu row. Renders as a shadcn DropdownMenuItem when inside a Menu. */
export function MenuRow({
  icon,
  children,
  onSelect,
  danger,
  disabled,
}: {
  icon?: ReactNode
  children: ReactNode
  onSelect?: () => void
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <DropdownMenuItem
      variant={danger ? 'destructive' : 'default'}
      disabled={disabled}
      onSelect={() => onSelect?.()}
    >
      {icon}
      <span className="flex-1">{children}</span>
    </DropdownMenuItem>
  )
}
