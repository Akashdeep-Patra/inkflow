import { useEffect, useState, type ReactNode } from 'react'
import { useDashboardStore } from '../store/dashboard'
import { DashboardSkeleton } from './Skeleton'
import { DesktopOnly, isPhoneOrTablet } from './DesktopOnly'

/**
 * Loads the workspace once for the whole dashboard shell, applies the desktop
 * gate, and renders the shell. The data lives in the dashboard store, so the
 * sidebar and the page under it share one copy and neither reloads it on a
 * route change.
 */
export function WorkspaceGate({ children, skeleton }: { children: ReactNode; skeleton?: ReactNode }) {
  const status = useDashboardStore((state) => state.status)
  const error = useDashboardStore((state) => state.error)
  const load = useDashboardStore((state) => state.load)
  const retry = useDashboardStore((state) => state.retry)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  useEffect(() => {
    if (mounted) void load()
  }, [mounted, load])

  const isDesktop = typeof window !== 'undefined' && !isPhoneOrTablet()

  if (!mounted) return skeleton ?? <DashboardSkeleton />
  if (!isDesktop) return <DesktopOnly />

  if (status === 'error') {
    return (
      <div className="grid h-full place-items-center">
        <p className="text-sm text-destructive" role="alert">{error || 'Could not load your workspace.'}</p>
        <button type="button" className="mt-3 h-9 rounded-lg border border-line bg-card px-4 text-sm shadow-sm" onClick={() => void retry()}>
          Try again
        </button>
      </div>
    )
  }

  if (status === 'timeout') {
    return (
      <div className="grid h-full place-items-center">
        <p className="text-sm text-destructive" role="alert">Loading took too long. Your saved data is still on this device.</p>
        <button type="button" className="mt-3 h-9 rounded-lg border border-line bg-card px-4 text-sm shadow-sm" onClick={() => window.location.reload()}>
          Reload app
        </button>
      </div>
    )
  }

  if (status !== 'ready') return skeleton ?? <DashboardSkeleton />

  return <>{children}</>
}
