import { useEffect, useRef } from 'react'
import { Outlet } from '@tanstack/react-router'
import { useDashboardStore } from '../store/dashboard'
import { useShellStore } from '../store/shell'
import { viewFromPath, useGoToView, useOpenScene } from '../lib/dashboardView'
import { useTheme } from '../lib/useTheme'
import { useBooleanPreference } from '../lib/hooks'
import { useRouterState } from '@tanstack/react-router'
import { SidebarMenu, SidebarMenuItem } from './SidebarMenu'
import { Icon } from './Icon'
import { Input } from './Input'
import { Tooltip } from './Tooltip'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { Avatar, AvatarFallback } from './ui/avatar'
import { CommandPalette, type Command } from './CommandPalette'
import { activeIsWritable, isWritableElement } from '../lib/keyboard'
import { WelcomeTour } from './WelcomeTour'
import { GuidedTour, type TourStep } from './GuidedTour'
import { Modal } from './ui/modal'

/**
 * One row style for every sidebar link, so the library list and the footer
 * tools stay the same height and share the same hover and active colours.
 */
const SIDEBAR_ITEM =
  'flex min-h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium text-side-fg transition-colors outline-none hover:bg-side-hover hover:text-side-fg-strong focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-side-active data-[active=true]:font-semibold data-[active=true]:text-side-active-fg [&_svg]:shrink-0 [&_svg]:text-side-icon data-[active=true]:[&_svg]:text-side-active-icon'

const SIDEBAR_CHIP =
  'ml-auto shrink-0 rounded-full bg-side-chip px-[7px] py-px text-[10.5px] leading-[1.6] font-medium whitespace-nowrap text-side-chip-foreground'

/**
 * The dashboard shell: sidebar, top-level modals and the page slot.
 *
 * It is a layout route, so it mounts once. The page inside <Outlet /> swaps on
 * each route change while the sidebar keeps its DOM and its scroll position.
 */
