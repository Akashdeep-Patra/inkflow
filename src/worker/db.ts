import type {
  ActivityLog,
  Collection,
  Comment,
  Invite,
  LibraryItem,
  Scene,
  SceneContent,
  SceneElement,
  SceneMeta,
  ShareLink,
  Workspace,
  WorkspaceMember,
  WorkspaceSettings,
} from '../shared/types'

const schema = [
  `CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_sub TEXT NOT NULL,
    settings TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS members (
    workspace_id TEXT NOT NULL,
    sub TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    role TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, sub)
  )`,
  `CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS scenes (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    owner_sub TEXT NOT NULL,
    collection_id TEXT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    thumbnail TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS scenes_ws_updated ON scenes(workspace_id, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    scene_id TEXT NOT NULL,
    author_sub TEXT NOT NULL,
    author_name TEXT NOT NULL,
    body TEXT NOT NULL,
    element_id TEXT,
    x REAL NOT NULL,
    y REAL NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS share_links (
    id TEXT PRIMARY KEY,
    scene_id TEXT NOT NULL,
    permission TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    code TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS libraries (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    owner_sub TEXT NOT NULL,
    name TEXT NOT NULL,
    items TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    owner_sub TEXT NOT NULL,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS ai_usage (
    workspace_id TEXT NOT NULL,
    day TEXT NOT NULL,
    used INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS logs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS presence (
    scene_id TEXT NOT NULL,
    sub TEXT NOT NULL,
    name TEXT NOT NULL,
    cursor_x REAL,
    cursor_y REAL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (scene_id, sub)
  )`,
]

const ready = new WeakMap<D1Database, Promise<void>>()
export function ensureSchema(db: D1Database): Promise<void> {
  let pending = ready.get(db)
  if (!pending) {
    pending = db
      .batch(schema.map((sql) => db.prepare(sql)))
      .then(() => undefined)
      .catch((error) => {
        ready.delete(db)
        throw error
      })
    ready.set(db, pending)
  }
  return pending
}

// Server mirror of the client default. Client storage (storage/indexedDb)
// holds the primary copy; this one only seeds a fresh server workspace.
export const DEFAULT_SETTINGS: WorkspaceSettings = {
  theme: 'light',
  gridSize: null,
}

type Row = Record<string, unknown>

export type SceneRow = {
  id: string
  workspace_id: string
  owner_sub: string
  collection_id: string | null
  title: string
  content: string
  thumbnail: string | null
  favorite: number
  version: number
  created_at: number
  updated_at: number
}

export function emptyContent(): SceneContent {
  return { elements: [], appState: {} }
}

export function parseContent(text: string): SceneContent {
  try {
    const parsed = JSON.parse(text) as Partial<SceneContent>
    return {
      elements: Array.isArray(parsed.elements)
        ? (parsed.elements as SceneElement[])
        : [],
      appState:
        parsed.appState && typeof parsed.appState === 'object'
          ? parsed.appState
          : {},
    }
  } catch {
    return emptyContent()
  }
}

export const mapSceneMeta = (row: SceneRow, shared = false): SceneMeta => {
  const content = parseContent(row.content)
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    collectionId: row.collection_id,
    title: row.title,
    favorite: Boolean(row.favorite),
    thumbnail: row.thumbnail,
    elementCount: content.elements.length,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    shared,
    isPublic: shared,
  }
}

export const mapScene = (row: SceneRow, shared = false): Scene => ({
  ...mapSceneMeta(row, shared),
  content: parseContent(row.content),
})

export const mapCollection = (row: Row): Collection => ({
  id: String(row.id),
  name: String(row.name),
  createdAt: Number(row.created_at),
  sceneCount: Number(row.scene_count ?? 0),
})

export const mapMember = (row: Row): WorkspaceMember => ({
  sub: String(row.sub),
  name: String(row.name),
  email: row.email ? String(row.email) : null,
  role: String(row.role) as WorkspaceMember['role'],
  createdAt: Number(row.created_at),
})

export const mapInvite = (row: Row): Invite => ({
  id: String(row.id),
  email: String(row.email),
  role: String(row.role) as Invite['role'],
  code: String(row.code),
  createdAt: Number(row.created_at),
})

export const mapComment = (row: Row): Comment => ({
  id: String(row.id),
  sceneId: String(row.scene_id),
  authorSub: String(row.author_sub),
  authorName: String(row.author_name),
  body: String(row.body),
  elementId: row.element_id ? String(row.element_id) : null,
  x: Number(row.x),
  y: Number(row.y),
  resolved: Boolean(row.resolved),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
})

export const mapShare = (row: Row): ShareLink => ({
  id: String(row.id),
  sceneId: String(row.scene_id),
  permission: String(row.permission) as ShareLink['permission'],
  createdAt: Number(row.created_at),
})

export const mapLibrary = (row: Row): LibraryItem => {
  let items: SceneElement[] = []
  try {
    const parsed = JSON.parse(String(row.items))
    if (Array.isArray(parsed)) items = parsed as SceneElement[]
  } catch {
    items = []
  }
  return {
    id: String(row.id),
    name: String(row.name),
    elements: items,
    createdAt: Number(row.created_at),
  }
}

export const mapLog = (row: Row): ActivityLog => ({
  id: String(row.id),
  actorName: String(row.actor_name),
  action: String(row.action),
  target: String(row.target),
  createdAt: Number(row.created_at),
})

export const mapWorkspace = (
  row: Row,
  role: Workspace['role'],
): Workspace => ({
  id: String(row.id),
  name: String(row.name),
  ownerSub: String(row.owner_sub),
  role,
})

export function readSettings(text: string): WorkspaceSettings {
  try {
    const parsed = JSON.parse(text) as Partial<WorkspaceSettings>
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}
