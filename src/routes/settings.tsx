import { createFileRoute } from '@tanstack/react-router'
import { DashboardScreen } from '@/client/components/DashboardScreen'

/** `/settings` — workspace preferences and backup. */
export const Route = createFileRoute('/settings')({
  component: () => <DashboardScreen view={{ kind: 'settings' }} />,
})
