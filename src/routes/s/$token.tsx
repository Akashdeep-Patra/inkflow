import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { Session } from '@/shared/types'
import { EditorSkeleton } from '@/client/components/Skeleton'
import { DesktopOnly } from '@/client/components/DesktopOnly'

const Editor = lazy(() =>
  import('@/client/components/Editor').then((m) => ({ default: m.Editor })),
)

/** `/s/$token` — a shared scene link, opened without an account. */
export const Route = createFileRoute('/s/$token')({
  component: ShareRoute,
})

function ShareRoute() {
  const { token } = Route.useParams()
  const navigate = useNavigate()
  const [session] = useState<Session | null>({ user: { sub: 'local', name: 'Local' }, mode: 'local', database: true })
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const isDesktop =
    typeof window !== 'undefined' &&
    window.innerWidth >= 1024 &&
    !/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

  if (!mounted) return <EditorSkeleton />

  if (!isDesktop) return <DesktopOnly />

  return (
    <Suspense fallback={<EditorSkeleton />}>
      <Editor
        sceneId={token}
        session={session ?? { user: null, mode: 'freebuff', database: true }}
        workspace={null}
        token={token}
        onExit={() => void navigate({ to: '/' })}
      />
    </Suspense>
  )
}
