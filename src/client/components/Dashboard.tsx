import { useMemo, useState } from 'react'
import { useEffect } from 'react'
import type { SceneMeta, Session, WorkspaceData } from '../../shared/types'
import { api, setWorkspace } from '../api'
import { Icon } from './Icon'
import { Select, type SelectOption } from './Select'
import { CommandPalette, type Command } from './CommandPalette'
import { saveHandle, getSavedHandle } from '../storage/fileSystem'
import { Menu } from './Menu'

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
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [docsOpen, setDocsOpen] = useState(false)
  const [hasFolder, setHasFolder] = useState<boolean | null>(null)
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
      setSettings((s) => ({ ...s, byok: '' }))
    }, 'Settings saved.')
  }

  const isAdmin = data.workspace.role === 'owner' || data.workspace.role === 'admin'

  const commands: Command[] = [
    { id: 'newscene', label: 'New scene', keywords: 'create scene', action: () => { void (async () => { const r = await api.createScene({ title: 'Untitled' }); onOpenScene?.(r.scene.id) })() } },
    { id: 'theme', label: isDark ? 'Switch to light mode' : 'Switch to dark mode', keywords: 'theme dark light', action: () => { const next = isDark ? 'light' : 'dark'; localStorage.setItem('excalidraw.theme', next); document.documentElement.classList.toggle('theme-dark', next === 'dark'); setIsDark(next === 'dark') } },
    { id: 'docs', label: 'Documentation', keywords: 'help docs shortcuts', action: () => setDocsOpen(true) },
    { id: 'settings', label: 'Open settings', keywords: 'settings', action: () => openSettings() },
  ]

  return (
    <div className="dashboard">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l9 5.5-9 5.5-9-5.5L12 3z" />
              <path d="M3 14l9 5.5L21 14" />
            </svg>
          </span>
          <span className="brand-name">Inkflow</span>
          <button
            className="icon-button tiny"
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label="Toggle dark mode"
            onClick={() => {
              const next = isDark ? 'light' : 'dark'
              localStorage.setItem('excalidraw.theme', next)
              document.documentElement.classList.toggle('theme-dark', next === 'dark')
              setIsDark(next === 'dark')
            }}
          >
            <Icon name={isDark ? 'sun' : 'moon'} size={14} />
          </button>
        </div>

        <div className="workspace-select">
          <span className="muted tiny">Workspace</span>
          <Select
            ariaLabel="Workspace"
            value={data.workspace.id}
            onChange={(next) => {
              setWorkspace(next === data.workspace.id ? null : next)
              onWorkspaceChange(next)
            }}
            options={data.workspaces.map((workspace) => ({
              value: workspace.id,
              label: workspace.name,
            }))}
          />
        </div>

        <nav className="side-nav">
          <button className={view.kind === 'all' ? 'active' : ''} onClick={() => setView({ kind: 'all' })}>
            <Icon name="grid" /> All scenes <span className="count">{data.scenes.length}</span>
          </button>
          <button className={view.kind === 'favorites' ? 'active' : ''} onClick={() => setView({ kind: 'favorites' })}>
            <Icon name="star" /> Favorites <span className="count">{data.scenes.filter((s) => s.favorite).length}</span>
          </button>
        </nav>

        <div className="side-section">
          <div className="side-section-head">
            <span>Collections</span>
            {isAdmin && (
              <button className="icon-button tiny" title="New collection" onClick={() => setCreatingCollection((v) => !v)}>
                <Icon name="plus" size={14} />
              </button>
            )}
          </div>
          {creatingCollection && (
            <form className="new-collection" onSubmit={(e) => void createCollection(e)}>
              <input autoFocus value={collectionName} onChange={(e) => setCollectionName(e.target.value)} placeholder="Collection name" maxLength={60} />
              <button disabled={busy || !collectionName.trim()}>Add</button>
            </form>
          )}
          <div className="collection-list">
            {data.collections.length === 0 && <p className="muted tiny">No collections yet.</p>}
            {data.collections.map((collection) => (
              <div key={collection.id} className={`collection-row ${view.kind === 'collection' && view.id === collection.id ? 'active' : ''}`}>
                <button className="collection-name" onClick={() => setView({ kind: 'collection', id: collection.id })}>
                  <Icon name="folder" size={15} /> {collection.name}
                  <span className="count">{collection.sceneCount}</span>
                </button>
                {isAdmin && (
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
            <span className="muted tiny">{session.user?.email || (session.mode === 'local' ? 'Local preview' : 'Signed in')}</span>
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
                <p className="muted small">{scenes.length} scene{scenes.length === 1 ? '' : 's'} · saved to the cloud</p>
              </div>
              <div className="dash-actions">
                <button className="icon-button" title="Documentation (?)" aria-label="Documentation" onClick={() => setDocsOpen(true)}>
                  <Icon name="keyboard" />
                </button>
                <button className="icon-button" title="Command palette (Cmd/Ctrl+K)" aria-label="Command palette" onClick={() => setPaletteOpen(true)}>
                  <Icon name="search" />
                </button>
                <label className="search-box">
                  <Icon name="search" size={16} />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search scenes" />
                </label>
                {canEdit(data.workspace.role) && (
                  <button className="primary" onClick={() => void createScene()} disabled={busy}>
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
                <p className="muted">Create a scene, add shapes and share the link with your team.</p>
                {canEdit(data.workspace.role) && (
                  <button className="primary" onClick={() => void createScene()}><Icon name="plus" /> New scene</button>
                )}
              </div>
            ) : (
              <>
                {hasFolder === false && (
                  <div className="panel" style={{ marginBottom: 12 }}>
                    <p className="muted small">Your data is currently stored in the browser. Choose a folder on disk to keep it in an <code>inkflow</code> folder.</p>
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
                  </div>
                )}
                <div className="scene-grid">
                {scenes.map((scene) => (
                  <article key={scene.id} className="scene-card">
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
                        <button
                          className={`icon-button tiny star ${scene.favorite ? 'on' : ''}`}
                          title={scene.favorite ? 'Remove favorite' : 'Add favorite'}
                          onClick={() => void toggleFavorite(scene)}
                        >
                          <Icon name="star" size={15} />
                        </button>
                        <Menu
                          trigger={({ onClick }) => (
                            <button className="icon-button tiny" title="Scene actions" onClick={onClick} aria-haspopup="menu">
                              <Icon name="dots" size={16} />
                            </button>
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
                        <input autoFocus value={renaming.title} onChange={(e) => setRenaming({ id: scene.id, title: e.target.value })} maxLength={120} />
                        <button disabled={busy}>Save</button>
                      </form>
                    )}
                  </article>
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
                <h1>Team</h1>
                <p className="muted small">Manage people and access for {data.workspace.name}.</p>
              </div>
              <span className="badge">{data.workspace.role}</span>
            </header>
            {error && <p className="error">{error}</p>}
            {notice && <div className="toast inline">{notice}</div>}
            <div className="panel-grid">
              <div className="panel">
                <h2>Members <span className="count">{data.members.length}</span></h2>
                <ul className="member-list">
                  {data.members.map((member) => (
                    <li key={member.sub}>
                      <span className="avatar">{(member.name || member.email || '?').slice(0, 1).toUpperCase()}</span>
                      <div className="member-info">
                        <strong>{member.name}</strong>
                        <span className="muted tiny">{member.email || 'no email'}</span>
                      </div>
                      <span className={`role-badge ${member.role}`}>{member.role}</span>
                      {isAdmin && member.role !== 'owner' && member.sub !== session.user?.sub && (
                        <button className="icon-button tiny danger" title="Remove member" onClick={() => {
                          if (!confirm(`Remove ${member.name}?`)) return
                          void run(async () => { await api.removeMember(member.sub) }, 'Member removed.')
                        }}>
                          <Icon name="x" size={14} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="panel">
                <h2>Invite people</h2>
                {isAdmin ? (
                  <form className="invite-form" onSubmit={(e) => {
                    e.preventDefault()
                    if (!inviteEmail.trim()) return
                    void run(async () => {
                      await api.invite(inviteEmail.trim(), inviteRole)
                      setInviteEmail('')
                    }, 'Invite created. Copy the link and send it.')
                  }}>
                    <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="name@company.com" required />
                    <Select
                      ariaLabel="Invite role"
                      value={inviteRole}
                      onChange={setInviteRole}
                      options={[
                        { value: 'member', label: 'Can edit' },
                        { value: 'viewer', label: 'View only' },
                        { value: 'admin', label: 'Admin' },
                      ]}
                    />
                    <button className="primary" disabled={busy}>Invite</button>
                  </form>
                ) : (
                  <p className="muted small">Only admins can invite people.</p>
                )}
                <h3>Pending invites</h3>
                {data.invites.length === 0 && <p className="muted small">No pending invites.</p>}
                <ul className="invite-list">
                  {data.invites.map((invite) => (
                    <li key={invite.id}>
                      <div>
                        <strong>{invite.email}</strong>
                        <span className="muted tiny">{invite.role} · {relativeTime(invite.createdAt)}</span>
                      </div>
                      <button className="ghost tiny" onClick={() => {
                        void navigator.clipboard?.writeText(`${location.origin}/join/${invite.code}`)
                        flash('Invite link copied.')
                      }}>
                        <Icon name="link" size={13} /> Copy link
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="panel">
              <h2>Activity</h2>
              <ul className="log-list">
                {logs.length === 0 && <p className="muted small">No activity yet.</p>}
                {logs.map((log) => (
                  <li key={log.id}>
                    <span>{log.actorName}</span> {log.action} <strong>{log.target}</strong>
                    <time>{relativeTime(log.createdAt)}</time>
                  </li>
                ))}
              </ul>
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
                  <input value={settings.name} onChange={(e) => setSettings((s) => ({ ...s, name: e.target.value }))} maxLength={60} disabled={!isAdmin} />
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
              <h2>Security</h2>
              <p className="muted small">Every scene is private by default. Share links can be revoked at any time. Cloud data is encrypted in transit and scoped to your workspace.</p>
              <div className="lock-grid">
                <span><Icon name="lock" size={15} /> Private workspace</span>
                <span><Icon name="link" size={15} /> Revocable share links</span>
                <span><Icon name="cloud" size={15} /> Autosave to cloud</span>
                <span><Icon name="team" size={15} /> Role-based access</span>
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
                <h1>Developer</h1>
                <p className="muted small">REST API, API keys and activity logs.</p>
              </div>
            </header>
            {error && <p className="error">{error}</p>}
            {notice && <div className="toast inline">{notice}</div>}
            <div className="panel">
              <h2>API keys</h2>
              <div className="row gap">
                <input value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} placeholder="Key name" />
                <button className="primary" disabled={busy || !isAdmin} onClick={() => {
                  void run(async () => {
                    const result = await api.createApiKey(newKeyName || 'API key')
                    setApiKeys((keys) => [{ id: result.key.id, name: result.key.name, prefix: result.key.secret.slice(0, 12), secret: result.key.secret }, ...keys])
                  }, 'Key created. Copy it now — it is shown once.')
                }}>
                  <Icon name="key" /> Create key
                </button>
              </div>
              <ul className="key-list">
                {apiKeys.map((key) => (
                  <li key={key.id}>
                    <code>{key.prefix}…</code>
                    <span>{key.name}</span>
                    {key.secret && <em className="secret">{key.secret}</em>}
                    <button className="icon-button tiny danger" title="Delete key" onClick={() => {
                      void run(async () => {
                        await api.deleteApiKey(key.id)
                        setApiKeys((keys) => keys.filter((item) => item.id !== key.id))
                      }, 'Key deleted.')
                    }}>
                      <Icon name="trash" size={14} />
                    </button>
                  </li>
                ))}
                {apiKeys.length === 0 && <p className="muted small">No keys yet.</p>}
              </ul>
            </div>
            <div className="panel">
              <h2>REST API</h2>
              <p className="muted small">Base URL: <code>https://api.excalidraw.com/api/v1</code> (this app serves <code>/api/v1</code>). Send <code>Authorization: Bearer &lt;key&gt;</code>.</p>
              <div className="api-table">
                {[
                  ['GET', '/scenes', 'List all scenes'],
                  ['POST', '/scenes', 'Create a scene'],
                  ['GET', '/scenes/:id', 'Read a scene with content'],
                  ['PATCH', '/scenes/:id', 'Update title, content or collection'],
                  ['GET', '/scenes/:id/content', 'Read only the drawing'],
                  ['PUT', '/scenes/:id/content', 'Replace the drawing'],
                  ['POST', '/scenes/:id/link', 'Create a share link'],
                  ['DELETE', '/scenes/:id', 'Delete a scene'],
                  ['GET/POST', '/collections', 'List or create collections'],
                  ['GET', '/users', 'List workspace members'],
                  ['GET', '/logs', 'Workspace audit log'],
                  ['GET', '/workspace', 'Workspace details and settings'],
                ].map(([method, path, description]) => (
                  <div key={path + method} className="api-row">
                    <span className={`method ${method.split('/')[0]}`}>{method}</span>
                    <code>{path}</code>
                    <span className="muted small">{description}</span>
                  </div>
                ))}
              </div>
              <pre className="code-preview">{`curl -H "Authorization: Bearer $KEY" \\
  ${location.origin}/api/v1/scenes`}</pre>
            </div>
            <div className="panel">
              <h2>Activity log</h2>
              <ul className="log-list">
                {logs.map((log) => (
                  <li key={log.id}>
                    <span>{log.actorName}</span> {log.action} <strong>{log.target}</strong>
                    <time>{new Date(log.createdAt).toLocaleString()}</time>
                  </li>
                ))}
                {logs.length === 0 && <p className="muted small">No activity yet.</p>}
              </ul>
            </div>
          </section>
        )}
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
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
