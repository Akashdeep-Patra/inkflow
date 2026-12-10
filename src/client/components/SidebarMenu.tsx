import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from './ui/dropdown-menu'
import type { ReactNode } from 'react'

export function SidebarMenu({
  trigger,
  children,
}: {
  trigger: ReactNode
  children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent sideOffset={6} align="start">
          {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SidebarMenuItem({
  icon,
  children,
  onSelect,
  danger,
}: {
  icon: ReactNode
  children: ReactNode
  onSelect: () => void
  danger?: boolean
}) {
  return (
    <DropdownMenuItem variant={danger ? 'destructive' : 'default'} onSelect={onSelect}>
      {icon}
      <span>{children}</span>
    </DropdownMenuItem>
  )
}

export function SidebarMenuSeparator() {
  return <DropdownMenuSeparator />
}
