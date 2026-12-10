import { useNavigate } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import type { DashboardView } from '../routes-types'
import { WorkspaceGate } from './WorkspaceShell'
import { ViewSkeleton } from './Skeleton'

const Dashboard = lazy(() =>
  import('./Dashboard').then((m) => ({ default: m.Dashboard })),
)

/**
 * One typed route → one dashboard view. The file routes (src/routes/*)
 * fix the view; this wrapper owns navigation so Dashboard never imports
 * a router. Each screen chunk (Dashboard) loads on demand.
 */
export function DashboardScreen({ view }: { view: DashboardView }) {
  const navigate = useNavigate()

  const goToView = (next: DashboardView) => {
    switch (next.kind) {
      case 'favorites':
        return navigate({ to: '/favorites' })
      case 'others':
        return navigate({ to: '/others' })
      case 'shapes':
        return navigate({ to: '/shapes' })
      case 'team':
        return navigate({ to: '/team' })
      case 'settings':
        return navigate({ to: '/settings' })
      case 'api':
        return navigate({ to: '/developer' })
      case 'collection':
        return navigate({ to: '/collections/$id', params: { id: next.id } })
      default:
        return navigate({ to: '/' })
    }
  }

  return (
    <WorkspaceGate skeleton={<ViewSkeleton kind={view.kind} />}>
      {({ session, data, refresh }) => (
        <Suspense fallback={<ViewSkeleton kind={view.kind} />}>
          <Dashboard
            session={session}
            data={data}
            view={view}
            onViewChange={goToView}
            onOpenScene={(id) => navigate({ to: '/scene/$sceneId', params: { sceneId: id } })}
            onRefresh={refresh}
            onWorkspaceChange={() => navigate({ to: '/' })}
          />
        </Suspense>
      )}
    </WorkspaceGate>
  )
}
