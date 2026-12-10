import { createFileRoute } from '@tanstack/react-router'
import { DashboardScreen } from '@/client/components/DashboardScreen'

/** `/` — all scenes. */
export const Route = createFileRoute('/')({
  component: () => <DashboardScreen view={{ kind: 'all' }} />,
})
