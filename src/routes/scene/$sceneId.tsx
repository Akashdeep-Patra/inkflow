import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useDashboardStore } from '@/client/store/dashboard'
import { EditorSkeleton } from '@/client/components/Skeleton'
import { DesktopOnly, isPhoneOrTablet } from '@/client/components/DesktopOnly'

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
  const session = useDashboardStore((state) => state.session)
  const data = useDashboardStore((state) => state.data)
  const load = useDashboardStore((state) => state.load)
  const refresh = useDashboardStore((state) => state.refresh)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const saveTimer = useRef<number | null>(null)

  const isDesktop = typeof window !== 'undefined' && !isPhoneOrTablet()

  // The store keeps one copy of the workspace for the shell and the editor.
  // Load it only if a direct link skipped the dashboard.
  useEffect(() => {
    if (!data) void load()
  }, [data, load])

  useEffect(() => () => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
  }, [])

  if (!mounted) return <EditorSkeleton />

  if (!isDesktop) return <DesktopOnly />

  return (
    <Suspense fallback={<EditorSkeleton />}>
      <Editor
        sceneId={sceneId}
        session={session}
        workspace={data}
        onExit={() => {
          // The editor edits the scene; refresh first so the sidebar counts and
          // the card picture are current when the dashboard shows again.
          void navigate({ to: '/' })
          void refresh()
        }}
        onSceneChanged={() => {
          // Save events arrive in bursts while typing.
          if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
          saveTimer.current = window.setTimeout(() => void refresh(), 400)
        }}
      />
    </Suspense>
  )
}
