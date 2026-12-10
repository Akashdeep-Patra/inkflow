import { createFileRoute } from '@tanstack/react-router'
import { DashboardScreen } from '@/client/components/DashboardScreen'

/** `/shapes` — the shapes library. */
export const Route = createFileRoute('/shapes')({
  component: () => <DashboardScreen view={{ kind: 'shapes' }} />,
})
