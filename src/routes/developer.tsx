import { createFileRoute } from '@tanstack/react-router'
import { DashboardScreen } from '@/client/components/DashboardScreen'

/** `/developer` — local storage info only (name kept for old links). */
export const Route = createFileRoute('/developer')({
  component: () => <DashboardScreen view={{ kind: 'api' }} />,
})
