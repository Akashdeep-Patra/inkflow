import { useCallback } from 'react'
import { useNavigate } from '@tanstack/react-router'
import type { DashboardView } from '@/client/routes-types'

/** The URL is the view. One place maps a path to the screen the shell shows. */
export function viewFromPath(pathname: string): DashboardView {
  if (pathname === '/favorites') return { kind: 'favorites' }
  if (pathname === '/others') return { kind: 'others' }
  if (pathname === '/shapes') return { kind: 'shapes' }
  if (pathname === '/team') return { kind: 'team' }
  if (pathname === '/settings') return { kind: 'settings' }
  if (pathname === '/developer') return { kind: 'api' }
  if (pathname.startsWith('/collections/')) {
    return { kind: 'collection', id: decodeURIComponent(pathname.slice('/collections/'.length)) }
  }
  return { kind: 'all' }
}

/** One typed navigation for every sidebar link and view command. */
export function useGoToView() {
  const navigate = useNavigate()
  return useCallback(
    (view: DashboardView) => {
      switch (view.kind) {
        case 'favorites':
          return void navigate({ to: '/favorites' })
        case 'others':
          return void navigate({ to: '/others' })
        case 'shapes':
          return void navigate({ to: '/shapes' })
        case 'team':
          return void navigate({ to: '/team' })
        case 'settings':
          return void navigate({ to: '/settings' })
        case 'api':
          return void navigate({ to: '/developer' })
        case 'collection':
          return void navigate({ to: '/collections/$id', params: { id: view.id } })
        default:
          return void navigate({ to: '/' })
      }
    },
    [navigate],
  )
}

export function useOpenScene() {
  const navigate = useNavigate()
  return useCallback((id: string) => void navigate({ to: '/scene/$sceneId', params: { sceneId: id } }), [navigate])
}

export function canEdit(role: string) {
  return role === 'owner' || role === 'admin' || role === 'member'
}

export function relativeTime(timestamp: number) {
  const diff = Date.now() - timestamp
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return 'just now'
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`
  if (diff < day) return `${Math.floor(diff / hour)}h ago`
  if (diff < day * 7) return `${Math.floor(diff / day)}d ago`
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
