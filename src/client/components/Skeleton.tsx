import { Skeleton as UiSkeleton } from './ui/skeleton'
import { cn } from '@/client/lib/utils'

export function Skeleton({
  className = '',
  style,
}: {
  className?: string
  style?: React.CSSProperties
}) {
  return <UiSkeleton className={className} style={style} />
}

export function SkeletonText({ lines = 3, width = '100%' }: { lines?: number; width?: string }) {
  return (
    <div className="flex flex-col gap-2" style={{ width }}>
      {Array.from({ length: lines }).map((_, i) => (
        <UiSkeleton key={i} className={cn('h-3.5', i === lines - 1 ? 'w-3/5' : 'w-full')} />
      ))}
    </div>
  )
}

export function DashboardSkeleton() {
  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col bg-side-bg p-4">
        <div className="flex items-center gap-2.5">
          <UiSkeleton className="size-7 rounded-full" />
          <UiSkeleton className="h-4 w-20" />
        </div>
        <UiSkeleton className="mt-4 h-8 w-[90%]" />
        <div className="mt-6 flex flex-col gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <UiSkeleton key={i} className="h-[34px]" style={{ width: `${95 - i * 8}%` }} />
          ))}
        </div>
      </aside>
      <main className="min-w-0 flex-1 bg-background p-6">
        <div className="flex items-center justify-between">
          <UiSkeleton className="h-[22px] w-40" />
          <UiSkeleton className="h-[34px] w-65" />
        </div>
        <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-[14px] border border-line bg-card" style={{ pointerEvents: 'none' }}>
              <UiSkeleton className="aspect-[16/10] w-full rounded-none" />
              <div className="px-3 pt-2.5 pb-3">
                <UiSkeleton className="h-3.5 w-[70%]" />
                <UiSkeleton className="mt-1.5 h-2.5 w-[40%]" />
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
    <div className={cn('flex h-full flex-col bg-canvas', theme === 'dark' && 'bg-surface')} data-testid="editor">
      <header className="flex h-12 items-center border-b border-line px-3">
        <UiSkeleton className="size-7" />
        <UiSkeleton className="ml-3 h-[18px] w-45" />
      </header>
      <div className="grid flex-1 place-items-center">
        <UiSkeleton className="h-[60%] w-[60%]" />
      </div>
    </div>
  )
}
