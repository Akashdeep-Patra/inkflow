import type { Comment, LibraryItem, SceneContent } from '../../shared/types'
import type { IndexData, StorageProvider } from '../storage/types'
import { createZip, readZip, type ZipEntry } from './zip'
import { getPreferences, PREFS_KEY, type Preferences } from './preferences'

/** A full copy of local data: index, every scene, comments and preferences. */
export type BackupPayload = {
  index: IndexData
  scenes: { id: string; content: SceneContent }[]
  comments: Comment[]
  prefs: Record<string, string | Preferences>
}

export type BackupManifest = {
  app: 'Inkflow'
  format: 1
  createdAt: string
  indexHash: string
  files: Record<string, string>
  checksum: string
  counts: { scenes: number; comments: number; libraries: number }
}

const LEGACY_PREF_KEYS = [
  'excalidraw.theme',
  'excalidraw.workspace',
  'inkflow.showProperties',
  'inkflow.lastMoreTool',
  'inkflow.tourSeen',
  'inkflow.guidedTourSeen',
]
const ROOT = 'inkflow/'
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function hex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function sha256(text: string) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
}

function stringHash(text: string) {
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0
  return Math.abs(hash).toString(36)
}

function folderFiles(payload: BackupPayload, libraries: LibraryItem[]) {
  const files: Record<string, string> = {}
  files['index.json'] = JSON.stringify(payload.index, null, 2)
  files['library.json'] = JSON.stringify(libraries, null, 2)
  for (const scene of payload.scenes) {
    const meta = payload.index.scenes.find((m) => m.id === scene.id) ?? null
    files[`scenes/${scene.id}.json`] = JSON.stringify({ id: scene.id, meta, content: scene.content }, null, 2)
  }
  const byScene = new Map<string, Comment[]>()
  for (const comment of payload.comments) {
    const list = byScene.get(comment.sceneId) ?? []
    list.push(comment)
    byScene.set(comment.sceneId, list)
  }
  for (const [sceneId, list] of byScene) files[`comments/${sceneId}.json`] = JSON.stringify(list, null, 2)
  files['prefs.json'] = JSON.stringify(payload.prefs, null, 2)
  return files
}

/** Read all local data from the active storage. */
export async function readStorageBackup(storage: StorageProvider, index: IndexData): Promise<BackupPayload> {
  const libraries = await storage.loadLibrary()
  const scenes: BackupPayload['scenes'] = []
  const comments: Comment[] = []
  for (const meta of index.scenes) {
    const content = (await storage.loadScene(meta.id)) ?? { elements: [], appState: {} }
    scenes.push({ id: meta.id, content })
    comments.push(...(await storage.loadComments(meta.id)))
  }
  // One typed preferences object. Legacy keys are folded in by
  // getPreferences() migration before this runs.
  const current: Preferences = getPreferences()
  const prefs: Record<string, string | Preferences> = { [PREFS_KEY]: current }
  return { index: { ...index, libraries }, scenes, comments, prefs }
}

/**
 * Build a ZIP with the same layout as an on-disk `inkflow` folder, plus hashes
 * in the manifest. Unzip it and the folder works as a restore folder.
 */
export async function backupToZip(payload: BackupPayload): Promise<{ blob: Blob; manifest: BackupManifest }> {
  const files = folderFiles(payload, payload.index.libraries)
  const hashes: Record<string, string> = {}
  for (const [path, text] of Object.entries(files)) hashes[`${ROOT}${path}`] = await sha256(text)
  const names = Object.keys(hashes).sort()
  const checksum = await sha256(names.map((name) => `${name}:${hashes[name]}`).join('\n'))
  const manifest: BackupManifest = {
    app: 'Inkflow',
    format: 1,
    createdAt: new Date().toISOString(),
    indexHash: hashes[`${ROOT}index.json`] ?? '',
    files: hashes,
    checksum,
    counts: {
      scenes: payload.scenes.length,
      comments: payload.comments.length,
      libraries: payload.index.libraries.length,
    },
  }
  const entries: ZipEntry[] = [
    { name: `${ROOT}manifest.json`, data: encoder.encode(JSON.stringify(manifest, null, 2)) },
    ...Object.entries(files).map(([path, text]) => ({ name: `${ROOT}${path}`, data: encoder.encode(text) })),
  ]
  return { blob: createZip(entries), manifest }
}

function normalise(name: string) {
  const at = name.indexOf(ROOT)
  if (at >= 0) return name.slice(at)
  return `${ROOT}${name.replace(/^\/+/, '')}`
}

