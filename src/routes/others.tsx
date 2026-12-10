import { createFileRoute } from '@tanstack/react-router'
import { DashboardScreen } from '@/client/components/DashboardScreen'

/** `/others` — scenes without a collection. */
export const Route = createFileRoute('/others')({
  component: () => <DashboardScreen view={{ kind: 'others' }} />,
})
