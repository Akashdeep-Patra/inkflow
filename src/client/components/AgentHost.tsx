import { useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { api } from '../api'
import type { SceneContent } from '../../shared/types'
import { backupFileName, backupToZip, parseBackupZip, type BackupPayload } from '../lib/backup'
import { blobToBase64 } from '../lib/export'
import { getTheme, setTheme } from '../lib/theme'
import { getPreferences } from '../lib/preferences'
import { useDashboardStore } from '../store/dashboard'
import { elementFromInput } from '../lib/agentOps'
import { useAgentScope, type AgentHandlers } from '../lib/agentBridge'

function str(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${field} must be a non-empty string.`)
  return value
}

function optionalStr(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function sceneContent(value: unknown): SceneContent | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('content must be an object.')
  const raw = value as Record<string, unknown>
  const elements = Array.isArray(raw.elements) ? raw.elements.map((el) => elementFromInput(el)) : []
  const appState =
    raw.appState && typeof raw.appState === 'object' && !Array.isArray(raw.appState)
      ? (raw.appState as SceneContent['appState'])
      : {}
  return { elements, appState }
}

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function refreshDashboard(): Promise<void> {
  await useDashboardStore.getState().refresh()
}

/**
 * Mounted once in the root document. Owns the browser bridge connection and
 * answers workspace/scene/library/comment/settings/backup commands from the
 * real IndexedDB API. Editor commands live in the Editor component.
 */
export function AgentHost() {
  const navigate = useNavigate()

  const handlers = useMemo<AgentHandlers>(() => {
    const later = (fn: () => void) => {
      window.setTimeout(fn, 180)
    }
    const openScene = (sceneId: string) => {
      later(() =>
        void navigate({ to: '/scene/$sceneId', params: { sceneId } }),
      )
    }
    const currentSettings = async () => {
      const workspace = await api.workspace()
      return {
        workspaceName: workspace.workspace.name,
        theme: getTheme(),
        storedTheme: workspace.settings.theme,
        gridSize: workspace.settings.gridSize,
      }
    }

    return {
      get_workspace: async () => {
        return await api.workspace()
      },
      list_scenes: async (args) => {
        const query = optionalStr(args.query)?.toLowerCase()
        const { scenes } = await api.scenes()
        const filtered = query ? scenes.filter((scene) => scene.title.toLowerCase().includes(query)) : scenes
        return { scenes: filtered }
      },
      get_scene: async (args) => {
        const sceneId = str(args.sceneId, 'sceneId')
        return await api.scene(sceneId)
      },
      create_scene: async (args) => {
        const title = optionalStr(args.title) ?? optionalStr(args.name) ?? 'Untitled'
        const collectionId = typeof args.collectionId === 'string' ? args.collectionId : null
        const content = sceneContent(args.content) ?? { elements: [], appState: {} }
        const result = await api.createScene({ title, collectionId, content })
        await refreshDashboard()
        if (args.open === true) openScene(result.scene.id)
        return { scene: result.scene }
      },
      update_scene: async (args) => {
        const sceneId = str(args.sceneId, 'sceneId')
        const title = optionalStr(args.title) ?? optionalStr(args.name)
        const favorite = typeof args.favorite === 'boolean' ? args.favorite : undefined
        const collectionId =
          args.collectionId === null ? null : typeof args.collectionId === 'string' ? args.collectionId : undefined
        const thumbnail = args.thumbnail === null ? null : typeof args.thumbnail === 'string' ? args.thumbnail : undefined
        const content = sceneContent(args.content)
        const result = await api.updateScene(sceneId, { title, favorite, collectionId, thumbnail, content })
        await refreshDashboard()
        return { scene: result.scene }
      },
      delete_scene: async (args) => {
        const sceneId = str(args.sceneId, 'sceneId')
        await api.deleteScene(sceneId)
        await refreshDashboard()
        if (typeof window !== 'undefined' && window.location.pathname === `/scene/${sceneId}`) {
          later(() => void navigate({ to: '/' }))
        }
        return { ok: true, sceneId }
      },
      duplicate_scene: async (args) => {
        const sceneId = str(args.sceneId, 'sceneId')
        const result = await api.duplicateScene(sceneId)
        await refreshDashboard()
        return { scene: result.scene }
      },
      move_scene: async (args) => {
        const sceneId = str(args.sceneId, 'sceneId')
        const collectionId = args.collectionId === null ? null : str(args.collectionId, 'collectionId')
        const result = await api.updateScene(sceneId, { collectionId })
        await refreshDashboard()
        return { scene: result.scene }
      },
      open_scene: async (args) => {
        const sceneId = str(args.sceneId, 'sceneId')
        await api.scene(sceneId)
        openScene(sceneId)
        return { opened: true, sceneId }
      },
      open_view: async (args) => {
        const view = str(args.view, 'view')
        if (view === 'collection') {
          const collectionId = str(args.collectionId, 'collectionId')
          later(() => void navigate({ to: '/collections/$id', params: { id: collectionId } }))
          return { opened: true, view, collectionId }
        }
        const paths: Record<string, string> = {
          all: '/',
          favorites: '/favorites',
          shapes: '/shapes',
          settings: '/settings',
          team: '/team',
          developer: '/developer',
        }
        const path = paths[view]
        if (!path) throw new Error(`Unknown view: ${view}`)
        later(() =>
          navigate({
            to: path as '/',
          }),
        )
        return { opened: true, view }
      },
      list_collections: async () => await api.collections(),
      create_collection: async (args) => {
        const result = await api.createCollection(str(args.name, 'name').trim())
        await refreshDashboard()
        return result
      },
      rename_collection: async (args) => {
        const result = await api.renameCollection(str(args.id, 'id'), str(args.name, 'name').trim())
        await refreshDashboard()
        return result
      },
      delete_collection: async (args) => {
        const id = str(args.id, 'id')
        await api.deleteCollection(id)
        await refreshDashboard()
        return { ok: true, id }
      },
      list_library: async () => {
        const { libraries } = await api.libraries()
        return { items: libraries }
      },
      save_to_library: async (args) => {
        const name = str(args.name, 'name').trim()
        if (!Array.isArray(args.elements) || !args.elements.length) {
          throw new Error('elements must be a non-empty array.')
        }
        const elements = (args.elements as unknown[]).map((el) => elementFromInput(el))
        const result = await api.saveLibrary({ name, elements })
        await refreshDashboard()
        return { item: result.library }
      },
      delete_library: async (args) => {
        const id = str(args.id, 'id')
        await api.deleteLibrary(id)
        await refreshDashboard()
        return { ok: true, id }
      },
      list_comments: async (args) => {
        const sceneId = str(args.sceneId, 'sceneId')
        await api.scene(sceneId)
        return await api.comments(sceneId)
      },
      add_comment: async (args) => {
        const sceneId = str(args.sceneId, 'sceneId')
        await api.scene(sceneId)
        const body = str(args.body, 'body')
        const x = typeof args.x === 'number' && Number.isFinite(args.x) ? args.x : 0
        const y = typeof args.y === 'number' && Number.isFinite(args.y) ? args.y : 0
        const elementId = typeof args.elementId === 'string' ? args.elementId : null
        return await api.addComment(sceneId, { body, x, y, elementId })
      },
      update_comment: async (args) => {
        const commentId = str(args.commentId, 'commentId')
        const patch: { resolved?: boolean; body?: string } = {}
        if (typeof args.resolved === 'boolean') patch.resolved = args.resolved
        if (typeof args.body === 'string' && args.body.trim()) patch.body = args.body
        return await api.updateComment(commentId, patch)
      },
      delete_comment: async (args) => {
        const commentId = str(args.commentId, 'commentId')
        await api.deleteComment(commentId)
        return { ok: true, commentId }
      },
      get_settings: async () => {
        const settings = await currentSettings()
        return { settings, preferences: getPreferences() }
      },
      set_settings: async (args) => {
        const workspaceName = optionalStr(args.workspaceName)
        if (args.workspaceName !== undefined && !workspaceName) {
          throw new Error('workspaceName must be a non-empty string.')
        }
        if (args.gridSize !== undefined && args.gridSize !== null && typeof args.gridSize !== 'number') {
          throw new Error('gridSize must be a number or null.')
        }
        const theme = args.theme === 'dark' || args.theme === 'light' ? args.theme : undefined
        if (args.theme !== undefined && !theme) throw new Error('theme must be light or dark.')
        const patch: { name?: string; theme?: 'light' | 'dark'; gridSize?: number | null } = {}
        if (workspaceName) patch.name = workspaceName
        if (theme) patch.theme = theme
        if (typeof args.gridSize === 'number' || args.gridSize === null) patch.gridSize = args.gridSize as number | null
        if (Object.keys(patch).length) await api.updateWorkspace(patch)
        if (theme) setTheme(theme)
        await refreshDashboard()
        return { settings: await currentSettings() }
      },
      create_backup: async () => {
        const backup = await api.exportBackup()
        return { backup }
      },
      restore_backup: async (args) => {
        const backup = args.backup
        if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
          throw new Error('backup must be an object returned by create_backup.')
        }
        const payload = backup as unknown as BackupPayload
        if (!Array.isArray(payload.scenes) || !payload.index) {
          throw new Error('backup must include index and scenes.')
        }
        const result = await api.restoreBackup(payload)
        const prefs = getPreferences()
        if (prefs.theme) setTheme(prefs.theme)
        await refreshDashboard()
        return result
      },
      export_backup_zip: async () => {
        const backup = await api.exportBackup()
        const { blob } = await backupToZip(backup)
        return {
          filename: backupFileName(),
          base64: await blobToBase64(blob),
          bytes: blob.size,
        }
      },
      restore_backup_zip: async (args) => {
        const base64 = str(args.base64, 'base64')
        const bytes = base64ToBytes(base64)
        const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/zip' })
        const backup = await parseBackupZip(blob)
        const result = await api.restoreBackup(backup)
        const prefs = getPreferences()
        if (prefs.theme) setTheme(prefs.theme)
        await refreshDashboard()
        return result
      },
    }
  }, [navigate])

  useAgentScope('shell', handlers)
  return null
}