/** Check the manifest hashes and turn folder files into a payload. */
export async function parseBackupFiles(input: Map<string, string>): Promise<BackupPayload> {
  const files = new Map<string, string>()
  for (const [name, text] of input) files.set(normalise(name), text)

  const manifestText = files.get(`${ROOT}manifest.json`)
  if (!manifestText) throw new Error('This file has no Inkflow manifest.')
  let manifest: BackupManifest
  try {
    manifest = JSON.parse(manifestText) as BackupManifest
  } catch {
    throw new Error('The manifest is not valid JSON.')
  }
  if (manifest.app !== 'Inkflow') throw new Error('This backup was not made by Inkflow.')

  const indexText = files.get(`${ROOT}index.json`)
  if (!indexText) throw new Error('This backup has no index.')

  if (manifest.files && Object.keys(manifest.files).length) {
    const names = Object.keys(manifest.files).sort()
    const checksum = await sha256(names.map((name) => `${name}:${manifest.files[name]}`).join('\n'))
    if (manifest.checksum && checksum !== manifest.checksum) {
      throw new Error('The backup checksum does not match. The file is damaged or was changed.')
    }
    for (const name of names) {
      const text = files.get(name)
      if (text === undefined) throw new Error(`The backup is missing ${name}.`)
      const hash = await sha256(text)
      if (hash !== manifest.files[name]) throw new Error(`The backup file ${name} does not match its hash.`)
    }
  } else if (manifest.indexHash && (await sha256(indexText)) !== manifest.indexHash) {
    throw new Error('The backup index does not match its hash.')
  }

  let index: IndexData
  try {
    index = JSON.parse(indexText) as IndexData
  } catch {
    throw new Error('The backup index is not valid JSON.')
  }

  const scenes: BackupPayload['scenes'] = []
  for (const meta of index.scenes ?? []) {
    const text = files.get(`${ROOT}scenes/${meta.id}.json`)
    if (!text) continue
    const row = JSON.parse(text) as { content?: SceneContent }
    scenes.push({ id: meta.id, content: row.content ?? { elements: [], appState: {} } })
  }

  const comments: Comment[] = []
  for (const [name, text] of files) {
    if (!name.startsWith(`${ROOT}comments/`)) continue
    try {
      const list = JSON.parse(text) as Comment[]
      if (Array.isArray(list)) comments.push(...list)
    } catch {
      /* skip broken comment file */
    }
  }

  let libraries: LibraryItem[] = index.libraries ?? []
  const libraryText = files.get(`${ROOT}library.json`)
  if (libraryText) {
    try {
      const list = JSON.parse(libraryText) as LibraryItem[]
      if (Array.isArray(list)) libraries = list
    } catch {
      /* keep index copy */
    }
  }

  let prefs: Record<string, string | Preferences> = {}
  const prefsText = files.get(`${ROOT}prefs.json`)
  if (prefsText) {
    try {
      const value = JSON.parse(prefsText) as Record<string, string | Preferences>
      if (value && typeof value === 'object') prefs = value
    } catch {
      /* ignore */
    }
  }

  return { index: { ...index, libraries }, scenes, comments, prefs }
}

export async function parseBackupZip(file: Blob): Promise<BackupPayload> {
  const entries = await readZip(file)
  const files = new Map<string, string>()
  for (const [name, bytes] of entries) {
    if (name.endsWith('/')) continue
    files.set(name, decoder.decode(bytes))
  }
  return parseBackupFiles(files)
}

/** Read a backup from a folder the user picked (an `inkflow` folder or its parent). */
export async function parseBackupFromFolder(handle: FileSystemDirectoryHandle): Promise<BackupPayload> {
  const files = new Map<string, string>()
  const readFile = async (dir: FileSystemDirectoryHandle, path: string) => {
    try {
      const file = await (await dir.getFileHandle(path)).getFile()
      files.set(path, await file.text())
    } catch {
      /* not there */
    }
  }
  let root = handle
  try {
    await handle.getFileHandle('manifest.json')
  } catch {
    try {
      root = await handle.getDirectoryHandle('inkflow')
    } catch {
      throw new Error('This file has no Inkflow manifest.')
    }
  }
  await readFile(root, 'manifest.json')
  await readFile(root, 'index.json')
  await readFile(root, 'library.json')
  await readFile(root, 'prefs.json')
  const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    for await (const [name, entry] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (entry.kind !== 'file') continue
      if (!name.endsWith('.json')) continue
      const file = await (entry as FileSystemFileHandle).getFile()
      files.set(`${prefix}${name}`, await file.text())
    }
  }
  try {
    await walk(await root.getDirectoryHandle('scenes'), 'scenes/')
  } catch {
    /* no scenes */
  }
  try {
    await walk(await root.getDirectoryHandle('comments'), 'comments/')
  } catch {
    /* no comments */
  }
  return parseBackupFiles(files)
}

export function backupFileName(date = new Date()) {
  const stamp = date.toISOString().slice(0, 10)
  return `inkflow-backup-${stamp}-${stringHash(String(date.getTime()))}.zip`
}
