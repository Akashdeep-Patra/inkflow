import { createFileRoute } from '@tanstack/react-router'
import { DashboardContent } from '@/client/components/DashboardContent'

export const Route = createFileRoute('/_shell/developer')({
  component: DashboardContent,
})
