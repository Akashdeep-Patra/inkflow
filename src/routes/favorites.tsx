import { createFileRoute } from '@tanstack/react-router'
import { DashboardScreen } from '@/client/components/DashboardScreen'

/** `/favorites` — favourite scenes. */
export const Route = createFileRoute('/favorites')({
  component: () => <DashboardScreen view={{ kind: 'favorites' }} />,
})
