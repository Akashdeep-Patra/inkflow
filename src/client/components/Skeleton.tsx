import type { ReactNode } from 'react'

export function Skeleton({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`skeleton ${className}`.trim()} style={style} aria-hidden="true" />
}

export function SkeletonText({ lines = 3, width = '100%' }: { lines?: number; width?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width }}>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className="skeleton-line" style={{ width: i === lines - 1 ? '60%' : '100%' }} />
      ))}
    </div>
  )
}

export function DashboardSkeleton() {
  return (
    <div className="dashboard">
      <aside className="sidebar">
        <div className="brand">
          <Skeleton className="skeleton-circle" style={{ width: 28, height: 28 }} />
          <Skeleton className="skeleton-line" style={{ width: 80, height: 16 }} />
        </div>
        <Skeleton className="skeleton-line" style={{ width: '90%', height: 32, marginTop: 16 }} />
        <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="skeleton-line" style={{ width: `${95 - i * 8}%`, height: 34 }} />
          ))}
        </div>
      </aside>
      <main className="dash-main">
        <div className="dash-head">
          <Skeleton className="skeleton-line" style={{ width: 160, height: 22 }} />
          <Skeleton className="skeleton-line" style={{ width: 260, height: 34 }} />
        </div>
        <div className="scene-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="scene-card" style={{ pointerEvents: 'none' }}>
              <Skeleton className="skeleton-block" style={{ width: '100%', aspectRatio: '16 / 10' }} />
              <div style={{ padding: '10px 12px 12px' }}>
                <Skeleton className="skeleton-line" style={{ width: '70%', height: 14 }} />
                <Skeleton className="skeleton-line" style={{ width: '40%', height: 11, marginTop: 6 }} />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}

export function EditorSkeleton({ theme = 'light' }: { theme?: 'light' | 'dark' }) {
  return (
    <div className={`editor theme-${theme}`} data-testid="editor">
      <header className="editor-top">
        <Skeleton className="skeleton-line" style={{ width: 28, height: 28 }} />
        <Skeleton className="skeleton-line" style={{ width: 180, height: 18, marginLeft: 12 }} />
      </header>
      <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
        <Skeleton className="skeleton-block" style={{ width: '60%', height: '60%' }} />
      </div>
    </div>
  )
}