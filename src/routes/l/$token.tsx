import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { Session } from '@/shared/types'
import { EditorSkeleton } from '@/client/components/Skeleton'
import { DesktopOnly, isPhoneOrTablet } from '@/client/components/DesktopOnly'
import { Button } from '@/client/components/ui/button'

const Editor = lazy(() =>
  import('@/client/components/Editor').then((m) => ({ default: m.Editor })),
)

/**
 * `/l/$token?k=<seat>` — one named invite. The invite belongs to one browser:
 * the first browser to open it claims it, and another browser is refused.
 */
export const Route = createFileRoute('/l/$token')({
  component: InviteRoute,
})

function InviteRoute() {
  const { token } = Route.useParams()
  const navigate = useNavigate()
  const [session] = useState<Session | null>({ user: { sub: 'local', name: 'Local' }, mode: 'local', database: true })
  const [mounted, setMounted] = useState(false)
  const [seat] = useState(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('k'),
  )
  useEffect(() => setMounted(true), [])

  const isDesktop = typeof window !== 'undefined' && !isPhoneOrTablet()

  if (!mounted) return <EditorSkeleton />

  if (!isDesktop) return <DesktopOnly />

  if (!seat) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper p-6">
        <div className="flex max-w-[400px] flex-col items-center gap-2 text-center">
          <h2 className="m-0">This link is not valid</h2>
          <p className="text-muted text-sm">
            Ask the host for a new link. Each guest link works in one browser only.
          </p>
          <Button type="button" onClick={() => void navigate({ to: '/' })}>
            Back to my scenes
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Suspense fallback={<EditorSkeleton />}>
      <Editor
        sceneId={token}
        session={session ?? { user: null, mode: 'freebuff', database: true }}
        workspace={null}
        token={token}
        seat={seat}
        onExit={() => void navigate({ to: '/' })}
      />
    </Suspense>
  )
}
