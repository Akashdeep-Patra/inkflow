import { useCallback, useMemo, useRef, useState } from 'react'
import { useEffect } from 'react'
import type { DashboardView } from '@/client/routes-types'
import { SidebarMenu, SidebarMenuItem } from './SidebarMenu'
import type { LibraryItem, SceneMeta, Session, WorkspaceData } from '../../shared/types'
import { api } from '../api'
import { download, renderSceneSvg, sceneThumbnail } from '../lib/render'
import { backupFileName, backupToZip, parseBackupFromFolder, parseBackupZip, type BackupPayload } from '../lib/backup'
import { canvasBackground, type Theme } from '../lib/theme'
import { useTheme } from '../lib/useTheme'
import { getPreferences, setPreferences } from '../lib/preferences'
import { useBooleanPreference } from '../lib/hooks'
import { Icon } from './Icon'
import { WelcomeTour } from './WelcomeTour'
import { GuidedTour } from './GuidedTour'
import type { TourStep } from './GuidedTour'
import { Select } from './Select'
import { CommandPalette, type Command } from './CommandPalette'
import { Menu } from './Menu'
import { Input } from './Input'
import { Tooltip } from './Tooltip'
import { Card, CardContent } from './Card'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { Modal } from './ui/modal'
import { Avatar, AvatarFallback } from './ui/avatar'

/**
 * One row style for every sidebar link, so the library list and the footer
 * tools stay the same height and share the same hover and active colours.
 */
const SIDEBAR_ITEM =
  'flex min-h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium text-side-fg transition-colors outline-none hover:bg-side-hover hover:text-side-fg-strong focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-side-active data-[active=true]:font-semibold data-[active=true]:text-side-active-fg [&_svg]:shrink-0 [&_svg]:text-side-icon data-[active=true]:[&_svg]:text-side-active-icon'

const SIDEBAR_CHIP =
  'ml-auto shrink-0 rounded-full bg-side-chip px-[7px] py-px text-[10.5px] leading-[1.6] font-medium whitespace-nowrap text-side-chip-foreground'


