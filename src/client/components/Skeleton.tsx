import { Skeleton as UiSkeleton } from './ui/skeleton'
import { cn } from '@/client/lib/utils'
import type { DashboardView } from '../routes-types'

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

/** The workspace sidebar outline, shared by every dashboard tab skeleton. */
function SidebarSkeleton() {
  return (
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
      <UiSkeleton className="mt-[22px] h-[22px] w-40" />
      <div className="mt-2.5 flex flex-col gap-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <UiSkeleton key={i} className="h-[34px]" style={{ width: `${85 - i * 10}%` }} />
        ))}
      </div>
      <div className="mt-auto flex items-center gap-2.5 border-t border-line pt-3">
        <UiSkeleton className="size-7 rounded-full" />
        <UiSkeleton className="h-3.5 w-24" />
      </div>
    </aside>
  )
}

/** Title block + search and new-scene controls, as on the scene tabs. */
function HeaderSkeleton() {
  return (
    <div className="flex items-center justify-between gap-5">
      <div>
        <UiSkeleton className="h-[27px] w-44" />
        <UiSkeleton className="mt-2 h-3 w-56" />
      </div>
      <div className="flex items-center gap-2">
        <UiSkeleton className="h-9 w-9" />
        <UiSkeleton className="h-9 w-[210px]" />
        <UiSkeleton className="h-9 w-28" />
      </div>
    </div>
  )
}

/** Scene card grid: thumbnail, title, meta line, favorite and menu buttons. */
function SceneCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-[14px] border border-line bg-card" style={{ pointerEvents: 'none' }}>
      <UiSkeleton className="aspect-[16/10] w-full rounded-none" />
      <div className="flex items-start gap-2.5 px-3 pt-3 pb-3.5">
        <div className="min-w-0 flex-1">
          <UiSkeleton className="h-[15px] w-[70%]" />
          <UiSkeleton className="mt-2 h-2.5 w-[45%]" />
        </div>
        <UiSkeleton className="size-7 shrink-0" />
        <UiSkeleton className="size-7 shrink-0" />
      </div>
    </div>
  )
}

function SceneGridSkeleton() {
  return (
    <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <SceneCardSkeleton key={i} />
      ))}
    </div>
  )
}

/** Shape pack cards: preview block, name, shape count, use and delete buttons. */
function PackCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-[14px] border border-line bg-card" style={{ pointerEvents: 'none' }}>
      <UiSkeleton className="h-[132px] w-full rounded-none" />
      <div className="flex items-center gap-2 px-3.5 py-3">
        <div className="min-w-0 flex-1">
          <UiSkeleton className="h-3 w-[65%]" />
          <UiSkeleton className="mt-1.5 h-2.5 w-[50%]" />
        </div>
        <UiSkeleton className="size-7 shrink-0" />
        <UiSkeleton className="size-7 shrink-0" />
      </div>
    </div>
  )
}

/** A settings card with a heading, two text lines and one or two inputs. */
function SettingsCardSkeleton({
  inputCount = 2,
  lines = 2,
}: {
  inputCount?: number
  lines?: number
}) {
  return (
    <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5">
      <UiSkeleton className="h-[15px] w-32" />
      <div className="mt-3.5 flex flex-col gap-2">
        {Array.from({ length: lines }).map((_, i) => (
          <UiSkeleton key={i} className="h-3" style={{ width: `${92 - i * 18}%` }} />
        ))}
      </div>
      {inputCount > 0 && (
        <div className="mt-4 flex gap-3">
          {Array.from({ length: inputCount }).map((_, i) => (
            <UiSkeleton key={i} className="h-9 flex-1" />
          ))}
        </div>
      )}
    </div>
  )
}

/** Full dashboard shell outline. This is the fallback before the workspace loads. */
export function DashboardSkeleton() {
  return (
    <div className="flex h-full">
      <SidebarSkeleton />
      <main className="min-w-0 flex-1 bg-background p-6">
        <HeaderSkeleton />
        <SceneGridSkeleton />
      </main>
    </div>
  )
}

/** Favorites tab: title, search, new scene, then the scene card grid. */
export function FavoritesSkeleton() {
  return (
    <div className="flex h-full">
      <SidebarSkeleton />
      <main className="min-w-0 flex-1 bg-background px-10 pt-[30px] pb-[50px]">
        <HeaderSkeleton />
        <SceneGridSkeleton />
      </main>
    </div>
  )
}

/** Collection and Others tabs: two more scene lists, same card outline. */
export function CollectionSkeleton() {
  return (
    <div className="flex h-full">
      <SidebarSkeleton />
      <main className="min-w-0 flex-1 bg-background px-10 pt-[30px] pb-[50px]">
        <HeaderSkeleton />
        <SceneGridSkeleton />
      </main>
    </div>
  )
}

