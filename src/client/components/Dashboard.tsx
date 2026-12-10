import { useMemo, useState } from 'react'
import { useEffect } from 'react'
import type { SceneMeta, Session, WorkspaceData } from '../../shared/types'
import { api, setWorkspace } from '../api'
import { Icon } from './Icon'
import { WelcomeTour } from './WelcomeTour'
import { GuidedTour } from './GuidedTour'
import type { TourStep } from './GuidedTour'
import { Select, type SelectOption } from './Select'
import { CommandPalette, type Command } from './CommandPalette'
import { saveHandle, getSavedHandle } from '../storage/fileSystem'
import { Menu } from './Menu'
import { Input } from './Input'
import { IconButton } from './IconButton'
import { Tooltip } from './Tooltip'
import { Card } from './Card'
import { Banner } from './Banner'

type View =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'collection'; id: string }
  | { kind: 'team' }
  | { kind: 'settings' }
  | { kind: 'api' }

export function Dashboard({
  session,
  data,
  onOpenScene,
  onRefresh,
  onWorkspaceChange,
}: {
  session: Session
  data: WorkspaceData
  onOpenScene: (id: string) => void
  onRefresh: () => Promise<void> | void
  onWorkspaceChange: (id: string) => void
}) {
  const [view, setView] = useState<View>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [creatingCollection, setCreatingCollection] = useState(false)
  const [collectionName, setCollectionName] = useState('')
  const [renamingCollection, setRenamingCollection] = useState<{ id: string; name: string } | null>(null)
  const [creatingWorkspace, setCreatingWorkspace] = useState(false)
  const [workspaceName, setWorkspaceName] = useState('')
  const [sceneMenu, setSceneMenu] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('member')
  const [apiKeys, setApiKeys] = useState<Array<{ id: string; name: string; prefix: string; secret?: string }>>([])
  const [newKeyName, setNewKeyName] = useState('My key')
  const [logs, setLogs] = useState<Array<{ id: string; actorName: string; action: string; target: string; createdAt: number }>>([])
  const [settings, setSettings] = useState({
    name: data.workspace.name,
    theme: data.settings.theme,
    grid: data.settings.gridSize,
  })
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  useEffect(() => {
    setSettings({ name: data.workspace.name, theme: data.settings.theme, grid: data.settings.gridSize })
  }, [data.workspace.id, data.workspace.name, data.settings.theme, data.settings.gridSize])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [showTour, setShowTour] = useState(() => !localStorage.getItem('inkflow.guidedTourSeen') && !!localStorage.getItem('inkflow.tourSeen'))
  const [docsOpen, setDocsOpen] = useState(false)
  const [hasFolder, setHasFolder] = useState<boolean | null>(null)
  const [bannerDismissed, setBannerDismissed] = useState(() => localStorage.getItem('inkflow.storageBannerDismissed') === '1')
  const [isDark, setIsDark] = useState(
    typeof document !== 'undefined' && document.documentElement.classList.contains('theme-dark'),
  )
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains('theme-dark'))
  }, [])
  useEffect(() => {
    void getSavedHandle().then((h) => setHasFolder(!!h))
  }, [])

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
        if (term && !scene.title.toLowerCase().includes(term)) return false
        return true
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [data.scenes, query, view])

  const activeCollection = view.kind === 'collection' ? data.collections.find((c) => c.id === view.id) : null
  const heading =
    view.kind === 'favorites' ? 'Favorites' : view.kind === 'collection' ? activeCollection?.name ?? 'Collection' : 'All scenes'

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

  async function createWorkspace(event: React.FormEvent) {
    event.preventDefault()
    if (!workspaceName.trim()) return
    await run(async () => {
      const r = await api.createWorkspace(workspaceName.trim())
      setWorkspace(r.workspace.id)
      onWorkspaceChange(r.workspace.id)
      setWorkspaceName('')
      setCreatingWorkspace(false)
    }, 'Workspace created.')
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
      theme: data.settings.theme,
      grid: data.settings.gridSize,
    })
    setSettingsLoaded(true)
    setView({ kind: 'settings' })
  }

  async function saveSettings() {
    await run(async () => {
      await api.updateWorkspace({
        name: settings.name,
        theme: settings.theme,
        gridSize: settings.grid,
      })
    }, 'Settings saved.')
  }

  const isAdmin = data.workspace.role === 'owner' || data.workspace.role === 'admin'

  const items: Command[] = [
    // Actions
    { id: 'newscene', label: 'New scene', hint: 'Create a blank scene', keywords: 'create new scene add', icon: 'plus', group: 'Actions', shortcut: 'N', action: () => { void (async () => { const r = await api.createScene({ title: 'Untitled' }); onOpenScene?.(r.scene.id) })() } },
    { id: 'newcollection', label: 'New collection', hint: 'Create a collection', keywords: 'create collection folder', icon: 'folder', group: 'Actions', action: () => setCreatingCollection(true) },
    { id: 'toggletheme', label: isDark ? 'Switch to light mode' : 'Switch to dark mode', hint: 'Toggle appearance', keywords: 'theme dark light mode', icon: isDark ? 'sun' : 'moon', group: 'Actions', shortcut: 'T', action: () => { const next = isDark ? 'light' : 'dark'; localStorage.setItem('excalidraw.theme', next); document.documentElement.classList.toggle('theme-dark', next === 'dark'); setIsDark(next === 'dark') } },
    { id: 'docs', label: 'Documentation', hint: 'Shortcuts and reference', keywords: 'help docs shortcuts', icon: 'keyboard', group: 'Actions', shortcut: '?', action: () => setDocsOpen(true) },
    { id: 'palette', label: 'Command palette', hint: 'This palette', keywords: 'command palette search', icon: 'search', group: 'Actions', shortcut: '⌘K', action: () => setPaletteOpen(true) },
    // Views
    { id: 'viewall', label: 'All scenes', hint: `${data.scenes.length} scenes`, keywords: 'view all scenes', icon: 'grid', group: 'Views', action: () => setView({ kind: 'all' }) },
    { id: 'viewfav', label: 'Favorites', hint: `${data.scenes.filter((s) => s.favorite).length} scenes`, keywords: 'view favorites starred', icon: 'star', group: 'Views', action: () => setView({ kind: 'favorites' }) },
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
    <div className="dashboard">
      <aside className="sidebar" data-tour="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <img src="/icons/icon-32.png" alt="Inkflow" width="26" height="26" style={{ borderRadius: '50%' }} />
          </span>
          <span className="brand-name">Inkflow</span>
          <Tooltip label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} side="bottom">
            <button
              className="icon-button"
              data-tour="theme"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle dark mode"
              onClick={() => {
                const next = isDark ? 'light' : 'dark'
                localStorage.setItem('excalidraw.theme', next)
                document.documentElement.classList.toggle('theme-dark', next === 'dark')
                setIsDark(next === 'dark')
              }}
            >
              <Icon name={isDark ? 'sun' : 'moon'} size={18} />
            </button>
          </Tooltip>
        </div>

        <div className="workspace-select">
          <span className="muted tiny">Workspace</span>
          <div className="workspace-select-row">
            <Select
              ariaLabel="Workspace"
              value={data.workspace.id}
              onChange={(next) => {
                setWorkspace(next)
                onWorkspaceChange(next)
              }}
              options={data.workspaces.map((workspace) => ({
                value: workspace.id,
                label: workspace.name,
              }))}
            />
            {isAdmin && (
              <Tooltip label="New workspace" side="right">
                <IconButton size="md" title="New workspace" onClick={() => setCreatingWorkspace((v) => !v)}>
                  <Icon name="plus" size={16} />
                </IconButton>
              </Tooltip>
            )}
          </div>
          {creatingWorkspace && (
            <form className="new-collection" onSubmit={(e) => void createWorkspace(e)}>
              <Input autoFocus value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="Workspace name" maxLength={60} />
              <button disabled={busy || !workspaceName.trim()}>Add</button>
            </form>
          )}
        </div>

        <nav className="side-nav">
          <button className={view.kind === 'all' ? 'active' : ''} onClick={() => setView({ kind: 'all' })}>
            <Icon name="grid" /> All scenes <span className="count">{data.scenes.length}</span>
          </button>
          <button className={view.kind === 'favorites' ? 'active' : ''} onClick={() => setView({ kind: 'favorites' })}>
            <Icon name="star" /> Favorites <span className="count">{data.scenes.filter((s) => s.favorite).length}</span>
          </button>
        </nav>

        <div className="side-section" data-tour="collections">
          <div className="side-section-head">
            <span>Collections</span>
            {isAdmin && (
              <Tooltip label="New collection" side="right">
                <IconButton size="sm" title="New collection" onClick={() => setCreatingCollection((v) => !v)}>
                  <Icon name="plus" size={14} />
                </IconButton>
              </Tooltip>
            )}
          </div>
          {creatingCollection && (
            <form className="new-collection" onSubmit={(e) => void createCollection(e)}>
              <Input autoFocus value={collectionName} onChange={(e) => setCollectionName(e.target.value)} placeholder="Collection name" maxLength={60} />
              <button disabled={busy || !collectionName.trim()}>Add</button>
            </form>
          )}
          <div className="collection-list">
            {data.collections.length === 0 && <p className="muted tiny">No collections yet.</p>}
            {data.collections.map((collection) => (
              <div key={collection.id} className={`collection-row ${view.kind === 'collection' && view.id === collection.id ? 'active' : ''}`}>
                {renamingCollection?.id === collection.id ? (
                  <form className="rename-form inline" onSubmit={(e) => { e.preventDefault(); void renameCollection(collection.id, renamingCollection.name) }}>
                    <Input autoFocus value={renamingCollection.name} onChange={(e) => setRenamingCollection({ id: collection.id, name: e.target.value })} maxLength={60} />
                    <button disabled={busy || !renamingCollection.name.trim()}>Save</button>
                    <button type="button" className="ghost tiny" onClick={() => setRenamingCollection(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <button className="collection-name" onClick={() => setView({ kind: 'collection', id: collection.id })}>
                      <Icon name="folder" size={15} /> {collection.name}
                      <span className="count">{collection.sceneCount}</span>
                    </button>
                    {isAdmin && (
                      <>
                        <button className="icon-button tiny" title="Rename collection" onClick={() => setRenamingCollection({ id: collection.id, name: collection.name })}>
                          <Icon name="text" size={13} />
                        </button>
                        <button
                          className="icon-button tiny"
                          title="Delete collection"
                          onClick={() => {
                            if (!confirm(`Delete collection “${collection.name}”? Scenes stay in All scenes.`)) return
                            void run(async () => {
                              await api.deleteCollection(collection.id)
                              if (view.kind === 'collection' && view.id === collection.id) setView({ kind: 'all' })
                            }, 'Collection deleted.')
                          }}
                        >
                          <Icon name="trash" size={13} />
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="side-bottom">
          <button className={view.kind === 'team' ? 'active' : ''} onClick={() => void openTeam()}>
            <Icon name="team" /> Team
          </button>
          <button className={view.kind === 'api' ? 'active' : ''} onClick={() => void loadApiKeys()}>
            <Icon name="code" /> Developer
          </button>
          <button className={view.kind === 'settings' ? 'active' : ''} onClick={openSettings}>
            <Icon name="settings" /> Settings
          </button>
        </div>

        <div className="account-box">
          <span className="avatar">{session.user?.name?.slice(0, 1).toUpperCase() || 'Y'}</span>
          <div>
            <strong>{session.user?.name || 'Local preview'}</strong>
            <span className="muted tiny">{session.user?.email || 'Stored on this device'}</span>
          </div>
          {session.mode === 'freebuff' ? (
            <form method="post" action="/auth/freebuff/signout">
              <button className="ghost tiny" title="Sign out">Sign out</button>
            </form>
          ) : (
            <span className="badge">Local</span>
          )}
        </div>
      </aside>

      <main className="dash-main">
        {(view.kind === 'all' || view.kind === 'favorites' || view.kind === 'collection') && (
          <>
            <header className="dash-head">
              <div>
                <h1>{heading}</h1>
                <p className="muted small">{scenes.length} scene{scenes.length === 1 ? '' : 's'} · saved on this device</p>
              </div>
              <div className="dash-actions">
                <Tooltip label="Documentation (?)" side="bottom">
                  <button className="icon-button" title="Documentation (?)" aria-label="Documentation" onClick={() => setDocsOpen(true)}>
                    <Icon name="keyboard" />
                  </button>
                </Tooltip>
                <Tooltip label="Command palette (Cmd/Ctrl+K)" side="bottom">
                  <button className="icon-button" data-tour="command-palette" title="Command palette (Cmd/Ctrl+K)" aria-label="Command palette" onClick={() => setPaletteOpen(true)}>
                    <Icon name="search" />
                  </button>
                </Tooltip>
                <label className="search-box" data-tour="search">
                  <Icon name="search" size={16} />
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search scenes" />
                </label>
                {canEdit(data.workspace.role) && (
                  <button className="primary" data-tour="new-scene" onClick={() => void createScene()} disabled={busy}>
                    <Icon name="plus" /> New scene
                  </button>
                )}
              </div>
            </header>

            {error && <p role="alert" className="error">{error}</p>}
            {notice && <div className="toast inline">{notice}</div>}

            {scenes.length === 0 ? (
              <div className="empty-state">
                <span className="empty-illustration">
                  <Icon name="flow" size={40} />
                </span>
                <h2>{query ? 'No scenes match your search' : 'Draw your first idea'}</h2>
                <p className="muted">Create a scene, add shapes, and export to share.</p>
                {canEdit(data.workspace.role) && (
                  <button className="primary" onClick={() => void createScene()}><Icon name="plus" /> New scene</button>
                )}
              </div>
            ) : (
              <>
                {hasFolder === false && !bannerDismissed && (
                  <Banner
                    variant="warning"
                    onDismiss={() => {
                      localStorage.setItem('inkflow.storageBannerDismissed', '1')
                      setBannerDismissed(true)
                    }}
                  >
                    <p>Your data is currently stored in the browser. Choose a folder on disk to keep it in an <code>inkflow</code> folder.</p>
                    <button className="ghost" onClick={async () => {
                      try {
                        const handle = await (window as any).showDirectoryPicker()
                        await saveHandle(handle)
                        setHasFolder(true)
                        flash('Storage folder set. Reload to use it.')
                      } catch (e) {
                        if ((e as Error)?.name !== 'AbortError') flash('Could not set folder.')
                      }
                    }}>Choose storage folder</button>
                  </Banner>
                )}
                <div className="scene-grid">
                {scenes.map((scene) => (
                  <Card key={scene.id} className="scene-card">
                    <button className="scene-thumb" onClick={() => onOpenScene(scene.id)} title={`Open ${scene.title}`}>
                      {scene.thumbnail ? (
                        <img src={scene.thumbnail} alt="" />
                      ) : (
                        <span className="thumb-placeholder"><Icon name="flow" size={28} /></span>
                      )}
                    </button>
                    <div className="scene-info">
                      <div className="scene-name-row">
                        <button className="scene-name" onClick={() => onOpenScene(scene.id)}>{scene.title}</button>
                        <Tooltip label={scene.favorite ? 'Remove favorite' : 'Add favorite'} side="top">
                          <IconButton
                            size="sm"
                            className={`star ${scene.favorite ? 'on' : ''}`}
                            title={scene.favorite ? 'Remove favorite' : 'Add favorite'}
                            onClick={() => void toggleFavorite(scene)}
                          >
                            <Icon name="star" size={14} />
                          </IconButton>
                        </Tooltip>
                        <Menu
                          trigger={({ onClick }) => (
                            <Tooltip label="Scene actions" side="top">
                              <IconButton size="sm" title="Scene actions" onClick={onClick} aria-haspopup="menu">
                                <Icon name="dots" size={14} />
                              </IconButton>
                            </Tooltip>
                          )}
                        >
                          <button className="menu-row" onClick={() => onOpenScene(scene.id)}><Icon name="edit" size={14} /> Open</button>
                          <button className="menu-row" onClick={() => setRenaming({ id: scene.id, title: scene.title })}>
                            <Icon name="text" size={14} /> Rename
                          </button>
                          <button className="menu-row" onClick={() => { void run(async () => { await api.duplicateScene(scene.id) }, 'Scene duplicated.') }}>
                            <Icon name="copy" size={14} /> Duplicate
                          </button>
                          {scene.collectionId && (
                            <button className="menu-row" onClick={() => { void run(async () => { await api.updateScene(scene.id, { collectionId: null }) }, 'Moved to All scenes.') }}>
                              <Icon name="folder" size={14} /> Remove from collection
                            </button>
                          )}
                          {data.collections.length > 0 && (
                            <>
                              <div className="menu-sep" />
                              {data.collections.filter((c) => c.id !== scene.collectionId).map((collection) => (
                                <button key={collection.id} className="menu-row" onClick={() => { void run(async () => { await api.updateScene(scene.id, { collectionId: collection.id }) }) }}>
                                  <Icon name="folder" size={14} /> Move to {collection.name}
                                </button>
                              ))}
                            </>
                          )}
                          <div className="menu-sep" />
                          <button className="menu-row danger" onClick={() => {
                            if (!confirm(`Delete “${scene.title}”?`)) return
                            void run(async () => { await api.deleteScene(scene.id) }, 'Scene deleted.')
                          }}>
                            <Icon name="trash" size={14} /> Delete
                          </button>
                        </Menu>
                      </div>
                      <div className="scene-meta">
                        <span>{scene.elementCount} elements</span>
                        <span>·</span>
                        <span>{relativeTime(scene.updatedAt)}</span>
                        {scene.shared && <span className="mini-badge"><Icon name="link" size={11} /> shared</span>}
                      </div>
                    </div>
                    {renaming?.id === scene.id && (
                      <form
                        className="rename-form"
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

        {view.kind === 'team' && (
          <section className="dash-page">
            <header className="dash-head">
              <div>
                <h1>Local workspace</h1>
                <p className="muted small">Inkflow runs on this device. There are no accounts or members.</p>
              </div>
            </header>
            <div className="panel">
              <h2>How to share</h2>
              <p className="muted small">Export a scene as JSON and send the file. The other person imports it in their Inkflow. There is no server and no live collaboration.</p>
            </div>
            <div className="panel">
              <h2>Storage</h2>
              <p className="muted small">Use Settings to choose a folder on disk. Use the dashboard to import or export scenes.</p>
            </div>
          </section>
        )}

        {view.kind === 'settings' && settingsLoaded && (
          <section className="dash-page">
            <header className="dash-head">
              <div>
                <h1>Settings</h1>
                <p className="muted small">Workspace preferences and security.</p>
              </div>
            </header>
            {error && <p className="error">{error}</p>}
            {notice && <div className="toast inline">{notice}</div>}
            <div className="panel">
              <h2>General</h2>
              <div className="form-grid">
                <label>
                  <span>Workspace name</span>
                  <Input value={settings.name} onChange={(e) => setSettings((s) => ({ ...s, name: e.target.value }))} maxLength={60} disabled={!isAdmin} />
                </label>
                <label>
                  <span>Theme</span>
                  <Select
                    ariaLabel="Theme"
                    value={settings.theme}
                    onChange={(v) => setSettings((s) => ({ ...s, theme: v as 'light' | 'dark' }))}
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
            <div className="panel">
              <h2>Storage</h2>
              <p className="muted small">Choose a folder on your computer to store your data. The app will read and write files in an <code>inkflow</code> folder inside it.</p>
              <button className="ghost" onClick={async () => {
                try {
                  const handle = await (window as any).showDirectoryPicker()
                  await saveHandle(handle)
                  flash('Storage folder set. Reload to use it.')
                } catch (e) {
                  if ((e as Error)?.name !== 'AbortError') flash('Could not set folder.')
                }
              }}>
                Choose storage folder
              </button>
            </div>
            <div className="panel">
              <h2>Local data</h2>
              <p className="muted small">Your scenes are stored on this device. Nothing is sent to a server. Use the Storage panel above to keep data in a folder you control.</p>
              <div className="lock-grid">
                <span><Icon name="lock" size={15} /> Stored on your device</span>
                <span><Icon name="folder" size={15} /> Optional disk folder</span>
                <span><Icon name="check" size={15} /> No account needed</span>
                <span><Icon name="cloud" size={15} /> Works offline</span>
              </div>
            </div>
            <div className="modal-actions">
              <button className="primary" onClick={() => void saveSettings()} disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
            </div>
          </section>
        )}

        {view.kind === 'api' && (
          <section className="dash-page">
            <header className="dash-head">
              <div>
                <h1>Local storage</h1>
                <p className="muted small">How your data is stored on this device.</p>
              </div>
            </header>
            <div className="panel">
              <h2>Storage location</h2>
              <p className="muted small">Data is saved in your browser by default. You can choose a folder on disk in Settings so it lives in an <code>inkflow</code> folder you control.</p>
              <p className="muted small">Each folder has a <code>manifest.json</code> with a SHA-256 hash of <code>index.json</code>. The app checks this hash before loading, so a corrupted or foreign folder is rejected.</p>
            </div>
            <div className="panel">
              <h2>Export and import</h2>
              <p className="muted small">Use Export in a scene to download it as JSON. Import is available from the dashboard. This is the way to move data between devices.</p>
            </div>
            <div className="panel">
              <h2>Welcome tour</h2>
              <p className="muted small">Show the first-run walkthrough again.</p>
              <button className="ghost" onClick={() => { localStorage.removeItem('inkflow.tourSeen'); window.location.reload() }}>Replay tour</button>
            </div>
          </section>
        )}
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={items} />
      <WelcomeTour onFinish={() => setShowTour(true)} />
      <GuidedTour
        open={showTour}
        onClose={() => { localStorage.setItem('inkflow.guidedTourSeen', '1'); setShowTour(false) }}
        steps={tourSteps}
      />
      {docsOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setDocsOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Documentation</h2>
            <p className="muted small">Keyboard shortcuts and command reference.</p>
            <div className="shortcut-grid">
              {[
                ['Cmd/Ctrl + K', 'Command palette'],
                ['?', 'This documentation'],
                ['Cmd/Ctrl + Z', 'Undo'], ['Cmd/Ctrl + Shift + Z', 'Redo'],
              ].map(([key, action]) => (
                <div key={key} className="shortcut-row"><kbd>{key}</kbd><span>{action}</span></div>
              ))}
            </div>
            <div className="modal-actions"><button className="ghost" onClick={() => setDocsOpen(false)}>Close</button></div>
          </div>
        </div>
      )}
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