export function Dashboard({
  session,
  data,
  view,
  onViewChange,
  onOpenScene,
  onRefresh,
  onWorkspaceChange,
}: {
  session: Session
  data: WorkspaceData
  view: DashboardView
  onViewChange: (view: DashboardView) => void
  onOpenScene: (id: string) => void
  onRefresh: () => Promise<void> | void
  onWorkspaceChange: (id: string) => void
}) {
  const setView = onViewChange
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [creatingCollection, setCreatingCollection] = useState(false)
  const [collectionName, setCollectionName] = useState('')
  const [collectionQuery, setCollectionQuery] = useState('')
  const [packQuery, setPackQuery] = useState('')
  const [renamingCollection, setRenamingCollection] = useState<{ id: string; name: string } | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const [, setApiKeys] = useState<Array<{ id: string; name: string; prefix: string; secret?: string }>>([])
  const [, setLogs] = useState<Array<{ id: string; actorName: string; action: string; target: string; createdAt: number }>>([])
  // Settings draft. Name and grid are workspace settings (IndexedDB).
  // Theme is NOT kept here: it lives only in the live theme store
  // (useTheme / setTheme), so this form can never show a stale value.
  const [settings, setSettings] = useState({
    name: data.workspace.name,
    grid: data.settings.gridSize,
  })
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  useEffect(() => {
    setSettings({ name: data.workspace.name, grid: data.settings.gridSize })
  }, [data.workspace.id, data.workspace.name, data.settings.gridSize])
  // The draft is ready as soon as the workspace data arrives. Guarding the
  // settings view on a click-only flag left direct loads of /settings blank.
  useEffect(() => {
    if (view.kind === 'settings') setSettingsLoaded(true)
  }, [view.kind])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [guidedTourSeen, setGuidedTourSeen] = useBooleanPreference('guidedTourSeen', false)
  const [welcomeTourSeen, setWelcomeTourSeen] = useBooleanPreference('welcomeTourSeen', false)
  const [showTour, setShowTour] = useState(false)
  useEffect(() => {
    if (welcomeTourSeen && !guidedTourSeen) setShowTour(true)
  }, [welcomeTourSeen, guidedTourSeen])
  const [docsOpen, setDocsOpen] = useState(false)
  const restoreInputRef = useRef<HTMLInputElement>(null)
  const [restoreOpen, setRestoreOpen] = useState(false)
  // The sidebar and the Settings card each own a menu, so one click opens one.
  const [settingsRestoreOpen, setSettingsRestoreOpen] = useState(false)
  const restoreMenuRef = useRef<HTMLDivElement>(null)
  const settingsRestoreMenuRef = useRef<HTMLDivElement>(null)
  // A click outside or Escape closes the open restore menu.
  useEffect(() => {
    if (!restoreOpen && !settingsRestoreOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (restoreMenuRef.current?.contains(target) || settingsRestoreMenuRef.current?.contains(target)) return
      setRestoreOpen(false)
      setSettingsRestoreOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setRestoreOpen(false)
      setSettingsRestoreOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [restoreOpen, settingsRestoreOpen])
  const [thumbTick, setThumbTick] = useState(0)
  const [theme, setAppTheme] = useTheme()
  const isDark = theme === 'dark'
  const themeRef = useRef(theme)
  themeRef.current = theme
  const redrawnForRef = useRef<string | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
      if (e.key === '?' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault()
        setDocsOpen(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const flash = (message: string) => {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 2600)
  }

  const run = async (action: () => Promise<unknown>, message?: string) => {
    setBusy(true)
    setError('')
    try {
      await action()
      await onRefresh()
      if (message) flash(message)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const scenes = useMemo(() => {
    const term = query.trim().toLowerCase()
    return data.scenes
      .filter((scene) => {
        if (view.kind === 'favorites' && !scene.favorite) return false
        if (view.kind === 'collection' && scene.collectionId !== view.id) return false
        if (view.kind === 'others' && scene.collectionId !== null) return false
        if (term && !scene.title.toLowerCase().includes(term)) return false
        return true
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [data.scenes, query, view])

  const activeCollection = view.kind === 'collection' ? data.collections.find((c) => c.id === view.id) : null
  const heading =
    view.kind === 'favorites' ? 'Favorites' : view.kind === 'collection' ? activeCollection?.name ?? 'Collection' : view.kind === 'others' ? 'Others' : 'All scenes'

  async function createScene() {
    await run(async () => {
      const collectionId = view.kind === 'collection' ? view.id : null
      const result = await api.createScene({ title: 'Untitled', collectionId })
      onOpenScene(result.scene.id)
    })
  }

  async function createCollection(event: React.FormEvent) {
    event.preventDefault()
    if (!collectionName.trim()) return
    await run(async () => {
      await api.createCollection(collectionName.trim())
      setCollectionName('')
      setCreatingCollection(false)
    }, 'Collection created.')
  }

  async function renameCollection(id: string, name: string) {
    const value = name.trim()
    if (!value) return
    await run(async () => {
      await api.renameCollection(id, value)
      setRenamingCollection(null)
    }, 'Collection renamed.')
  }

  const packs = useMemo(() => {
    const term = packQuery.trim().toLowerCase()
    return data.libraries.filter((item) => !term || item.name.toLowerCase().includes(term))
  }, [data.libraries, packQuery])

  async function usePack(item: LibraryItem) {
    await run(async () => {
      const elements = item.elements.map((el) => ({ ...el, id: crypto.randomUUID() }))
      // Give the new card a picture right away, so it never opens as a blank card.
      const thumbnail = await sceneThumbnail(elements, canvasBackground())
      const result = await api.createScene({ title: item.name, thumbnail, content: { elements, appState: {} } })
      onOpenScene(result.scene.id)
    })
  }

  async function removePack(item: LibraryItem) {
    if (!confirm(`Delete “${item.name}” from the shapes library?`)) return
    await run(async () => {
      await api.deleteLibrary(item.id)
    }, 'Shape pack deleted.')
  }

  // Card pictures are baked images, so they must be redrawn for the theme on
  // screen. The guard is per session, never a stored flag: one bad save used
  // to poison localStorage and pictures stayed wrong forever. Redraw when the
  // theme last baked differs from the live theme, then remember this session.
  const stampThumbnailTheme = useCallback(async () => {
    const want = themeRef.current
    const background = canvasBackground()
    for (const scene of data.scenes) {
      try {
        const full = await api.scene(scene.id)
        const thumbnail = await sceneThumbnail(full.scene.content.elements, background)
        if (!thumbnail) continue
        await api.updateScene(scene.id, { thumbnail })
      } catch {
        /* keep the old picture */
      }
    }
    if (themeRef.current !== want) return false
    redrawnForRef.current = want
    await onRefresh()
    setThumbTick((value) => value + 1)
    return true
  }, [data.scenes, onRefresh])

  useEffect(() => {
    if (!data.scenes.length) return
    if (redrawnForRef.current === theme) return
    let live = true
    const timer = window.setTimeout(() => {
      void stampThumbnailTheme().then((ok) => {
        if (ok && live) setThumbTick((value) => value + 1)
      })
    }, 400)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [data.scenes, stampThumbnailTheme, theme])

  async function createBackup() {
    await run(async () => {
      const payload = await api.exportBackup()
      const { blob, manifest } = await backupToZip(payload)
      download(backupFileName(), blob, 'application/zip')
      flash(`Backup saved: ${manifest.counts.scenes} scenes, ${manifest.counts.libraries} shape packs.`)
    })
  }

  async function restoreBackup(payload: BackupPayload, from: string) {
    if (!confirm(`Restore ${from}? This replaces all local scenes, shapes and settings.`)) return
    let restored = 0
    let done = false
    await run(async () => {
      const result = await api.restoreBackup(payload)
      restored = result.scenes
      done = true
    })
    if (!done) return
    flash(`Restored ${restored} scenes. Reloading…`)
    window.setTimeout(() => window.location.reload(), 900)
  }

  async function restoreFromZip(file: File) {
    try {
      const payload = await parseBackupZip(file)
      await restoreBackup(payload, 'this backup')
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Could not read the backup.')
    }
  }

  async function restoreFromFolder() {
    try {
      const handle = await (window as any).showDirectoryPicker()
      const payload = await parseBackupFromFolder(handle)
      await restoreBackup(payload, 'this folder')
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') flash(e instanceof Error ? e.message : 'Could not read that folder.')
    }
  }

  function restoreZip() {
    setRestoreOpen(false)
    setSettingsRestoreOpen(false)
    restoreInputRef.current?.click()
  }

  function restoreFolder() {
    setRestoreOpen(false)
    setSettingsRestoreOpen(false)
    void restoreFromFolder()
  }

  async function toggleFavorite(scene: SceneMeta) {
    await run(async () => {
      await api.updateScene(scene.id, { favorite: !scene.favorite })
    })
  }

  async function openTeam() {
    setView({ kind: 'team' })
    await run(async () => {
      const [members] = await Promise.all([api.workspace(), api.logs().then((r) => setLogs(r.logs))])
      if (members) setLogs((current) => current)
    })
  }

  async function loadApiKeys() {
    setView({ kind: 'api' })
    try {
      const [keys, logData] = await Promise.all([api.apiKeys(), api.logs()])
      setApiKeys(keys.keys)
      setLogs(logData.logs)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load API keys.')
    }
  }

  function openSettings() {
    setSettings({
      name: data.workspace.name,
      grid: data.settings.gridSize,
    })
    setSettingsLoaded(true)
    setView({ kind: 'settings' })
  }

  async function saveSettings() {
    await run(async () => {
      await api.updateWorkspace({
        name: settings.name,
        theme,
        gridSize: settings.grid,
      })
    }, 'Settings saved.')
  }

  const isAdmin = data.workspace.role === 'owner' || data.workspace.role === 'admin'

  const items: Command[] = [
    // Actions
    { id: 'newscene', label: 'New scene', hint: 'Create a blank scene', keywords: 'create new scene add', icon: 'plus', group: 'Actions', shortcut: 'N', action: () => { void (async () => { const r = await api.createScene({ title: 'Untitled' }); onOpenScene?.(r.scene.id) })() } },
    { id: 'newcollection', label: 'New collection', hint: 'Create a collection', keywords: 'create collection folder', icon: 'folder', group: 'Actions', action: () => setCreatingCollection(true) },
    { id: 'toggletheme', label: isDark ? 'Switch to light mode' : 'Switch to dark mode', hint: 'Toggle appearance', keywords: 'theme dark light mode', icon: isDark ? 'sun' : 'moon', group: 'Actions', shortcut: 'T', action: () => setAppTheme(isDark ? 'light' : 'dark') },
    { id: 'docs', label: 'Documentation', hint: 'Shortcuts and reference', keywords: 'help docs shortcuts', icon: 'keyboard', group: 'Actions', shortcut: '?', action: () => setDocsOpen(true) },
    { id: 'createbackup', label: 'Create backup', hint: 'ZIP of all local data', keywords: 'backup export save zip all data', icon: 'archive', group: 'Backup', action: () => void createBackup() },
    { id: 'restorebackup', label: 'Restore backup', hint: 'From a ZIP file or a folder', keywords: 'restore import backup zip folder', icon: 'upload', group: 'Backup', action: () => setRestoreOpen(true) },
    { id: 'palette', label: 'Command palette', hint: 'This palette', keywords: 'command palette search', icon: 'search', group: 'Actions', shortcut: '⌘K', action: () => setPaletteOpen(true) },
    // Views
    { id: 'viewall', label: 'All scenes', hint: `${data.scenes.length} scenes`, keywords: 'view all scenes', icon: 'grid', group: 'Views', action: () => setView({ kind: 'all' }) },
    { id: 'viewfav', label: 'Favorites', hint: `${data.scenes.filter((s) => s.favorite).length} scenes`, keywords: 'view favorites starred', icon: 'star', group: 'Views', action: () => setView({ kind: 'favorites' }) },
    { id: 'viewshapes', label: 'Shapes library', hint: `${data.libraries.length} shape packs`, keywords: 'shapes library saved packs reuse', icon: 'library', group: 'Views', action: () => setView({ kind: 'shapes' }) },
    { id: 'viewsettings', label: 'Settings', hint: 'App settings', keywords: 'settings preferences', icon: 'settings', group: 'Views', action: () => openSettings() },
    { id: 'viewteam', label: 'Team', hint: 'Local workspace', keywords: 'team people', icon: 'team', group: 'Views', action: () => setView({ kind: 'team' }) },
    { id: 'viewdev', label: 'Developer', hint: 'Local storage info', keywords: 'developer storage', icon: 'code', group: 'Views', action: () => setView({ kind: 'api' }) },
    // Collections
    ...data.collections.map((c) => ({
      id: `collection-${c.id}`,
      label: c.name,
      hint: `${c.sceneCount} scene${c.sceneCount === 1 ? '' : 's'}`,
      keywords: `collection ${c.name}`,
      icon: 'folder',
      group: 'Collections',
      action: () => setView({ kind: 'collection', id: c.id }),
    })),
    // Scenes
    ...data.scenes.map((s) => ({
      id: `scene-${s.id}`,
      label: s.title || 'Untitled',
      hint: s.favorite ? 'Favorite' : 'Scene',
      keywords: `scene ${s.title}`,
      icon: 'edit',
      group: 'Scenes',
      action: () => onOpenScene?.(s.id),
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
          <button className={SIDEBAR_ITEM} aria-current={view.kind === 'all' ? 'page' : undefined} data-active={view.kind === 'all'} onClick={() => setView({ kind: 'all' })}>
            <Icon name="grid" /> <span className="truncate">All scenes</span>
            {data.scenes.length > 0 && (
              <span className={SIDEBAR_CHIP}>{data.scenes.length} {data.scenes.length === 1 ? 'scene' : 'scenes'}</span>
            )}
          </button>
          <button className={SIDEBAR_ITEM} aria-current={view.kind === 'favorites' ? 'page' : undefined} data-active={view.kind === 'favorites'} onClick={() => setView({ kind: 'favorites' })}>
            <Icon name="star" /> <span className="truncate">Favorites</span>
            {data.scenes.filter((s) => s.favorite).length > 0 && (
              <span className={SIDEBAR_CHIP}>
                {data.scenes.filter((s) => s.favorite).length} favorite{data.scenes.filter((s) => s.favorite).length === 1 ? '' : 's'}
              </span>
            )}
          </button>
          <button className={SIDEBAR_ITEM} aria-current={view.kind === 'shapes' ? 'page' : undefined} data-active={view.kind === 'shapes'} onClick={() => setView({ kind: 'shapes' })}>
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
                <IconButton variant="ghost" size="sm" className="rounded-md" title="New collection" aria-label="New collection" aria-expanded={creatingCollection} onClick={() => setCreatingCollection((v) => !v)}>
                  <Icon name="plus" size={15} />
                </IconButton>
              </Tooltip>
            )}
          </div>
          {creatingCollection && (
            <form className="flex items-center gap-1.5 pt-1 pr-0.5 pb-2 pl-0.5 [&_input]:h-8 [&_input]:min-w-0 [&_input]:flex-1 [&_input]:text-[12.5px] [&_button]:h-8 [&_button]:shrink-0 [&_button]:rounded-md [&_button]:bg-accent [&_button]:px-3 [&_button]:text-xs [&_button]:font-medium [&_button]:text-white [&_button]:disabled:opacity-50" onSubmit={(e) => void createCollection(e)}>
              <Input autoFocus value={collectionName} onChange={(e) => setCollectionName(e.target.value)} placeholder="Collection name" aria-label="Collection name" maxLength={60} />
              <button disabled={busy || !collectionName.trim()}>Add</button>
            </form>
          )}
          {data.collections.length > 4 && (
            <label className="mb-1.5 flex items-center gap-1.5 px-0.5 [&_input]:h-7 [&_input]:flex-1 [&_input]:text-xs">
              <Icon name="search" size={13} />
              <Input value={collectionQuery} onChange={(e) => setCollectionQuery(e.target.value)} placeholder="Search collections" />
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
                    <Input autoFocus value={renamingCollection.name} onChange={(e) => setRenamingCollection({ id: collection.id, name: e.target.value })} maxLength={60} />
                    <button disabled={busy || !renamingCollection.name.trim()}>Save</button>
                    <button type="button" className="inline-flex h-6 shrink-0 items-center justify-center gap-1.5 rounded-md px-[7px] text-xs whitespace-nowrap text-foreground transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-50" onClick={() => setRenamingCollection(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <button className={`${SIDEBAR_ITEM} pr-1`} data-active={view.kind === 'collection' && view.id === collection.id} aria-current={view.kind === 'collection' && view.id === collection.id ? 'page' : undefined} onClick={() => setView({ kind: 'collection', id: collection.id })}>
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
                          onSelect={() => setRenamingCollection({ id: collection.id, name: collection.name })}
                        >
                          Rename
                        </SidebarMenuItem>
                        <SidebarMenuItem
                          icon={<Icon name="trash" size={14} />}
                          danger
                          onSelect={() => {
                            if (!confirm(`Delete collection “${collection.name}”? Scenes stay in All scenes.`)) return
                            void run(async () => {
                              await api.deleteCollection(collection.id)
                              if (view.kind === 'collection' && view.id === collection.id) setView({ kind: 'all' })
                            }, 'Collection deleted.')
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
                onClick={() => setView({ kind: 'others' })}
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
              onClick={() => setRestoreOpen((v) => !v)}
              disabled={busy}
              aria-expanded={restoreOpen}
              aria-haspopup="menu"
            >
              <Icon name="upload" /> <span className="truncate">Restore backup</span>
              <Icon name="chevDown" size={14} className="ml-auto text-side-icon" />
            </button>
            {restoreOpen && (
              <div className="min-w-[190px] rounded-[10px] border border-line bg-paper p-[5px] shadow-[0_14px_34px_-12px_rgba(20,20,30,0.28)] absolute bottom-[calc(100%+6px)] left-0 z-40 min-w-[200px]" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => restoreZip()}>
                  <Icon name="archive" size={15} /> Backup ZIP file
                </button>
                <button type="button" className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => restoreFolder()}>
                  <Icon name="folder" size={15} /> Backup folder
                </button>
              </div>
            )}
          </div>
          <button className={SIDEBAR_ITEM} data-active={view.kind === 'team'} aria-current={view.kind === 'team' ? 'page' : undefined} onClick={() => void openTeam()}>
            <Icon name="team" /> <span className="truncate">Team</span>
          </button>
          <button className={SIDEBAR_ITEM} data-active={view.kind === 'api'} aria-current={view.kind === 'api' ? 'page' : undefined} onClick={() => void loadApiKeys()}>
            <Icon name="code" /> <span className="truncate">Developer</span>
          </button>
          <button className={SIDEBAR_ITEM} data-active={view.kind === 'settings'} aria-current={view.kind === 'settings' ? 'page' : undefined} onClick={openSettings}>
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
        {(view.kind === 'all' || view.kind === 'favorites' || view.kind === 'collection' || view.kind === 'others') && (
          <>
            <header className="mb-6 flex flex-wrap items-end justify-between gap-5 [&_h1]:text-[27px] [&_h1]:font-semibold [&_p]:mt-[3px]">
              <div>
                <h1>{heading}</h1>
                <p className="text-muted text-xs">{scenes.length} scene{scenes.length === 1 ? '' : 's'} · saved on this device</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Tooltip label="Documentation (?)" side="bottom">
                  <IconButton variant="default" size="lg" title="Documentation (?)" aria-label="Documentation" onClick={() => setDocsOpen(true)}>
                    <Icon name="keyboard" />
                  </IconButton>
                </Tooltip>
                <Tooltip label="Command palette (Cmd/Ctrl+K)" side="bottom">
                  <IconButton variant="default" size="lg" data-tour="command-palette" title="Command palette (Cmd/Ctrl+K)" aria-label="Command palette" onClick={() => setPaletteOpen(true)}>
                    <Icon name="search" />
                  </IconButton>
                </Tooltip>
                <label className="flex h-9 min-h-9 items-center gap-2 rounded-md border border-line bg-paper px-3 text-muted shadow-sm transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-ring [&_input]:border-0 [&_input]:bg-transparent [&_input]:shadow-none [&_input]:focus-visible:ring-0" data-tour="search">
                  <Icon name="search" size={16} />
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search scenes…" aria-label="Search scenes" autoComplete="off" spellCheck={false} />
                </label>
                {canEdit(data.workspace.role) && (
                  <Button data-tour="new-scene" onClick={() => void createScene()} disabled={busy}>
                    <Icon name="plus" /> New scene
                  </Button>
                )}
              </div>
            </header>

            {error && <p role="alert" className="rounded-[10px] border border-danger-soft bg-danger-soft px-3.5 py-2.5 text-[13px] text-destructive">{error}</p>}
            {notice && <div role="status" aria-live="polite" className="fixed bottom-[74px] left-1/2 z-[120] flex -translate-x-1/2 rounded-full border border-foreground/80 bg-foreground px-4 py-[9px] text-xs font-medium whitespace-nowrap text-paper shadow-[0_12px_26px_-12px_rgba(0,0,0,0.5)]">{notice}</div>}

            {scenes.length === 0 ? (
              <div className="rounded-[18px] border border-dashed border-line bg-paper px-5 py-[60px] text-center [&_h2]:mb-1.5 [&_h2]:text-xl [&_p]:mb-[18px] [&_p]:text-[13.5px]">
                <span className="mb-3.5 inline-grid size-[78px] place-items-center rounded-[22px] bg-accent-soft text-accent">
                  <Icon name={query ? 'search' : view.kind === 'favorites' ? 'star' : 'flow'} size={40} />
                </span>
                <h2>
                  {query
                    ? 'No scenes match your search'
                    : view.kind === 'favorites'
                      ? 'No favorites yet'
                      : view.kind === 'collection'
                        ? 'This collection is empty'
                        : 'Draw your first idea'}
                </h2>
                <p className="text-muted">
                  {query
                    ? 'Try another word, or clear the search.'
                    : view.kind === 'favorites'
                      ? 'Star a scene to keep it here.'
                      : view.kind === 'collection'
                        ? 'Move a scene into this collection from the scene menu.'
                        : 'Create a scene, add shapes, and export to share.'}
                </p>
                {canEdit(data.workspace.role) && (
                  <Button onClick={() => void createScene()}><Icon name="plus" /> New scene</Button>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-4">
                {scenes.map((scene) => (
                  <Card key={scene.id} className="group relative overflow-hidden rounded-[14px] border border-line bg-card shadow-sm transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-px hover:border-accent-soft hover:shadow-[0_12px_30px_-18px_rgba(42,35,24,0.18)]">
                    <button className="relative block aspect-[16/10] w-full overflow-hidden rounded-t-[14px] bg-canvas p-0 leading-[0]" onClick={() => onOpenScene(scene.id)} title={`Open ${scene.title}`}>
                      {scene.thumbnail ? (
                        <img key={`${scene.id}-${thumbTick}`} src={scene.thumbnail} alt="" />
                      ) : (
                        <span className="absolute inset-0 grid place-items-center text-muted"><Icon name="flow" size={28} /></span>
                      )}
                    </button>
                    <CardContent className="bg-paper px-[13px] pt-3 pb-3.5">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1 p-0">
                          <div className="flex items-center gap-1.5">
                            <button className="flex-1 overflow-hidden rounded-md px-0 py-0.5 text-left text-[13.5px] font-medium whitespace-nowrap text-ellipsis" onClick={() => onOpenScene(scene.id)}>{scene.title}</button>
                          </div>
                          <div className="mt-[3px] flex flex-wrap items-center gap-[5px] text-[11.5px] text-muted">
                            <span>{scene.elementCount} elements</span>
                            <span>·</span>
                            <span>{relativeTime(scene.updatedAt)}</span>
                            {scene.shared && <span className="inline-flex items-center gap-[3px] rounded-full bg-accent-soft px-1.5 py-px text-accent"><Icon name="link" size={11} /> shared</span>}
                          </div>
                        </div>
                        <div className="inline-flex shrink-0 items-center gap-1 [&_button]:size-7 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:shadow-none">
                          <Tooltip label={scene.favorite ? 'Remove favorite' : 'Add favorite'} side="top">
                            <IconButton
                              variant="ghost"
                              size="sm"
                              aria-pressed={scene.favorite}
                              aria-label={scene.favorite ? 'Remove favorite' : 'Add favorite'}
                              className={scene.favorite ? 'text-star' : 'text-muted hover:text-foreground'}
                              title={scene.favorite ? 'Remove favorite' : 'Add favorite'}
                              onClick={() => void toggleFavorite(scene)}
                            >
                              <Icon name="star" size={14} className={scene.favorite ? 'fill-star' : undefined} />
                            </IconButton>
                          </Tooltip>
                          <Menu
                            trigger={({ onClick }) => (
                              <Tooltip label="Scene actions" side="top">
                                <IconButton variant="ghost" size="sm" title="Scene actions" onClick={onClick} aria-haspopup="menu">
                                  <Icon name="dots" size={15} />
                                </IconButton>
                              </Tooltip>
                            )}
                          >
                          <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => onOpenScene(scene.id)}><Icon name="edit" size={14} /> Open</button>
                          <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => setRenaming({ id: scene.id, title: scene.title })}>
                            <Icon name="text" size={14} /> Rename
                          </button>
                          <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { void run(async () => { await api.duplicateScene(scene.id) }, 'Scene duplicated.') }}>
                            <Icon name="copy" size={14} /> Duplicate
                          </button>
                          {scene.collectionId && (
                            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { void run(async () => { await api.updateScene(scene.id, { collectionId: null }) }, 'Moved to All scenes.') }}>
                              <Icon name="folder" size={14} /> Remove from collection
                            </button>
                          )}
                          {data.collections.length > 0 && (
                            <>
                              <div className="my-1 h-px bg-line" />
                              {data.collections.filter((c) => c.id !== scene.collectionId).map((collection) => (
                                <button key={collection.id} className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => { void run(async () => { await api.updateScene(scene.id, { collectionId: collection.id }) }) }}>
                                  <Icon name="folder" size={14} /> Move to {collection.name}
                                </button>
                              ))}
                            </>
                          )}
                          <div className="my-1 h-px bg-line" />
                          <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 text-destructive hover:bg-danger-soft hover:text-destructive" onClick={() => {
                            if (!confirm(`Delete “${scene.title}”?`)) return
                            void run(async () => { await api.deleteScene(scene.id) }, 'Scene deleted.')
                          }}>
                            <Icon name="trash" size={14} /> Delete
                          </button>
                        </Menu>
                        </div>
                      </div>
                    </CardContent>
                    {renaming?.id === scene.id && (
                      <form
                        className="absolute inset-x-0 bottom-0 flex gap-1.5 border-t border-line bg-paper p-2.5 [&_input]:flex-1 [&_input]:min-w-0 [&_input]:rounded-md [&_input]:border [&_input]:border-line [&_input]:px-[9px] [&_input]:py-[7px] [&_input]:text-[13px] [&_button]:rounded-md [&_button]:bg-accent [&_button]:px-3 [&_button]:text-xs [&_button]:text-white"
                        onSubmit={(e) => {
                          e.preventDefault()
                          const value = renaming.title.trim()
                          if (!value) return
                          void run(async () => {
                            await api.updateScene(scene.id, { title: value })
                            setRenaming(null)
                          })
                        }}
                      >
                        <Input autoFocus value={renaming.title} onChange={(e) => setRenaming({ id: scene.id, title: e.target.value })} maxLength={120} />
                        <button disabled={busy}>Save</button>
                      </form>
                    )}
                  </Card>
                ))}
              </div>
              </>
            )}
          </>
        )}

        {view.kind === 'shapes' && (
          <section className="max-w-[980px]">
            <header className="mb-6 flex flex-wrap items-end justify-between gap-5 [&_h1]:text-[27px] [&_h1]:font-semibold [&_p]:mt-[3px]">
              <div>
                <h1>Shapes library</h1>
                <p className="text-muted text-xs">
                  {packs.length} shape pack{packs.length === 1 ? '' : 's'} · saved on this device
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex h-9 min-h-9 items-center gap-2 rounded-md border border-line bg-paper px-3 text-muted shadow-sm transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-ring [&_input]:border-0 [&_input]:bg-transparent [&_input]:shadow-none [&_input]:focus-visible:ring-0">
                  <Icon name="search" size={16} />
                  <Input value={packQuery} onChange={(e) => setPackQuery(e.target.value)} placeholder="Search shapes…" aria-label="Search shapes" autoComplete="off" spellCheck={false} />
                </label>
                {canEdit(data.workspace.role) && (
                  <Button onClick={() => void createScene()} disabled={busy}>
                    <Icon name="plus" /> New scene
                  </Button>
                )}
              </div>
            </header>
            {error && <p role="alert" className="rounded-[10px] border border-danger-soft bg-danger-soft px-3.5 py-2.5 text-[13px] text-destructive">{error}</p>}
            {notice && <div role="status" aria-live="polite" className="fixed bottom-[74px] left-1/2 z-[120] flex -translate-x-1/2 rounded-full border border-foreground/80 bg-foreground px-4 py-[9px] text-xs font-medium whitespace-nowrap text-paper shadow-[0_12px_26px_-12px_rgba(0,0,0,0.5)]">{notice}</div>}

            {packs.length === 0 ? (
              <div className="rounded-[18px] border border-dashed border-line bg-paper px-5 py-[60px] text-center [&_h2]:mb-1.5 [&_h2]:text-xl [&_p]:mb-[18px] [&_p]:text-[13.5px]">
                <span className="mb-3.5 inline-grid size-[78px] place-items-center rounded-[22px] bg-accent-soft text-accent">
                  <Icon name="library" size={40} />
                </span>
                <h2>{packQuery ? 'No shapes match your search' : 'No saved shapes yet'}</h2>
                <p className="text-muted">Open a scene, select shapes, then press “Save selection” in the Shapes panel of the editor.</p>
                {canEdit(data.workspace.role) && (
                  <Button onClick={() => void createScene()}><Icon name="plus" /> New scene</Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
                {packs.map((item) => (
                  <Card key={item.id} className="relative flex flex-col overflow-hidden rounded-[14px] border border-line bg-card p-0 shadow-sm transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-px hover:border-accent-soft hover:shadow-[0_12px_30px_-18px_rgba(42,35,24,0.18)]">
                    <div
                      className="grid h-[132px] w-full flex-[0_0_auto] place-items-center overflow-hidden border-b border-line bg-preview-paper p-3 [&_svg]:block [&_svg]:size-full"
                      title={`Preview of ${item.name}`}
                      dangerouslySetInnerHTML={{
                        __html: renderSceneSvg(item.elements, { background: 'transparent' }).svg,
                      }}
                    />
                    <CardContent className="flex items-center gap-2 px-3.5 py-3 [&_.pack-info]:gap-0.5">
                      <div className="flex min-w-0 flex-[1_1_auto] flex-col items-start gap-px p-0 text-left">
                        <span className="max-w-full overflow-hidden text-xs font-semibold whitespace-nowrap text-ellipsis">{item.name}</span>
                        <span className="text-[10.5px] text-muted">
                          {item.elements.length} shape{item.elements.length === 1 ? '' : 's'} · {relativeTime(item.createdAt)}
                        </span>
                      </div>
                      <Tooltip label="Add to a new scene" side="top">
                        <IconButton
                          variant="ghost"
                          size="sm"
                          aria-label={`Use ${item.name}`}
                          title={`Use ${item.name}`}
                          onClick={() => void usePack(item)}
                        >
                          <Icon name="plus" size={14} />
                        </IconButton>
                      </Tooltip>
                      <Tooltip label="Delete shape pack" side="top">
                        <IconButton
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${item.name}`}
                          title={`Delete ${item.name}`}
                          onClick={() => void removePack(item)}
                        >
                          <Icon name="trash" size={14} />
                        </IconButton>
                      </Tooltip>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}

        {view.kind === 'team' && (
          <section className="max-w-[980px]">
            <header className="mb-6 flex flex-wrap items-end justify-between gap-5 [&_h1]:text-[27px] [&_h1]:font-semibold [&_p]:mt-[3px]">
              <div>
                <h1>Local workspace</h1>
                <p className="text-muted text-xs">Inkflow runs on this device. There are no accounts or members.</p>
              </div>
            </header>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h3]:mt-[18px] [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:tracking-[0.05em] [&_h3]:text-muted [&_h3]:uppercase [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px] [&_select]:rounded-[9px] [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-2.5 [&_select]:py-2 [&_select]:text-[13px]">
              <h2>How to share</h2>
              <p className="text-muted text-xs">Export a scene as JSON and send the file. The other person imports it in their Inkflow. There is no server and no live collaboration.</p>
            </div>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h3]:mt-[18px] [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:tracking-[0.05em] [&_h3]:text-muted [&_h3]:uppercase [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px] [&_select]:rounded-[9px] [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-2.5 [&_select]:py-2 [&_select]:text-[13px]">
              <h2>Storage</h2>
              <p className="text-muted text-xs">Your data stays in this browser. Use Create backup to make one ZIP file with all data. Use Restore backup to load it on another device.</p>
            </div>
          </section>
        )}

        {view.kind === 'settings' && settingsLoaded && (
          <section className="max-w-[980px]">
            <header className="mb-6 flex flex-wrap items-end justify-between gap-5 [&_h1]:text-[27px] [&_h1]:font-semibold [&_p]:mt-[3px]">
              <div>
                <h1>Settings</h1>
                <p className="text-muted text-xs">Workspace preferences and security.</p>
              </div>
            </header>
            {error && <p className="rounded-[10px] border border-danger-soft bg-danger-soft px-3.5 py-2.5 text-[13px] text-destructive">{error}</p>}
            {notice && <div role="status" aria-live="polite" className="fixed bottom-[74px] left-1/2 z-[120] flex -translate-x-1/2 rounded-full border border-foreground/80 bg-foreground px-4 py-[9px] text-xs font-medium whitespace-nowrap text-paper shadow-[0_12px_26px_-12px_rgba(0,0,0,0.5)]">{notice}</div>}
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h3]:mt-[18px] [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:tracking-[0.05em] [&_h3]:text-muted [&_h3]:uppercase [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px] [&_select]:rounded-[9px] [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-2.5 [&_select]:py-2 [&_select]:text-[13px]">
              <h2>General</h2>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5 [&_label]:flex [&_label]:flex-col [&_label]:gap-[5px] [&_label]:text-xs [&_label]:text-muted">
                <label>
                  <span>Workspace name</span>
                  <Input value={settings.name} onChange={(e) => setSettings((s) => ({ ...s, name: e.target.value }))} maxLength={60} disabled={!isAdmin} />
                </label>
                <label>
                  <span>Theme</span>
                  <Select
                    ariaLabel="Theme"
                    value={theme}
                    onChange={(v) => setAppTheme(v as Theme)}
                    options={[
                      { value: 'light', label: 'Light' },
                      { value: 'dark', label: 'Dark' },
                    ]}
                  />
                </label>
                <label>
                  <span>Default grid</span>
                  <Select
                    ariaLabel="Default grid"
                    value={String(settings.grid ?? '')}
                    onChange={(v) => setSettings((s) => ({ ...s, grid: v ? Number(v) : null }))}
                    options={[
                      { value: '', label: 'No grid' },
                      { value: '10', label: '10 px' },
                      { value: '20', label: '20 px' },
                      { value: '40', label: '40 px' },
                    ]}
                  />
                </label>
              </div>
            </div>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h3]:mt-[18px] [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:tracking-[0.05em] [&_h3]:text-muted [&_h3]:uppercase [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px] [&_select]:rounded-[9px] [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-2.5 [&_select]:py-2 [&_select]:text-[13px]">
              <h2>Backup</h2>
              <p className="text-muted text-xs">A backup ZIP holds all local data: scenes, comments, shape packs, settings and preferences. It carries SHA-256 hashes, and the app checks them before a restore.</p>
              <div className="flex flex-wrap gap-2 [&_button]:h-9 [&_button]:px-3">
                <Button variant="ghost" size="lg" onClick={() => void createBackup()} disabled={busy}>
                  <Icon name="download" size={15} /> Create backup ZIP
                </Button>
                <div className="relative" ref={settingsRestoreMenuRef}>
                  <Button
                    variant="ghost"
                    size="lg"
                    aria-expanded={settingsRestoreOpen}
                    aria-haspopup="menu"
                    onClick={() => setSettingsRestoreOpen((v) => !v)}
                    disabled={busy}
                  >
                    <Icon name="upload" size={15} /> Restore backup <Icon name="chevDown" size={14} />
                  </Button>
                  {settingsRestoreOpen && (
                    <div className="min-w-[190px] rounded-[10px] border border-line bg-paper p-[5px] shadow-[0_14px_34px_-12px_rgba(20,20,30,0.28)] absolute top-[calc(100%+6px)] left-0 z-40 min-w-[200px]" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => restoreZip()}>
                        <Icon name="archive" size={15} /> Backup ZIP file
                      </button>
                      <button type="button" className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50" onClick={() => restoreFolder()}>
                        <Icon name="folder" size={15} /> Backup folder
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h3]:mt-[18px] [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:tracking-[0.05em] [&_h3]:text-muted [&_h3]:uppercase [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px] [&_select]:rounded-[9px] [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-2.5 [&_select]:py-2 [&_select]:text-[13px]">
              <h2>Local data</h2>
              <p className="text-muted text-xs">Your scenes are stored on this device. Nothing is sent to a server. Use the Storage panel above to keep data in a folder you control.</p>
              <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2.5 [&_span]:flex [&_span]:items-center [&_span]:gap-[7px] [&_span]:rounded-[9px] [&_span]:border [&_span]:border-line [&_span]:px-[11px] [&_span]:py-[9px] [&_span]:text-xs [&_span]:text-muted">
                <span><Icon name="lock" size={15} /> Stored on your device</span>
                <span><Icon name="folder" size={15} /> Optional disk folder</span>
                <span><Icon name="check" size={15} /> No account needed</span>
                <span><Icon name="cloud" size={15} /> Works offline</span>
              </div>
            </div>
            <div className="mt-[18px] flex justify-end gap-2">
              <Button onClick={() => void saveSettings()} disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button>
            </div>
          </section>
        )}

        {view.kind === 'api' && (
          <section className="max-w-[980px]">
            <header className="mb-6 flex flex-wrap items-end justify-between gap-5 [&_h1]:text-[27px] [&_h1]:font-semibold [&_p]:mt-[3px]">
              <div>
                <h1>Local storage</h1>
                <p className="text-muted text-xs">How your data is stored on this device.</p>
              </div>
            </header>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h3]:mt-[18px] [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:tracking-[0.05em] [&_h3]:text-muted [&_h3]:uppercase [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px] [&_select]:rounded-[9px] [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-2.5 [&_select]:py-2 [&_select]:text-[13px]">
              <h2>Storage location</h2>
              <p className="text-muted text-xs">Data is saved in your browser. A backup ZIP holds a full copy with SHA-256 hashes. The app checks the hashes before a restore, so a damaged or changed file is rejected.</p>
            </div>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h3]:mt-[18px] [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:tracking-[0.05em] [&_h3]:text-muted [&_h3]:uppercase [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px] [&_select]:rounded-[9px] [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-2.5 [&_select]:py-2 [&_select]:text-[13px]">
              <h2>Export and import</h2>
              <p className="text-muted text-xs">Use Export in a scene to save it as an <code>.inkflow</code> file. Use Create backup in the sidebar to move all data to another device as one ZIP, then Restore backup there.</p>
            </div>
            <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h3]:mt-[18px] [&_h3]:mb-2 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:tracking-[0.05em] [&_h3]:text-muted [&_h3]:uppercase [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px] [&_select]:rounded-[9px] [&_select]:border [&_select]:border-line [&_select]:bg-paper [&_select]:px-2.5 [&_select]:py-2 [&_select]:text-[13px]">
              <h2>Welcome tour</h2>
              <p className="text-muted text-xs">Show the first-run walkthrough again.</p>
              <Button variant="ghost" onClick={() => setWelcomeTourSeen(false)}>Replay tour</Button>
            </div>
          </section>
        )}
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
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={items} />
      <WelcomeTour onFinish={() => setShowTour(true)} />
      <GuidedTour
        open={showTour}
        onClose={() => { setGuidedTourSeen(true); setShowTour(false) }}
        steps={tourSteps}
      />
      <Modal open={docsOpen} onClose={() => setDocsOpen(false)} title="Documentation">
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
            <div className="mt-[18px] flex justify-end gap-2"><Button variant="ghost" onClick={() => setDocsOpen(false)}>Close</Button></div>
      </Modal>
    </div>
  )
}

function canEdit(role: string) {
  return role === 'owner' || role === 'admin' || role === 'member'
}

function relativeTime(timestamp: number) {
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