export function DashboardLayout() {
  const data = useDashboardStore((state) => state.data)
  const busy = useDashboardStore((state) => state.busy)
  const creatingCollection = useDashboardStore((state) => state.creatingCollection)
  const collectionName = useDashboardStore((state) => state.collectionName)
  const collectionQuery = useDashboardStore((state) => state.collectionQuery)
  const renamingCollection = useDashboardStore((state) => state.renamingCollection)

  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const view = viewFromPath(pathname)
  const goToView = useGoToView()
  const openScene = useOpenScene()

  const [theme, setAppTheme] = useTheme()
  const isDark = theme === 'dark'
  const [welcomeTourSeen] = useBooleanPreference('welcomeTourSeen', false)
  const [guidedTourSeen] = useBooleanPreference('guidedTourSeen', false)
  const paletteOpen = useShellStore((state) => state.paletteOpen)
  const docsOpen = useShellStore((state) => state.docsOpen)
  const restoreOpen = useShellStore((state) => state.restoreOpen)
  const showTour = useShellStore((state) => state.showTour)
  const setRestoreOpen = useShellStore((state) => state.setRestoreOpen)
  const startTour = useShellStore((state) => state.startTour)
  const restoreInputRef = useRef<HTMLInputElement>(null)
  const restoreMenuRef = useRef<HTMLDivElement>(null)

  const session = useDashboardStore((state) => state.session)
  const stampThumbnails = useDashboardStore((state) => state.stampThumbnails)
  const createBackup = useDashboardStore((state) => state.createBackup)
  const restoreFromZip = useDashboardStore((state) => state.restoreFromZip)
  const restoreFromFolder = useDashboardStore((state) => state.restoreFromFolder)
  const addCollection = useDashboardStore((state) => state.addCollection)
  const renameCollection = useDashboardStore((state) => state.renameCollection)
  const removeCollection = useDashboardStore((state) => state.removeCollection)
  const createScene = useDashboardStore((state) => state.createScene)

  useEffect(() => {
    if (welcomeTourSeen && !guidedTourSeen) startTour()
  }, [welcomeTourSeen, guidedTourSeen, startTour])

  // A click outside or Escape closes the sidebar restore menu.
  useEffect(() => {
    if (!restoreOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (restoreMenuRef.current?.contains(event.target as Node | null)) return
      setRestoreOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRestoreOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [restoreOpen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        useShellStore.getState().togglePalette()
      }
      if (e.key === '?' && !isWritableElement(e.target) && !activeIsWritable()) {
        e.preventDefault()
        useShellStore.getState().openDocs()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // Card pictures are baked images, so redraw them for the live theme once.
  const lastStamped = useRef<string | null>(null)
  useEffect(() => {
    if (!data?.scenes.length || lastStamped.current === theme) return
    lastStamped.current = theme
    const timer = window.setTimeout(() => void stampThumbnails(), 400)
    return () => window.clearTimeout(timer)
  }, [theme, data?.scenes.length, stampThumbnails])

  if (!data) return null
  const isAdmin = data.workspace.role === 'owner' || data.workspace.role === 'admin'

  const items: Command[] = [
    { id: 'newscene', label: 'New scene', hint: 'Create a blank scene', keywords: 'create new scene add', icon: 'plus', group: 'Actions', shortcut: 'N', action: () => { void (async () => { const id = await createScene(null); if (id) openScene(id) })() } },
    { id: 'newcollection', label: 'New collection', hint: 'Create a collection', keywords: 'create collection folder', icon: 'folder', group: 'Actions', action: () => useDashboardStore.getState().setCreatingCollection(true) },
    { id: 'toggletheme', label: isDark ? 'Switch to light mode' : 'Switch to dark mode', hint: 'Toggle appearance', keywords: 'theme dark light mode', icon: isDark ? 'sun' : 'moon', group: 'Actions', shortcut: 'T', action: () => setAppTheme(isDark ? 'light' : 'dark') },
    { id: 'docs', label: 'Documentation', hint: 'Shortcuts and reference', keywords: 'help docs shortcuts', icon: 'keyboard', group: 'Actions', shortcut: '?', action: () => useShellStore.getState().openDocs() },
    { id: 'createbackup', label: 'Create backup', hint: 'ZIP of all local data', keywords: 'backup export save zip all data', icon: 'archive', group: 'Backup', action: () => void createBackup() },
    { id: 'restorebackup', label: 'Restore backup', hint: 'From a ZIP file or a folder', keywords: 'restore import backup zip folder', icon: 'upload', group: 'Backup', action: () => restoreInputRef.current?.click() },
    { id: 'palette', label: 'Command palette', hint: 'This palette', keywords: 'command palette search', icon: 'search', group: 'Actions', shortcut: '⌘K', action: () => useShellStore.getState().openPalette() },
    { id: 'viewall', label: 'All scenes', hint: `${data.scenes.length} scenes`, keywords: 'view all scenes', icon: 'grid', group: 'Views', action: () => goToView({ kind: 'all' }) },
    { id: 'viewfav', label: 'Favorites', hint: `${data.scenes.filter((s) => s.favorite).length} scenes`, keywords: 'view favorites starred', icon: 'star', group: 'Views', action: () => goToView({ kind: 'favorites' }) },
    { id: 'viewshapes', label: 'Shapes library', hint: `${data.libraries.length} shape packs`, keywords: 'shapes library saved packs reuse', icon: 'library', group: 'Views', action: () => goToView({ kind: 'shapes' }) },
    { id: 'viewsettings', label: 'Settings', hint: 'App settings', keywords: 'settings preferences', icon: 'settings', group: 'Views', action: () => goToView({ kind: 'settings' }) },
    { id: 'viewteam', label: 'Team', hint: 'Local workspace', keywords: 'team people', icon: 'team', group: 'Views', action: () => goToView({ kind: 'team' }) },
    { id: 'viewdev', label: 'Developer', hint: 'Local storage info', keywords: 'developer storage', icon: 'code', group: 'Views', action: () => goToView({ kind: 'api' }) },
    ...data.collections.map((c) => ({
      id: `collection-${c.id}`,
      label: c.name,
      hint: `${c.sceneCount} scene${c.sceneCount === 1 ? '' : 's'}`,
      keywords: `collection ${c.name}`,
      icon: 'folder',
      group: 'Collections',
      action: () => goToView({ kind: 'collection', id: c.id }),
    })),
    ...data.scenes.map((s) => ({
      id: `scene-${s.id}`,
      label: s.title || 'Untitled',
      hint: s.favorite ? 'Favorite' : 'Scene',
      keywords: `scene ${s.title}`,
      icon: 'edit',
      group: 'Scenes',
      action: () => openScene(s.id),
    })),
  ]

  const tourSteps: TourStep[] = [
    { target: '[data-tour="sidebar"]', title: 'Your workspace', body: 'Navigate scenes, favorites, collections, and settings here.' },
    { target: '[data-tour="new-scene"]', title: 'New scene', body: 'Create a blank scene to start drawing.' },
    { target: '[data-tour="search"]', title: 'Search', body: 'Filter scenes by title.' },
    { target: '[data-tour="command-palette"]', title: 'Command palette', body: 'Press Cmd/Ctrl+K to search commands, scenes, and collections.' },
    { target: '[data-tour="collections"]', title: 'Collections', body: 'Group scenes into collections.' },
    { target: '[data-tour="theme"]', title: 'Theme', body: 'Toggle light and dark mode.' },
  ]

  return (
    <div className="grid min-h-screen grid-cols-[248px_minmax(0,1fr)] bg-background">
      <aside className="sticky top-0 flex h-screen flex-col gap-4 overflow-y-auto border-r border-side-line bg-side-bg px-3.5 py-[18px]" data-tour="sidebar">
        <div className="flex items-center gap-[9px] px-2">
          <span className="grid place-items-center text-accent">
            <img src="/icons/icon-32.png" alt="Inkflow" width="26" height="26" style={{ borderRadius: '50%' }} />
          </span>
          <span className="text-lg font-semibold tracking-[-0.02em] text-side-fg-strong">Inkflow</span>
          <Tooltip label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} side="bottom">
            <IconButton
              variant="default"
              size="lg"
              data-tour="theme"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle dark mode"
              onClick={() => setAppTheme(isDark ? 'light' : 'dark')}
            >
              <Icon name={isDark ? 'sun' : 'moon'} size={18} />
            </IconButton>
          </Tooltip>
        </div>

        <nav aria-label="Library" className="flex flex-col gap-0.5">
          <button className={SIDEBAR_ITEM} aria-current={view.kind === 'all' ? 'page' : undefined} data-active={view.kind === 'all'} onClick={() => goToView({ kind: 'all' })}>
            <Icon name="grid" /> <span className="truncate">All scenes</span>
            {data.scenes.length > 0 && (
              <span className={SIDEBAR_CHIP}>{data.scenes.length} {data.scenes.length === 1 ? 'scene' : 'scenes'}</span>
            )}
          </button>
          <button className={SIDEBAR_ITEM} aria-current={view.kind === 'favorites' ? 'page' : undefined} data-active={view.kind === 'favorites'} onClick={() => goToView({ kind: 'favorites' })}>
            <Icon name="star" /> <span className="truncate">Favorites</span>
            {data.scenes.filter((s) => s.favorite).length > 0 && (
              <span className={SIDEBAR_CHIP}>
                {data.scenes.filter((s) => s.favorite).length} favorite{data.scenes.filter((s) => s.favorite).length === 1 ? '' : 's'}
              </span>
            )}
          </button>
          <button className={SIDEBAR_ITEM} aria-current={view.kind === 'shapes' ? 'page' : undefined} data-active={view.kind === 'shapes'} onClick={() => goToView({ kind: 'shapes' })}>
            <Icon name="library" /> <span className="truncate">Shapes</span>
            {data.libraries.length > 0 && (
              <span className={SIDEBAR_CHIP}>
                {data.libraries.length} pack{data.libraries.length === 1 ? '' : 's'}
              </span>
            )}
          </button>
        </nav>

        <div className="flex flex-col" data-tour="collections">
          <div className="flex h-8 items-center justify-between pr-1.5 pl-2.5 text-[10.5px] font-semibold tracking-[0.08em] text-side-icon uppercase">
            <span>Collections</span>
            {isAdmin && (
              <Tooltip label="New collection" side="right">
                <IconButton variant="ghost" size="sm" className="rounded-md" title="New collection" aria-label="New collection" aria-expanded={creatingCollection} onClick={() => useDashboardStore.getState().setCreatingCollection(!creatingCollection)}>
                  <Icon name="plus" size={15} />
                </IconButton>
              </Tooltip>
            )}
          </div>
          {creatingCollection && (
            <form className="flex items-center gap-1.5 pt-1 pr-0.5 pb-2 pl-0.5 [&_input]:h-8 [&_input]:min-w-0 [&_input]:flex-1 [&_input]:text-[12.5px] [&_button]:h-8 [&_button]:shrink-0 [&_button]:rounded-md [&_button]:bg-accent [&_button]:px-3 [&_button]:text-xs [&_button]:font-medium [&_button]:text-white [&_button]:disabled:opacity-50" onSubmit={(e) => { e.preventDefault(); if (collectionName.trim()) void addCollection(collectionName.trim()) }}>
              <Input autoFocus value={collectionName} onChange={(e) => useDashboardStore.getState().setCollectionName(e.target.value)} placeholder="Collection name" aria-label="Collection name" maxLength={60} />
              <button disabled={busy || !collectionName.trim()}>Add</button>
            </form>
          )}
          {data.collections.length > 4 && (
            <label className="mb-1.5 flex items-center gap-1.5 px-0.5 [&_input]:h-7 [&_input]:flex-1 [&_input]:text-xs">
              <Icon name="search" size={13} />
              <Input value={collectionQuery} onChange={(e) => useDashboardStore.getState().setCollectionQuery(e.target.value)} placeholder="Search collections" />
            </label>
          )}
          <div className="flex max-h-80 w-full flex-col gap-px overflow-y-auto">
            {data.collections.length === 0 && !creatingCollection && (
              <p className="px-2.5 py-1.5 text-[11.5px] leading-snug text-side-icon">No collections yet.</p>
            )}
            {data.collections
              .filter((c) => c.name.toLowerCase().includes(collectionQuery.trim().toLowerCase()))
              .map((collection) => (
              <div key={collection.id} className="group flex w-full items-center gap-0.5">
                {renamingCollection?.id === collection.id ? (
                  <form className="absolute inset-x-0 bottom-0 flex gap-1.5 border-t border-line bg-paper p-2.5 [&_input]:flex-1 [&_input]:min-w-0 [&_input]:rounded-md [&_input]:border [&_input]:border-line [&_input]:px-[9px] [&_input]:py-[7px] [&_input]:text-[13px] [&_button]:rounded-md [&_button]:bg-accent [&_button]:px-3 [&_button]:text-xs [&_button]:text-white flex" onSubmit={(e) => { e.preventDefault(); void renameCollection(collection.id, renamingCollection.name) }}>
                    <Input autoFocus value={renamingCollection.name} onChange={(e) => useDashboardStore.getState().setRenamingCollection({ id: collection.id, name: e.target.value })} maxLength={60} />
                    <button disabled={busy || !renamingCollection.name.trim()}>Save</button>
                    <button type="button" className="inline-flex h-6 shrink-0 items-center justify-center gap-1.5 rounded-md px-[7px] text-xs whitespace-nowrap text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => useDashboardStore.getState().setRenamingCollection(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <button className={`${SIDEBAR_ITEM} pr-1`} data-active={view.kind === 'collection' && view.id === collection.id} aria-current={view.kind === 'collection' && view.id === collection.id ? 'page' : undefined} onClick={() => goToView({ kind: 'collection', id: collection.id })}>
                      <Icon name="folder" size={15} /> <span className="truncate">{collection.name}</span>
                      {collection.sceneCount > 0 && (
                        <span className={SIDEBAR_CHIP}>
                          {collection.sceneCount} scene{collection.sceneCount === 1 ? '' : 's'}
                        </span>
                      )}
                    </button>
                    {isAdmin && (
                      <SidebarMenu
                        trigger={
                          <IconButton variant="ghost" size="sm" className="rounded-full opacity-60 hover:opacity-100" title="Collection actions" aria-label="Collection actions">
                            <Icon name="dots" size={15} />
                          </IconButton>
                        }
                      >
                        <SidebarMenuItem
                          icon={<Icon name="edit" size={14} />}
                          onSelect={() => useDashboardStore.getState().setRenamingCollection({ id: collection.id, name: collection.name })}
                        >
                          Rename
                        </SidebarMenuItem>
                        <SidebarMenuItem
                          icon={<Icon name="trash" size={14} />}
                          danger
                          onSelect={() => {
                            if (!confirm(`Delete collection “${collection.name}”? Scenes stay in All scenes.`)) return
                            void removeCollection(collection.id).then(() => {
                              if (view.kind === 'collection' && view.id === collection.id) goToView({ kind: 'all' })
                            })
                          }}
                        >
                          Delete
                        </SidebarMenuItem>
                      </SidebarMenu>
                    )}
                  </>
                )}
              </div>
            ))}
            <div className="flex w-full items-center">
              <button
                className={SIDEBAR_ITEM}
                data-active={view.kind === 'others'}
                aria-current={view.kind === 'others' ? 'page' : undefined}
                onClick={() => goToView({ kind: 'others' })}
              >
                <Icon name="folder" size={15} /> <span className="truncate">Others</span>
                {data.scenes.filter((s) => s.collectionId === null).length > 0 && (
                  <span className={SIDEBAR_CHIP}>
                    {data.scenes.filter((s) => s.collectionId === null).length} scene
                    {data.scenes.filter((s) => s.collectionId === null).length === 1 ? '' : 's'}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="mt-auto flex flex-col gap-0.5 border-t border-side-line pt-2.5">
          <button className={SIDEBAR_ITEM} onClick={() => void createBackup()} disabled={busy}>
            <Icon name="download" /> <span className="truncate">Create backup</span>
          </button>
          <div className="relative" ref={restoreMenuRef}>
            <button
              className={`${SIDEBAR_ITEM} justify-between`}
              onClick={() => setRestoreOpen(!restoreOpen)}
              disabled={busy}
              aria-expanded={restoreOpen}
              aria-haspopup="menu"
            >
              <Icon name="upload" /> <span className="truncate">Restore backup</span>
              <Icon name="chevDown" size={14} className="ml-auto text-side-icon" />
            </button>
            {restoreOpen && (
              <div className="min-w-[190px] rounded-[10px] border border-line bg-paper p-[5px] shadow-[0_14px_34px_-12px_rgba(20,20,30,0.28)] absolute bottom-[calc(100%+6px)] left-0 z-40 min-w-[200px]" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { setRestoreOpen(false); restoreInputRef.current?.click() }}>
                  <Icon name="archive" size={15} /> Backup ZIP file
                </button>
                <button type="button" className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { setRestoreOpen(false); void restoreFromFolder() }}>
                  <Icon name="folder" size={15} /> Backup folder
                </button>
              </div>
            )}
          </div>
          <button className={SIDEBAR_ITEM} data-active={view.kind === 'team'} aria-current={view.kind === 'team' ? 'page' : undefined} onClick={() => goToView({ kind: 'team' })}>
            <Icon name="team" /> <span className="truncate">Team</span>
          </button>
          <button className={SIDEBAR_ITEM} data-active={view.kind === 'api'} aria-current={view.kind === 'api' ? 'page' : undefined} onClick={() => goToView({ kind: 'api' })}>
            <Icon name="code" /> <span className="truncate">Developer</span>
          </button>
          <button className={SIDEBAR_ITEM} data-active={view.kind === 'settings'} aria-current={view.kind === 'settings' ? 'page' : undefined} onClick={() => goToView({ kind: 'settings' })}>
            <Icon name="settings" /> <span className="truncate">Settings</span>
          </button>
        </div>

        <div className="flex items-center gap-2 border-t border-side-line px-1.5 pt-2.5 pb-1">
          <Avatar className="size-7 shrink-0 border-2 border-paper"><AvatarFallback className="bg-accent text-[11px] text-white">{session.user?.name?.slice(0, 1).toUpperCase() || 'Y'}</AvatarFallback></Avatar>
          <div className="flex min-w-0 flex-1 flex-col leading-tight">
            <strong className="truncate text-[13px] font-semibold text-side-fg-strong">{session.user?.name || 'Local preview'}</strong>
            <span className="truncate text-[11.5px] text-side-icon">{session.user?.email || 'Stored on this device'}</span>
          </div>
          {session.mode === 'freebuff' ? (
            <form method="post" action="/auth/freebuff/signout" className="shrink-0">
              <button className="inline-flex h-6 shrink-0 items-center justify-center rounded-md px-[7px] text-xs whitespace-nowrap text-side-fg transition-colors hover:bg-side-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" title="Sign out">Sign out</button>
            </form>
          ) : (
            <span className="shrink-0 rounded-full bg-side-chip px-2 py-0.5 text-[11px] whitespace-nowrap text-side-chip-foreground">Local</span>
          )}
        </div>
      </aside>

      <main className="min-w-0 px-10 pt-[30px] pb-[50px]">
        <Outlet />
      </main>

      <input
        ref={restoreInputRef}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void restoreFromZip(file)
          event.target.value = ''
        }}
      />
      <CommandPalette open={paletteOpen} onClose={() => useShellStore.getState().closePalette()} items={items} />
      <WelcomeTour onFinish={() => startTour()} />
      <GuidedTour
        open={showTour}
        onClose={() => useShellStore.getState().endTour()}
        steps={tourSteps}
      />
      <Modal open={docsOpen} onClose={() => useShellStore.getState().closeDocs()} title="Documentation">
        <h2>Documentation</h2>
        <p className="text-muted text-xs">Keyboard shortcuts and command reference.</p>
        <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
          {[
            ['Cmd/Ctrl + K', 'Command palette'],
            ['?', 'This documentation'],
            ['Cmd/Ctrl + Z', 'Undo'], ['Cmd/Ctrl + Shift + Z', 'Redo'],
          ].map(([key, action]) => (
            <div key={key} className="flex items-center gap-2 text-xs [&_kbd]:min-w-11 [&_kbd]:rounded-[5px] [&_kbd]:border [&_kbd]:border-line [&_kbd]:bg-surface [&_kbd]:px-1.5 [&_kbd]:py-px [&_kbd]:text-center [&_kbd]:text-[10.5px]"><kbd>{key}</kbd><span>{action}</span></div>
          ))}
        </div>
        <div className="mt-[18px] flex justify-end gap-2"><Button variant="ghost" onClick={() => useShellStore.getState().closeDocs()}>Close</Button></div>
      </Modal>
    </div>
  )
}
