import { createFileRoute } from '@tanstack/react-router'
import { WorkspaceGate } from '@/client/components/WorkspaceShell'
import { DashboardSkeleton } from '@/client/components/Skeleton'
import { DashboardLayout } from '@/client/components/Dashboard'

/**
 * One layout for every dashboard screen. The sidebar, the command palette and
 * the tour mount here once; the page inside <Outlet /> swaps per route.
 */
export const Route = createFileRoute('/_shell')({
  component: ShellRoute,
})

function ShellRoute() {
  return (
    <WorkspaceGate skeleton={<DashboardSkeleton />}>
      <DashboardLayout />
    </WorkspaceGate>
  )
}
