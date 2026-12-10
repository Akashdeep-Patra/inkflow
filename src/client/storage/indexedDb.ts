import type { StorageProvider, IndexData } from './types'
import type { Collection, Comment, LibraryItem, Scene, SceneContent, SceneMeta, Workspace, WorkspaceSettings } from '../../shared/types'

const DB_NAME = 'inkflow'
const DB_VERSION = 1

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('index')) db.createObjectStore('index')
      if (!db.objectStoreNames.contains('scenes')) db.createObjectStore('scenes', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('comments')) db.createObjectStore('comments', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('library')) db.createObjectStore('library', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function tx<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode)
    const s = t.objectStore(store)
    const r = fn(s)
    t.oncomplete = () => resolve((r as IDBRequest<T>)?.result as T)
    t.onerror = () => reject(t.error)
    if (r) r.onerror = () => reject((r as IDBRequest<T>).error)
  })
}

const defaultWorkspace: Workspace = { id: 'local', name: 'My workspace', ownerSub: 'local', role: 'owner' }
const defaultSettings: WorkspaceSettings = { theme: 'light', gridSize: null }
/** Single default-settings source. New stores import this; nothing else defines defaults. */
export const DEFAULT_SETTINGS: WorkspaceSettings = defaultSettings

export class IndexedDbStorage implements StorageProvider {
  kind = 'indexeddb' as const
  private db!: IDBDatabase

  async init() {
    this.db = await openDb()
    const idx = await tx<IndexData | undefined>(this.db, 'index', 'readonly', (s) => s.get('main'))
    if (!idx) {
      const initial: IndexData = {
        workspace: defaultWorkspace,
        workspaces: [defaultWorkspace],
        collections: [],
        scenes: [],
        libraries: [],
        settings: defaultSettings,
        lastSceneId: null,
      }
      await tx(this.db, 'index', 'readwrite', (s) => s.put(initial, 'main'))
    }
  }

  async loadIndex(): Promise<IndexData> {
    const idx = await tx<IndexData>(this.db, 'index', 'readonly', (s) => s.get('main'))
    return idx
  }

  async saveIndex(index: IndexData): Promise<void> {
    await tx(this.db, 'index', 'readwrite', (s) => s.put(index, 'main'))
  }

  async loadScene(id: string): Promise<SceneContent | null> {
    const row = await tx<any>(this.db, 'scenes', 'readonly', (s) => s.get(id))
    return row ? row.content : null
  }

  async saveScene(scene: Scene): Promise<void> {
    const { content, ...meta } = scene
    await tx(this.db, 'scenes', 'readwrite', (s) => s.put({ id: scene.id, meta, content }))
  }

  async deleteScene(id: string): Promise<void> {
    await tx(this.db, 'scenes', 'readwrite', (s) => s.delete(id))
    // delete comments
    const all = await tx<any[]>(this.db, 'comments', 'readonly', (s) => s.getAll())
    for (const c of all ?? []) {
      if (c.sceneId === id) await tx(this.db, 'comments', 'readwrite', (s) => s.delete(c.id))
    }
  }

  async loadComments(sceneId: string): Promise<Comment[]> {
    const all = await tx<Comment[]>(this.db, 'comments', 'readonly', (s) => s.getAll())
    return (all ?? []).filter((c) => c.sceneId === sceneId)
  }

  async saveComment(c: Comment): Promise<void> {
    await tx(this.db, 'comments', 'readwrite', (s) => s.put(c))
  }

  async deleteComment(id: string): Promise<void> {
    await tx(this.db, 'comments', 'readwrite', (s) => s.delete(id))
  }

  async loadLibrary(): Promise<LibraryItem[]> {
    return (await tx<LibraryItem[]>(this.db, 'library', 'readonly', (s) => s.getAll())) ?? []
  }

  async saveLibrary(item: LibraryItem): Promise<void> {
    await tx(this.db, 'library', 'readwrite', (s) => s.put(item))
  }

  async deleteLibrary(id: string): Promise<void> {
    await tx(this.db, 'library', 'readwrite', (s) => s.delete(id))
  }
}