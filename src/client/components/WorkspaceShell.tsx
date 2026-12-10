import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { Session, WorkspaceData } from '../../shared/types'
import { api, setWorkspace } from '../api'
import { DashboardSkeleton } from './Skeleton'
import { DesktopOnly, isPhoneOrTablet } from './DesktopOnly'

/**
 * Loads the workspace once for every dashboard route, applies the desktop
 * gate, and hands the data down through render props. Route files stay
 * thin: each one is a typed path that renders its own view.
 */
export function WorkspaceGate({
  children,
  skeleton,
}: {
  children: (props: {
    session: Session
    data: WorkspaceData
    refresh: () => Promise<void>
  }) => ReactNode
  skeleton?: ReactNode
}) {
  const [session] = useState<Session | null>({ user: { sub: 'local', name: 'Local' }, mode: 'local', database: true })
  const [data, setData] = useState<WorkspaceData | null>(null)
  const [error, setError] = useState('')
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  // Safety net: if the workspace load never answers (blocked storage,
  // slow disk), stop the skeleton after a few seconds and show help.
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => {
    if (data) return
    const timer = window.setTimeout(() => setTimedOut(true), 6000)
    return () => window.clearTimeout(timer)
  }, [data])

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

  useEffect(() => {
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const isDesktop = typeof window !== 'undefined' && !isPhoneOrTablet()

  if (!mounted) return skeleton ?? <DashboardSkeleton />

  if (!isDesktop) {
    return <DesktopOnly />
  }

  if (!data) {
    if (timedOut && !error) {
      return (
        <div className="grid h-full place-items-center">
          <p className="text-sm text-destructive" role="alert">Loading took too long. Your saved data is still on this device.</p>
          <button type="button" className="mt-3 h-9 rounded-lg border border-line bg-card px-4 text-sm shadow-sm" onClick={() => window.location.reload()}>
            Reload app
          </button>
        </div>
      )
    }
    if (error) {
      return (
        <div className="grid h-full place-items-center">
          <p className="text-sm text-destructive" role="alert">{error}</p>
          <button type="button" className="mt-3 h-9 rounded-lg border border-line bg-card px-4 text-sm shadow-sm" onClick={() => void refresh()}>
            Try again
          </button>
        </div>
      )
    }
    return skeleton ?? <DashboardSkeleton />
  }

  if (!session?.user || !session.database) return null

  return <>{children({ session, data, refresh })}</>
}
