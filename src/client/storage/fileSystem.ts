import type { StorageProvider, IndexData } from './types'
import type { Collection, Comment, LibraryItem, Scene, SceneContent } from '../../shared/types'

const HANDLE_DB = 'inkflow-handles'
function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('handles')) req.result.createObjectStore('handles')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function getSavedHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandleDb()
    return await new Promise((resolve) => {
      const tx = db.transaction('handles', 'readonly')
      const r = tx.objectStore('handles').get('root')
      r.onsuccess = () => resolve(r.result ?? null)
      r.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

export async function saveHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openHandleDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('handles', 'readwrite')
    tx.objectStore('handles').put(handle, 'root')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function readJson<T>(handle: FileSystemDirectoryHandle, path: string): Promise<T | null> {
  try {
    let cur: any = handle
    for (const part of path.split('/')) {
      cur = await cur.getDirectoryHandle(part, { create: false }).catch(() => null)
      if (!cur) {
        // try file
        break
      }
    }
    // simpler: navigate
    return null
  } catch {
    return null
  }
}

// We'll implement file read/write with a helper that walks parts.
async function getFileHandle(dir: FileSystemDirectoryHandle, path: string, create: boolean): Promise<FileSystemFileHandle | null> {
  const parts = path.split('/')
  let cur: FileSystemDirectoryHandle = dir
  for (let i = 0; i < parts.length - 1; i++) {
    try {
      cur = await cur.getDirectoryHandle(parts[i], { create })
    } catch {
      return null
    }
  }
  try {
    return await cur.getFileHandle(parts[parts.length - 1], { create })
  } catch {
    return null
  }
}

async function readText(dir: FileSystemDirectoryHandle, path: string): Promise<string | null> {
  const fh = await getFileHandle(dir, path, false)
  if (!fh) return null
  const file = await fh.getFile()
  return await file.text()
}

async function writeText(dir: FileSystemDirectoryHandle, path: string, text: string): Promise<void> {
  const fh = await getFileHandle(dir, path, true)
  if (!fh) throw new Error('cannot create file')
  const w = await fh.createWritable()
  await w.write(text)
  await w.close()
}

async function ensureDir(dir: FileSystemDirectoryHandle, path: string): Promise<FileSystemDirectoryHandle> {
  const parts = path.split('/')
  let cur = dir
  for (const p of parts) {
    cur = await cur.getDirectoryHandle(p, { create: true })
  }
  return cur
}

const ROOT = 'inkflow'
const APP_VERSION = '1'

async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const buf = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export class FileSystemStorage implements StorageProvider {
  kind = 'filesystem' as const
  constructor(private root: FileSystemDirectoryHandle) {}

  private async base() {
    return ensureDir(this.root, ROOT)
  }

  async init() {
    await this.base()
  }

  async loadIndex(): Promise<IndexData> {
    const base = await this.base()
    // Verify the folder signature before trusting its contents.
    const manifestText = await readText(base as any, 'manifest.json')
    const indexText = await readText(base as any, 'index.json')
    if (!indexText) {
      const initial: IndexData = {
        workspace: { id: 'local', name: 'My workspace', ownerSub: 'local', role: 'owner' },
        workspaces: [{ id: 'local', name: 'My workspace', ownerSub: 'local', role: 'owner' }],
        collections: [],
        scenes: [],
        libraries: [],
        settings: { theme: 'light', gridSize: null },
        lastSceneId: null,
      }
      await this.saveIndex(initial)
      return initial
    }
    // Verify manifest signature + hash.
    if (!manifestText) throw new Error('Missing inkflow manifest')
    const manifest = JSON.parse(manifestText)
    if (manifest.app !== 'Inkflow') throw new Error('Not an Inkflow folder')
    const hash = await sha256(indexText)
    if (manifest.indexHash !== hash) throw new Error('Corrupted inkflow data')
    return JSON.parse(indexText)
  }

  async saveIndex(index: IndexData): Promise<void> {
    const base = await this.base()
    const text = JSON.stringify(index, null, 2)
    await writeText(base as any, 'index.json', text)
    const hash = await sha256(text)
    const manifest = { app: 'Inkflow', version: APP_VERSION, indexHash: hash, updatedAt: Date.now() }
    await writeText(base as any, 'manifest.json', JSON.stringify(manifest, null, 2))
  }

  async loadScene(id: string): Promise<SceneContent | null> {
    const base = await this.base()
    const scenesDir = await ensureDir(base, 'scenes')
    const text = await readText(scenesDir as any, `${id}.json`)
    if (!text) return null
    const row = JSON.parse(text)
    return row.content ?? row
  }

  async saveScene(scene: Scene): Promise<void> {
    const base = await this.base()
    const scenesDir = await ensureDir(base, 'scenes')
    const { content, ...meta } = scene
    await writeText(scenesDir as any, `${scene.id}.json`, JSON.stringify({ id: scene.id, meta, content }, null, 2))
  }

  async deleteScene(id: string): Promise<void> {
    const base = await this.base()
    const scenesDir = await ensureDir(base, 'scenes')
    try { await scenesDir.removeEntry(`${id}.json`) } catch {}
  }

  async loadComments(sceneId: string): Promise<Comment[]> {
    const base = await this.base()
    const dir = await ensureDir(base, 'comments')
    try {
      const fh = await (dir as any).getFileHandle(`${sceneId}.json`, { create: false })
      const text = await (await fh.getFile()).text()
      return JSON.parse(text)
    } catch {
      return []
    }
  }

  async saveComment(c: Comment): Promise<void> {
    const base = await this.base()
    const dir = await ensureDir(base, 'comments')
    const list = await this.loadComments(c.sceneId)
    const i = list.findIndex((x) => x.id === c.id)
    if (i >= 0) list[i] = c
    else list.push(c)
    await writeText(dir as any, `${c.sceneId}.json`, JSON.stringify(list, null, 2))
  }

  async deleteComment(id: string): Promise<void> {
    // find which scene file contains it; scan
    const base = await this.base()
    const dir = await ensureDir(base, 'comments')
    // best-effort: iterate
    // FileSystemDirectoryHandle entries
    for await (const [name, handle] of (dir as any).entries()) {
      if (handle.kind !== 'file') continue
      const text = await (await (handle as FileSystemFileHandle).getFile()).text()
      const list: Comment[] = JSON.parse(text)
      const filtered = list.filter((c) => c.id !== id)
      if (filtered.length !== list.length) {
        await writeText(dir as any, name, JSON.stringify(filtered, null, 2))
      }
    }
  }

  async loadLibrary(): Promise<LibraryItem[]> {
    const base = await this.base()
    const text = await readText(base as any, 'library.json')
    if (!text) return []
    return JSON.parse(text)
  }

  async saveLibrary(item: LibraryItem): Promise<void> {
    const list = await this.loadLibrary()
    const i = list.findIndex((x) => x.id === item.id)
    if (i >= 0) list[i] = item
    else list.push(item)
    const base = await this.base()
    await writeText(base as any, 'library.json', JSON.stringify(list, null, 2))
  }

  async deleteLibrary(id: string): Promise<void> {
    const list = await this.loadLibrary()
    const filtered = list.filter((x) => x.id !== id)
    const base = await this.base()
    await writeText(base as any, 'library.json', JSON.stringify(filtered, null, 2))
  }
}
