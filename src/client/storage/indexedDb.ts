import type { StorageProvider, IndexData } from './types'
import type { Comment, LibraryItem, Scene, SceneContent } from '../../shared/types'
import { DEFAULT_SETTINGS, normalizeIndex } from './normalize'

const DB_NAME = 'inkflow'
const DB_VERSION = 2

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('index')) db.createObjectStore('index')
      if (!db.objectStoreNames.contains('scenes')) db.createObjectStore('scenes', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('comments')) db.createObjectStore('comments', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('library')) db.createObjectStore('library', { keyPath: 'id' })
      // Host keys for live sessions, one per workspace.
      if (!db.objectStoreNames.contains('collab')) db.createObjectStore('collab')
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

export { DEFAULT_SETTINGS }

export class IndexedDbStorage implements StorageProvider {
  kind = 'indexeddb' as const
  private db!: IDBDatabase

  async init() {
    this.db = await openDb()
    await this.loadIndex()
  }

  /**
   * Reads the index in one shape. Old or partly broken data is repaired and
   * written back, so a bad local database can never break the app.
   */
  async loadIndex(): Promise<IndexData> {
    const raw = await tx<unknown>(this.db, 'index', 'readonly', (s) => s.get('main'))
    const index = normalizeIndex(raw)
    // A missing or incomplete record is repaired once and stored again.
    if (JSON.stringify(raw) !== JSON.stringify(index)) {
      await tx(this.db, 'index', 'readwrite', (s) => s.put(index, 'main'))
    }
    return index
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