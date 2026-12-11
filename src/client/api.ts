import type {
  ActivityLog,
  ApiKeyInfo,
  Collection,
  Comment,
  Invite,
  LibraryItem,
  Scene,
  SceneContent,
  SceneMeta,
  Session,
  ShareLink,
  Workspace,
  WorkspaceData,
  WorkspaceSettings,
} from '../shared/types'
import { createStorage } from './storage'
import type { StorageProvider } from './storage/types'
import type { IndexData } from './storage/types'
import { readStorageBackup, type BackupPayload } from './lib/backup'
import { normalizeIndex } from './storage/normalize'
import { getPreferences, setPreferences, replacePreferences, parseStoredPrefs, legacyToPreferences, PREFS_KEY } from './lib/preferences'

let storagePromise: Promise<StorageProvider> | null = null
function storage(): Promise<StorageProvider> {
  if (!storagePromise) storagePromise = createStorage()
  return storagePromise
}

let cachedIndex: IndexData | null = null
async function idx(): Promise<IndexData> {
  if (cachedIndex) return cachedIndex
  const s = await storage()
  cachedIndex = await s.loadIndex()
  return cachedIndex
}
async function saveIdx(i: IndexData) {
  cachedIndex = i
  const s = await storage()
  await s.saveIndex(i)
}

let workspaceId: string | null = getPreferences().workspaceId
export function setWorkspace(id: string | null) {
  workspaceId = id
  setPreferences({ workspaceId: id })
}
export function getWorkspace() {
  return workspaceId
}
export class ApiError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

/** Inputs the API accepts, so callers cannot pass a wrong shape. */
type WorkspacePatch = {
  name?: string
  theme?: WorkspaceSettings['theme']
  gridSize?: number | null
}
type NewSceneInput = {
  title?: string
  collectionId?: string | null
  thumbnail?: string | null
  content?: SceneContent
}
type ScenePatch = Partial<Pick<SceneMeta, 'title' | 'favorite' | 'collectionId' | 'thumbnail' | 'version'>> & {
  content?: SceneContent
}
type NewCommentInput = { body: string; x: number; y: number; elementId?: string | null }
type CommentPatch = { resolved?: boolean; body?: string }
type LibraryInput = { name: string; elements: LibraryItem['elements'] }

