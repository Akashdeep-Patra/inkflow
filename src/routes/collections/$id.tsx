import { createFileRoute } from '@tanstack/react-router'
import { DashboardScreen } from '@/client/components/DashboardScreen'

/** `/collections/$id` — one collection. */
export const Route = createFileRoute('/collections/$id')({
  component: CollectionRoute,
})

function CollectionRoute() {
  const { id } = Route.useParams()
  return <DashboardScreen view={{ kind: 'collection', id }} />
}
