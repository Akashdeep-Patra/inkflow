import { createFileRoute } from '@tanstack/react-router'
import { DashboardScreen } from '@/client/components/DashboardScreen'

/** `/team` — members and invites. */
export const Route = createFileRoute('/team')({
  component: () => <DashboardScreen view={{ kind: 'team' }} />,
})