export function OthersSkeleton() {
  return (
    <div className="flex h-full">
      <SidebarSkeleton />
      <main className="min-w-0 flex-1 bg-background px-10 pt-[30px] pb-[50px]">
        <HeaderSkeleton />
        <SceneGridSkeleton />
      </main>
    </div>
  )
}

/** Shapes tab: pack header with search, then the pack card grid. */
export function ShapesSkeleton() {
  return (
    <div className="flex h-full">
      <SidebarSkeleton />
      <main className="min-w-0 flex-1 bg-background px-10 pt-[30px] pb-[50px]">
        <div className="max-w-[980px]">
          <HeaderSkeleton />
          <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <PackCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </main>
    </div>
  )
}

/** Team tab: title and two text cards. */
export function TeamSkeleton() {
  return (
    <div className="flex h-full">
      <SidebarSkeleton />
      <main className="min-w-0 flex-1 bg-background px-10 pt-[30px] pb-[50px]">
        <div className="max-w-[980px]">
          <UiSkeleton className="h-[27px] w-52" />
          <UiSkeleton className="mt-2 h-3 w-72" />
          <div className="mt-6">
            <SettingsCardSkeleton inputCount={0} lines={3} />
            <SettingsCardSkeleton inputCount={0} lines={3} />
          </div>
        </div>
      </main>
    </div>
  )
}

/** Settings tab: general card (three fields), backup card (two buttons),
 *  local data card (one line plus four chips), and the save row. */
export function SettingsSkeleton() {
  return (
    <div className="flex h-full">
      <SidebarSkeleton />
      <main className="min-w-0 flex-1 bg-background px-10 pt-[30px] pb-[50px]">
        <div className="max-w-[980px]">
          <UiSkeleton className="h-[27px] w-40" />
          <UiSkeleton className="mt-2 h-3 w-60" />
          <div className="mt-6">
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5">
              <UiSkeleton className="h-[15px] w-28" />
              <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i}>
                    <UiSkeleton className="h-3 w-24" />
                    <UiSkeleton className="mt-[5px] h-9 w-full" />
                  </div>
                ))}
              </div>
            </div>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5">
              <UiSkeleton className="h-[15px] w-24" />
              <UiSkeleton className="mt-3.5 h-3 w-full" />
              <UiSkeleton className="mt-2 h-3 w-[70%]" />
              <div className="mt-4 flex gap-2">
                <UiSkeleton className="h-9 w-44" />
                <UiSkeleton className="h-9 w-48" />
              </div>
            </div>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5">
              <UiSkeleton className="h-[15px] w-32" />
              <UiSkeleton className="mt-3.5 h-3 w-[85%]" />
              <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <UiSkeleton key={i} className="h-[37px] rounded-[9px]" />
                ))}
              </div>
            </div>
          </div>
          <div className="flex justify-end">
            <UiSkeleton className="h-9 w-40" />
          </div>
        </div>
      </main>
    </div>
  )
}

/** Developer (Local storage) tab: title and three text cards with one button. */
export function DeveloperSkeleton() {
  return (
    <div className="flex h-full">
      <SidebarSkeleton />
      <main className="min-w-0 flex-1 bg-background px-10 pt-[30px] pb-[50px]">
        <div className="max-w-[980px]">
          <UiSkeleton className="h-[27px] w-52" />
          <UiSkeleton className="mt-2 h-3 w-64" />
          <div className="mt-6">
            <SettingsCardSkeleton inputCount={0} lines={3} />
            <SettingsCardSkeleton inputCount={0} lines={3} />
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5">
              <UiSkeleton className="h-[15px] w-32" />
              <UiSkeleton className="mt-3.5 h-3 w-[60%]" />
              <UiSkeleton className="mt-4 h-9 w-36" />
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

/** One loading outline per dashboard tab. */
export function ViewSkeleton({ kind }: { kind: DashboardView['kind'] }) {
  switch (kind) {
    case 'favorites':
      return <FavoritesSkeleton />
    case 'others':
      return <OthersSkeleton />
    case 'collection':
      return <CollectionSkeleton />
    case 'shapes':
      return <ShapesSkeleton />
    case 'team':
      return <TeamSkeleton />
    case 'settings':
      return <SettingsSkeleton />
    case 'api':
      return <DeveloperSkeleton />
    default:
      return <DashboardSkeleton />
  }
}

export function EditorSkeleton({ theme = 'light' }: { theme?: 'light' | 'dark' }) {
  return (
    <div className={cn('flex h-full flex-col bg-canvas', theme === 'dark' && 'bg-surface')} data-testid="editor">
      <header className="flex h-12 items-center border-b border-line px-3">
        <UiSkeleton className="size-7 shrink-0" />
        <UiSkeleton className="ml-3 h-[18px] w-45 shrink-0" />
        <div className="ml-auto flex items-center gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <UiSkeleton key={i} className="size-8 shrink-0" />
          ))}
        </div>
      </header>
      <div className="grid flex-1 place-items-center">
        <UiSkeleton className="h-[60%] w-[60%]" />
      </div>
    </div>
  )
}
