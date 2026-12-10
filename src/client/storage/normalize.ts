import type { Collection, LibraryItem, SceneMeta, Theme, Workspace, WorkspaceSettings } from '../../shared/types'
import type { IndexData } from './types'

/**
 * Local data can be old or partly broken: written by an earlier version,
 * left half-restored by a backup, or hand-edited. Reading it must never
 * break the app, so every read passes through this one repair step, which
 * fills missing fields with safe defaults.
 */

export const DEFAULT_WORKSPACE: Workspace = { id: 'local', name: 'My workspace', ownerSub: 'local', role: 'owner' }
export const DEFAULT_SETTINGS: WorkspaceSettings = { theme: 'light', gridSize: null }

const ROLES: Workspace['role'][] = ['owner', 'admin', 'member', 'viewer']

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback
}

function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function normalizeWorkspace(raw: unknown): Workspace | null {
  if (!isObject(raw)) return null
  const id = text(raw.id, '')
  if (!id) return null
  const role = ROLES.includes(raw.role as Workspace['role']) ? (raw.role as Workspace['role']) : 'owner'
  return { id, name: text(raw.name, 'My workspace'), ownerSub: text(raw.ownerSub, 'local'), role }
}

function normalizeScene(raw: unknown, workspaceId: string): SceneMeta | null {
  if (!isObject(raw)) return null
  const id = text(raw.id, '')
  if (!id) return null
  const now = Date.now()
  return {
    id,
    workspaceId: text(raw.workspaceId, workspaceId),
    collectionId: typeof raw.collectionId === 'string' ? raw.collectionId : null,
    title: text(raw.title, 'Untitled'),
    favorite: bool(raw.favorite, false),
    thumbnail: typeof raw.thumbnail === 'string' ? raw.thumbnail : null,
    elementCount: number(raw.elementCount, 0),
    version: number(raw.version, 1),
    createdAt: number(raw.createdAt, now),
    updatedAt: number(raw.updatedAt, number(raw.createdAt, now)),
    shared: bool(raw.shared, false),
    isPublic: bool(raw.isPublic, false),
  }
}

function normalizeCollection(raw: unknown): Collection | null {
  if (!isObject(raw)) return null
  const id = text(raw.id, '')
  if (!id) return null
  return {
    id,
    name: text(raw.name, 'Collection'),
    createdAt: number(raw.createdAt, Date.now()),
    sceneCount: number(raw.sceneCount, 0),
  }
}

function normalizeLibraryItem(raw: unknown): LibraryItem | null {
  if (!isObject(raw)) return null
  const id = text(raw.id, '')
  if (!id || !Array.isArray(raw.elements)) return null
  return {
    id,
    name: text(raw.name, 'Shape pack'),
    elements: raw.elements as LibraryItem['elements'],
    createdAt: number(raw.createdAt, Date.now()),
  }
}

function normalizeSettings(raw: unknown): WorkspaceSettings {
  if (!isObject(raw)) return { ...DEFAULT_SETTINGS }
  const theme: Theme = raw.theme === 'dark' ? 'dark' : 'light'
  const gridSize = typeof raw.gridSize === 'number' && raw.gridSize > 0 ? raw.gridSize : null
  return { theme, gridSize }
}

export function normalizeIndex(raw: unknown): IndexData {
  const source = isObject(raw) ? raw : {}

  const workspaces = list(source.workspaces)
    .map(normalizeWorkspace)
    .filter((item): item is Workspace => !!item)

  const workspace = normalizeWorkspace(source.workspace) ?? workspaces[0] ?? { ...DEFAULT_WORKSPACE }
  if (!workspaces.some((item) => item.id === workspace.id)) workspaces.unshift({ ...workspace })
  if (!workspaces.length) workspaces.push({ ...DEFAULT_WORKSPACE })

  const scenes = list(source.scenes)
    .map((scene) => normalizeScene(scene, workspace.id))
    .filter((item): item is SceneMeta => !!item)

  const collections = list(source.collections)
    .map(normalizeCollection)
    .filter((item): item is Collection => !!item)

  const libraries = list(source.libraries)
    .map(normalizeLibraryItem)
    .filter((item): item is LibraryItem => !!item)

  const lastSceneId = typeof source.lastSceneId === 'string' ? source.lastSceneId : null

  return {
    workspace,
    workspaces,
    collections,
    scenes,
    libraries,
    settings: normalizeSettings(source.settings),
    lastSceneId,
  }
}

