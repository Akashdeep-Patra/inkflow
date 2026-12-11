import { createFileRoute } from '@tanstack/react-router'
import { DashboardContent } from '@/client/components/DashboardContent'

/** `/collections/$id` — one collection, inside the shared dashboard shell. */
export const Route = createFileRoute('/_shell/collections/$id')({
  component: DashboardContent,
})
