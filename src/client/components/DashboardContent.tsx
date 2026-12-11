import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { useDashboardStore } from '../store/dashboard'
import { useShellStore } from '../store/shell'
import { canEdit, relativeTime, useOpenScene, viewFromPath } from '../lib/dashboardView'
import { useTheme } from '../lib/useTheme'
import { renderSceneSvg } from '../lib/render'
import type { Theme } from '../lib/theme'
import { Icon } from './Icon'
import { Input } from './Input'
import { Select } from './Select'
import { Tooltip } from './Tooltip'
import { Menu } from './Menu'
import { Card, CardContent } from './Card'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'

/**
 * The page inside the dashboard shell. Each route renders this, and the URL
 * picks the screen, so the sidebar above it never remounts on navigation.
 */
export function DashboardContent() {
  const data = useDashboardStore((state) => state.data)
  const query = useDashboardStore((state) => state.query)
  const busy = useDashboardStore((state) => state.busy)
  const error = useDashboardStore((state) => state.error)
  const notice = useDashboardStore((state) => state.notice)
  const packQuery = useDashboardStore((state) => state.packQuery)
  const renaming = useDashboardStore((state) => state.renaming)
  const thumbTick = useDashboardStore((state) => state.thumbTick)
  const settings = useDashboardStore((state) => state.settings)
  const createScene = useDashboardStore((state) => state.createScene)
  const duplicateScene = useDashboardStore((state) => state.duplicateScene)
  const deleteScene = useDashboardStore((state) => state.deleteScene)
  const moveScene = useDashboardStore((state) => state.moveScene)
  const renameScene = useDashboardStore((state) => state.renameScene)
  const toggleFavorite = useDashboardStore((state) => state.toggleFavorite)
  const addPack = useDashboardStore((state) => state.addPack)
  const removePack = useDashboardStore((state) => state.removePack)
  const saveSettings = useDashboardStore((state) => state.saveSettings)
  const createBackup = useDashboardStore((state) => state.createBackup)

  const [theme, setAppTheme] = useTheme()
  const [restoreOpen, setRestoreOpen] = useState(false)
  const restoreMenuRef = useRef<HTMLDivElement>(null)
  const restoreInputRef = useRef<HTMLInputElement>(null)

  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const view = viewFromPath(pathname)
  const openScene = useOpenScene()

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

  const scenes = useMemo(() => {
    if (!data) return []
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
  }, [data, query, view])

  const packs = useMemo(() => {
    if (!data) return []
    const term = packQuery.trim().toLowerCase()
    return data.libraries.filter((item) => !term || item.name.toLowerCase().includes(term))
  }, [data, packQuery])

  if (!data) return null
  const isAdmin = data.workspace.role === 'owner' || data.workspace.role === 'admin'
  const activeCollection = view.kind === 'collection' ? data.collections.find((c) => c.id === view.id) : null
  const heading =
    view.kind === 'favorites' ? 'Favorites' : view.kind === 'collection' ? activeCollection?.name ?? 'Collection' : view.kind === 'others' ? 'Others' : 'All scenes'
  const editable = canEdit(data.workspace.role)

  const newScene = async () => {
    const id = await createScene(view.kind === 'collection' ? view.id : null)
    if (id) openScene(id)
  }

  const noticeBar = notice ? (
    <div role="status" aria-live="polite" className="fixed bottom-[74px] left-1/2 z-[120] flex -translate-x-1/2 rounded-full border border-foreground/80 bg-foreground px-4 py-[9px] text-xs font-medium whitespace-nowrap text-paper shadow-[0_12px_26px_-12px_rgba(0,0,0,0.5)]">{notice}</div>
  ) : null
  const errorBar = error ? <p role="alert" className="rounded-[10px] border border-danger-soft bg-danger-soft px-3.5 py-2.5 text-[13px] text-destructive">{error}</p> : null

  return (
    <>
      {(view.kind === 'all' || view.kind === 'favorites' || view.kind === 'collection' || view.kind === 'others') && (
        <>
          <header className="mb-6 flex flex-wrap items-end justify-between gap-5 [&_h1]:text-[27px] [&_h1]:font-semibold [&_p]:mt-[3px]">
            <div>
              <h1>{heading}</h1>
              <p className="text-muted text-xs">{scenes.length} scene{scenes.length === 1 ? '' : 's'} · saved on this device</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Tooltip label="Documentation (?)" side="bottom">
                <IconButton variant="default" size="lg" title="Documentation (?)" aria-label="Documentation" onClick={() => useShellStore.getState().openDocs()}>
                  <Icon name="keyboard" />
                </IconButton>
              </Tooltip>
              <Tooltip label="Command palette (Cmd/Ctrl+K)" side="bottom">
                <IconButton variant="default" size="lg" data-tour="command-palette" title="Command palette (Cmd/Ctrl+K)" aria-label="Command palette" onClick={() => useShellStore.getState().openPalette()}>
                  <Icon name="search" />
                </IconButton>
              </Tooltip>
              <label className="flex h-9 min-h-9 items-center gap-2 rounded-md border border-line bg-paper px-3 text-muted shadow-sm transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-ring [&_input]:border-0 [&_input]:bg-transparent [&_input]:shadow-none [&_input]:focus-visible:ring-0" data-tour="search">
                <Icon name="search" size={16} />
                <Input value={query} onChange={(e) => useDashboardStore.getState().setQuery(e.target.value)} placeholder="Search scenes…" aria-label="Search scenes" autoComplete="off" spellCheck={false} />
              </label>
              {editable && (
                <Button data-tour="new-scene" onClick={() => void newScene()} disabled={busy}>
                  <Icon name="plus" /> New scene
                </Button>
              )}
            </div>
          </header>

          {errorBar}
          {noticeBar}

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
              {editable && (
                <Button onClick={() => void newScene()}><Icon name="plus" /> New scene</Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-4">
              {scenes.map((scene) => (
                <Card key={scene.id} className="group relative overflow-hidden rounded-[14px] border border-line bg-card shadow-sm transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-px hover:border-accent-soft hover:shadow-[0_12px_30px_-18px_rgba(42,35,24,0.18)]">
                  <button className="relative block aspect-[16/10] w-full overflow-hidden rounded-t-[14px] bg-preview-paper p-0 leading-[0]" onClick={() => openScene(scene.id)} title={`Open ${scene.title}`}>
                    {scene.thumbnail ? (
                      <img key={`${scene.id}-${thumbTick}`} src={scene.thumbnail} alt="" className="absolute inset-0 size-full object-cover" />
                    ) : (
                      <span className="absolute inset-0 grid place-items-center text-muted"><Icon name="flow" size={28} /></span>
                    )}
                  </button>
                  <CardContent className="bg-paper px-[13px] pt-3 pb-3.5">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1 p-0">
                        <div className="flex items-center gap-1.5">
                          <button className="flex-1 overflow-hidden rounded-md px-0 py-0.5 text-left text-[13.5px] font-medium whitespace-nowrap text-ellipsis" onClick={() => openScene(scene.id)}>{scene.title}</button>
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
                          <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover" onClick={() => openScene(scene.id)}><Icon name="edit" size={14} /> Open</button>
                          <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover" onClick={() => useDashboardStore.getState().setRenaming({ id: scene.id, title: scene.title })}>
                            <Icon name="text" size={14} /> Rename
                          </button>
                          <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover" onClick={() => void duplicateScene(scene.id)}>
                            <Icon name="copy" size={14} /> Duplicate
                          </button>
                          {scene.collectionId && (
                            <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover" onClick={() => void moveScene(scene.id, null, 'Moved to All scenes.')}>
                              <Icon name="folder" size={14} /> Remove from collection
                            </button>
                          )}
                          {data.collections.length > 0 && (
                            <>
                              <div className="my-1 h-px bg-line" />
                              {data.collections.filter((c) => c.id !== scene.collectionId).map((collection) => (
                                <button key={collection.id} className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover" onClick={() => void moveScene(scene.id, collection.id)}>
                                  <Icon name="folder" size={14} /> Move to {collection.name}
                                </button>
                              ))}
                            </>
                          )}
                          <div className="my-1 h-px bg-line" />
                          <button className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover text-destructive hover:bg-danger-soft hover:text-destructive" onClick={() => void deleteScene(scene)}>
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
                        void renameScene(scene.id, value)
                      }}
                    >
                      <Input autoFocus value={renaming.title} onChange={(e) => useDashboardStore.getState().setRenaming({ id: scene.id, title: e.target.value })} maxLength={120} />
                      <button disabled={busy}>Save</button>
                    </form>
                  )}
                </Card>
              ))}
            </div>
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
                <Input value={packQuery} onChange={(e) => useDashboardStore.getState().setPackQuery(e.target.value)} placeholder="Search shapes…" aria-label="Search shapes" autoComplete="off" spellCheck={false} />
              </label>
              {editable && (
                <Button onClick={() => void newScene()} disabled={busy}>
                  <Icon name="plus" /> New scene
                </Button>
              )}
            </div>
          </header>
          {errorBar}
          {noticeBar}

          {packs.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-line bg-paper px-5 py-[60px] text-center [&_h2]:mb-1.5 [&_h2]:text-xl [&_p]:mb-[18px] [&_p]:text-[13.5px]">
              <span className="mb-3.5 inline-grid size-[78px] place-items-center rounded-[22px] bg-accent-soft text-accent">
                <Icon name="library" size={40} />
              </span>
              <h2>{packQuery ? 'No shapes match your search' : 'No saved shapes yet'}</h2>
              <p className="text-muted">Open a scene, select shapes, then press “Save selection” in the Shapes panel of the editor.</p>
              {editable && (
                <Button onClick={() => void newScene()}><Icon name="plus" /> New scene</Button>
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
                  <CardContent className="flex items-center gap-2 px-3.5 py-3">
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
                        onClick={() => void addPack(item).then((id) => { if (id) openScene(id) })}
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
          <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px]">
            <h2>How to share</h2>
            <p className="text-muted text-xs">Export a scene as JSON and send the file. The other person imports it in their Inkflow. There is no server and no live collaboration.</p>
          </div>
          <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px]">
            <h2>Storage</h2>
            <p className="text-muted text-xs">Your data stays in this browser. Use Create backup to make one ZIP file with all data. Use Restore backup to load it on another device.</p>
          </div>
        </section>
      )}

      {view.kind === 'settings' && (
        <section className="max-w-[980px]">
          <header className="mb-6 flex flex-wrap items-end justify-between gap-5 [&_h1]:text-[27px] [&_h1]:font-semibold [&_p]:mt-[3px]">
            <div>
              <h1>Settings</h1>
              <p className="text-muted text-xs">Workspace preferences and security.</p>
            </div>
          </header>
          {errorBar}
          {noticeBar}
          <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_input]:rounded-[9px] [&_input]:border [&_input]:border-line [&_input]:bg-paper [&_input]:px-2.5 [&_input]:py-2 [&_input]:text-[13px]">
            <h2>General</h2>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5 [&_label]:flex [&_label]:flex-col [&_label]:gap-[5px] [&_label]:text-xs [&_label]:text-muted">
              <label>
                <span>Workspace name</span>
                <Input value={settings.name} onChange={(e) => useDashboardStore.getState().setSettings({ name: e.target.value })} maxLength={60} disabled={!isAdmin} />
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
                  value={settings.grid == null ? 'none' : String(settings.grid)}
                  onChange={(v) => useDashboardStore.getState().setSettings({ grid: v === 'none' ? null : Number(v) })}
                  options={[
                    { value: 'none', label: 'No grid' },
                    { value: '10', label: '10 px' },
                    { value: '20', label: '20 px' },
                    { value: '40', label: '40 px' },
                  ]}
                />
              </label>
            </div>
          </div>
          <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px] [&_h2]:text-[15.5px]">
            <h2>Backup</h2>
            <p className="text-muted text-xs">A backup ZIP holds all local data: scenes, comments, shape packs, settings and preferences. It carries SHA-256 hashes, and the app checks them before a restore.</p>
            <div className="flex flex-wrap gap-2 [&_button]:h-9 [&_button]:px-3">
              <Button variant="ghost" size="lg" onClick={() => void createBackup()} disabled={busy}>
                <Icon name="download" size={15} /> Create backup ZIP
              </Button>
              <div className="relative" ref={restoreMenuRef}>
                <Button
                  variant="ghost"
                  size="lg"
                  aria-expanded={restoreOpen}
                  aria-haspopup="menu"
                  onClick={() => setRestoreOpen((v) => !v)}
                  disabled={busy}
                >
                  <Icon name="upload" size={15} /> Restore backup <Icon name="chevDown" size={14} />
                </Button>
                {restoreOpen && (
                  <div className="min-w-[190px] rounded-[10px] border border-line bg-paper p-[5px] shadow-[0_14px_34px_-12px_rgba(20,20,30,0.28)] absolute top-[calc(100%+6px)] left-0 z-40 min-w-[200px]" onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover" onClick={() => { setRestoreOpen(false); restoreInputRef.current?.click() }}>
                      <Icon name="archive" size={15} /> Backup ZIP file
                    </button>
                    <button type="button" className="flex w-full cursor-pointer items-center gap-[9px] rounded-md px-2.5 py-2 text-left text-[13px] text-foreground outline-none select-none hover:bg-hover focus:bg-hover" onClick={() => { setRestoreOpen(false); void useDashboardStore.getState().restoreFromFolder() }}>
                      <Icon name="folder" size={15} /> Backup folder
                    </button>
                  </div>
                )}
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void useDashboardStore.getState().restoreFromZip(file)
                    event.target.value = ''
                  }}
                />
              </div>
            </div>
          </div>
          <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px]">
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
            <Button onClick={() => void saveSettings(theme)} disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button>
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
          <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px]">
            <h2>Storage location</h2>
            <p className="text-muted text-xs">Data is saved in your browser. A backup ZIP holds a full copy with SHA-256 hashes. The app checks the hashes before a restore, so a damaged or changed file is rejected.</p>
          </div>
          <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px]">
            <h2>Export and import</h2>
            <p className="text-muted text-xs">Use Export in a scene to save it as an <code>.inkflow</code> file. Use Create backup in the sidebar to move all data to another device as one ZIP, then Restore backup there.</p>
          </div>
          <div className="mb-[18px] rounded-[14px] border border-line bg-paper p-5 [&_h2]:mb-3.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_h2]:text-[15.5px]">
            <h2>Welcome tour</h2>
            <p className="text-muted text-xs">Show the first-run walkthrough again.</p>
            <Button variant="outline" size="sm" className="mt-2.5" onClick={() => useShellStore.getState().replayTour()}>Replay tour</Button>
          </div>
        </section>
      )}

      {noticeBar}
    </>
  )
}
