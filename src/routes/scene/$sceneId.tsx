import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { Session, WorkspaceData } from '@/shared/types'
import { api, setWorkspace } from '@/client/api'
import { DashboardSkeleton, EditorSkeleton } from '@/client/components/Skeleton'
import { DesktopOnly } from '@/client/components/DesktopOnly'

const Editor = lazy(() =>
  import('@/client/components/Editor').then((m) => ({ default: m.Editor })),
)

/** `/scene/$sceneId` — the full-screen editor, code-split on its own. */
export const Route = createFileRoute('/scene/$sceneId')({
  component: SceneRoute,
})

function SceneRoute() {
  const { sceneId } = Route.useParams()
  const navigate = useNavigate()
  const [session] = useState<Session | null>({ user: { sub: 'local', name: 'Local' }, mode: 'local', database: true })
  const [data, setData] = useState<WorkspaceData | null>(null)
  const [error, setError] = useState('')
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const refresh = useCallback(async () => {
    try {
      const workspace = await api.workspace()
      setData(workspace)
      setWorkspace(workspace.workspace.id)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your workspace.')
    }
  }, [])

  const isDesktop =
    typeof window !== 'undefined' &&
    window.innerWidth >= 1024 &&
    !/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

  // The editor loads the scene itself; workspace data is context only.
  // Fetch it lazily so a slow workspace never blocks the canvas. This must
  // stay above the early returns below so the hook order never changes.
  useEffect(() => {
    if (!data && !error) void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!mounted) return <EditorSkeleton />

  if (!isDesktop) return <DesktopOnly />

  return (
    <Suspense fallback={<EditorSkeleton />}>
      <Editor
        sceneId={sceneId}
        session={session ?? { user: null, mode: 'freebuff', database: true }}
        workspace={data}
        onExit={() => {
          void navigate({ to: '/' })
          void refresh()
        }}
        onSceneChanged={(scene: { id: string }) =>
          setData((current) =>
            current
              ? {
                  ...current,
                  scenes: current.scenes.map((item) =>
                    item.id === scene.id ? { ...item, ...(scene as object) } : item,
                  ),
                }
              : current,
          )
        }
      />
    </Suspense>
  )
}