function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `id-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export const api = {
  session: async (): Promise<Session> => ({ user: { sub: 'local', name: 'Local' }, mode: 'local', database: true }),
  workspace: async (): Promise<WorkspaceData> => {
    const i = await idx()
    const activeId = getWorkspace()
    const active = (activeId ? i.workspaces.find((w) => w.id === activeId) : null) ?? i.workspaces[0] ?? i.workspace
    if (i.workspace.id !== active.id) {
      // keep the stored default in sync with the active selection
      i.workspace = { ...active }
    }
    const scenes = await Promise.all(
      i.scenes.map(async (m) => {
        const content = (await (await storage()).loadScene(m.id)) ?? { elements: [], appState: {} }
        // Keep the artwork on the card data: the dashboard preview paints
        // it live, so scene cards and shape pack cards share one painter
        // and neither can go stale when the theme changes.
        return { ...m, elements: content.elements }
      }),
    )
    const libraries = await (await storage()).loadLibrary()
    const collections = i.collections.map((c) => ({
      ...c,
      sceneCount: i.scenes.filter((s) => s.collectionId === c.id).length,
    }))
    return {
      workspace: active,
      workspaces: i.workspaces,
      members: [{ sub: 'local', name: 'Local', email: null, role: 'owner', createdAt: Date.now() }],
      invites: [],
      collections,
      scenes: scenes as SceneMeta[],
      libraries,
      settings: i.settings,
    }
  },
  updateWorkspace: async (patch: WorkspacePatch) => {
    const i = await idx()
    const activeId = getWorkspace() ?? i.workspace.id
    const w = i.workspaces.find((x) => x.id === activeId) ?? i.workspace
    if (patch.name) {
      w.name = patch.name
      if (i.workspace.id === w.id) i.workspace.name = patch.name
    }
    if (patch.theme) i.settings.theme = patch.theme
    if (patch.gridSize !== undefined) i.settings.gridSize = patch.gridSize
    await saveIdx(i)
    return { settings: i.settings }
  },
  createWorkspace: async (name: string) => {
    const i = await idx()
    const w: Workspace = { id: newId(), name: name.trim() || 'New workspace', ownerSub: 'local', role: 'owner' }
    i.workspaces.push(w)
    await saveIdx(i)
    return { workspace: w }
  },
  scenes: async () => {
    const i = await idx()
    return { scenes: i.scenes }
  },
  scene: async (id: string) => {
    const s = await storage()
    const i = await idx()
    const meta = i.scenes.find((m) => m.id === id)
    if (!meta) throw new ApiError('Not found', 404)
    const content = (await s.loadScene(id)) ?? { elements: [], appState: {} }
    const scene: Scene = { ...meta, content } as Scene
    return { scene, canEdit: true }
  },
  createScene: async (body: NewSceneInput) => {
    const i = await idx()
    const s = await storage()
    const id = newId()
    const now = Date.now()
    const meta: SceneMeta = {
      id,
      workspaceId: i.workspace.id,
      collectionId: body.collectionId ?? null,
      title: body.title ?? 'Untitled',
      favorite: false,
      thumbnail: body.thumbnail ?? null,
      elementCount: body.content?.elements?.length ?? 0,
      version: 1,
      createdAt: now,
      updatedAt: now,
      shared: false,
      isPublic: false,
    }
    const content: SceneContent = body.content ?? { elements: [], appState: {} }
    const scene: Scene = { ...meta, content }
    await s.saveScene(scene)
    i.scenes.unshift(meta)
    await saveIdx(i)
    return { scene }
  },
  updateScene: async (id: string, body: ScenePatch) => {
    const i = await idx()
    const s = await storage()
    const meta = i.scenes.find((m) => m.id === id)
    if (!meta) throw new ApiError('Not found', 404)
    if (body.title !== undefined) meta.title = body.title
    if (body.favorite !== undefined) meta.favorite = body.favorite
    if (body.collectionId !== undefined) meta.collectionId = body.collectionId
    if (body.thumbnail !== undefined) meta.thumbnail = body.thumbnail
    meta.updatedAt = Date.now()
    if (body.version !== undefined) meta.version = body.version
    const existing = await s.loadScene(id)
    const content: SceneContent = body.content ?? existing ?? { elements: [], appState: {} }
    meta.elementCount = content.elements?.length ?? 0
    const scene: Scene = { ...meta, content }
    await s.saveScene(scene)
    const ix = i.scenes.findIndex((m) => m.id === id)
    if (ix >= 0) i.scenes[ix] = meta
    await saveIdx(i)
    return { scene }
  },
  deleteScene: async (id: string) => {
    const i = await idx()
    const s = await storage()
    await s.deleteScene(id)
    i.scenes = i.scenes.filter((m) => m.id !== id)
    if (i.lastSceneId === id) i.lastSceneId = null
    await saveIdx(i)
    return { ok: true }
  },
  duplicateScene: async (id: string) => {
    const i = await idx()
    const s = await storage()
    const meta = i.scenes.find((m) => m.id === id)
    if (!meta) throw new ApiError('Not found', 404)
    const content = (await s.loadScene(id)) ?? { elements: [], appState: {} }
    const newMeta: SceneMeta = { ...meta, id: newId(), title: `${meta.title} (copy)`, createdAt: Date.now(), updatedAt: Date.now() }
    const scene: Scene = { ...newMeta, content }
    await s.saveScene(scene)
    i.scenes.unshift(newMeta)
    await saveIdx(i)
    return { scene }
  },
  collections: async () => {
    const i = await idx()
    const collections = i.collections.map((c) => ({
      ...c,
      sceneCount: i.scenes.filter((s) => s.collectionId === c.id).length,
    }))
    return { collections }
  },
  createCollection: async (name: string) => {
    const i = await idx()
    const c: Collection = { id: newId(), name, createdAt: Date.now(), sceneCount: 0 }
    i.collections.push(c)
    await saveIdx(i)
    return { collection: c }
  },
  renameCollection: async (id: string, name: string) => {
    const i = await idx()
    const c = i.collections.find((x) => x.id === id)
    if (!c) throw new ApiError('Not found', 404)
    c.name = name
    await saveIdx(i)
    return { collection: c }
  },
  deleteCollection: async (id: string) => {
    const i = await idx()
    i.collections = i.collections.filter((c) => c.id !== id)
    i.scenes.forEach((m) => { if (m.collectionId === id) m.collectionId = null })
    await saveIdx(i)
    return { ok: true }
  },
  comments: async (sceneId: string) => {
    const s = await storage()
    const comments = await s.loadComments(sceneId)
    return { comments }
  },
  addComment: async (sceneId: string, body: NewCommentInput) => {
    const s = await storage()
    const c: Comment = {
      id: newId(),
      sceneId,
      authorSub: 'local',
      authorName: 'Local',
      body: body.body,
      elementId: body.elementId ?? null,
      x: body.x,
      y: body.y,
      resolved: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await s.saveComment(c)
    return { comment: c }
  },
  updateComment: async (id: string, body: CommentPatch) => {
    const s = await storage()
    // find comment by scanning; need sceneId unknown. We'll search all? Simplify: require caller passes? API signature only id.
    // We'll load comments for all scenes? Instead, store comments globally in index? Fallback: scan scenes.
    const i = await idx()
    let found: Comment | null = null
    for (const m of i.scenes) {
      const list = await s.loadComments(m.id)
      const c = list.find((x) => x.id === id)
      if (c) { found = c; break }
    }
    if (!found) throw new ApiError('Not found', 404)
    if (body.resolved !== undefined) found.resolved = body.resolved
    if (body.body !== undefined) found.body = body.body
    found.updatedAt = Date.now()
    await s.saveComment(found)
    return { comment: found }
  },
  deleteComment: async (id: string) => {
    const s = await storage()
    await s.deleteComment(id)
    return { ok: true }
  },
  shareLinks: async (_sceneId?: string) => ({ links: [] as ShareLink[] }),
  share: async (_sceneId?: string, permission?: 'view' | 'edit') => ({ link: { id: newId(), sceneId: _sceneId ?? '', permission: permission ?? 'view', createdAt: Date.now() } }),
  unshare: async (_sceneId?: string, _linkId?: string) => ({ ok: true }),
  libraries: async () => {
    const s = await storage()
    return { libraries: await s.loadLibrary() }
  },
  /** Full copy of local data: settings, scenes, comments, shape packs. */
  exportBackup: async (): Promise<BackupPayload> => {
    const s = await storage()
    return readStorageBackup(s, await idx())
  },
  /** Replace all local data with a backup. */
  restoreBackup: async (payload: BackupPayload) => {
    const s = await storage()
    const current = await idx()
    for (const meta of current.scenes) {
      for (const comment of await s.loadComments(meta.id)) await s.deleteComment(comment.id)
      await s.deleteScene(meta.id)
    }
    for (const item of await s.loadLibrary()) await s.deleteLibrary(item.id)
    for (const scene of payload.scenes) {
      const meta = payload.index.scenes.find((m) => m.id === scene.id)
      if (meta) await s.saveScene({ ...meta, content: scene.content })
    }
    // A backup from an older version can miss fields. Repair it on the way in
    // so the restored data always loads.
    const restored = normalizeIndex({ ...payload.index, scenes: payload.index?.scenes ?? payload.scenes.map(({ content: _content, ...meta }) => meta) })
    for (const item of restored.libraries) await s.saveLibrary(item)
    for (const comment of payload.comments) await s.saveComment(comment)
    await s.saveIndex(restored)
    // One typed store. Both shapes accepted: a backup made now carries the
    // full Preferences object; an old backup carries raw localStorage rows.
    const stored = payload.prefs?.[PREFS_KEY]
    if (typeof stored === 'string') replacePreferences(parseStoredPrefs(stored))
    else if (stored && typeof stored === 'object') replacePreferences(stored)
    else if (payload.prefs) {
      // Legacy backup: fold raw keys through the same one-time migration
      // input shape, then replace. No key is written directly any more.
      const legacy: Record<string, string> = {}
      for (const [key, value] of Object.entries(payload.prefs)) {
        if (value !== undefined && value !== null) legacy[key] = String(value)
      }
      replacePreferences(legacyToPreferences(legacy))
    }
    cachedIndex = restored
    return { ok: true, scenes: payload.scenes.length }
  },
  saveLibrary: async (body: LibraryInput) => {
    const s = await storage()
    const item: LibraryItem = { id: newId(), name: body.name, elements: body.elements, createdAt: Date.now() }
    await s.saveLibrary(item)
    return { library: item }
  },
  deleteLibrary: async (id: string) => {
    const s = await storage()
    await s.deleteLibrary(id)
    return { ok: true }
  },
  invite: async (email?: string, role?: Invite['role']) => ({ invite: { id: newId(), email: email ?? '', role: role ?? 'member', code: '', createdAt: Date.now() } }),
  removeMember: async (_sub?: string) => ({ ok: true }),
  apiKeys: async () => ({ keys: [] as ApiKeyInfo[] }),
  createApiKey: async (name?: string) => ({ key: { id: newId(), name: name ?? '', secret: '' } }),
  deleteApiKey: async (_id?: string) => ({ ok: true }),
  logs: async () => ({ logs: [] as ActivityLog[] }),
  presence: async (_sceneId?: string) => ({ users: [] }),
  sendPresence: async (_sceneId?: string, _x?: number, _y?: number) => ({ ok: true }),
  acceptInvite: async () => ({ workspaceId: 'local' }),
  publicScene: async (token: string) => {
    // token is scene id in local mode
    const r = await api.scene(token)
    const i = await idx()
    return { scene: r.scene, permission: 'edit' as const, workspaceName: i.workspace.name, settings: i.settings }
  },
  savePublicScene: async (token: string, content: SceneContent) => {
    return api.updateScene(token, { content })
  },
}

// keep setWorkspace/getWorkspace already exported