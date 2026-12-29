import { create } from 'zustand'
import type { LibraryItem, SceneMeta, Session, WorkspaceData } from '@/shared/types'
import { api, setWorkspace } from '../api'
import { kindForMessage, useSnackbarStore } from './snackbar'
import { download, sceneThumbnail } from '../lib/render'
import { backupFileName, backupToZip, parseBackupFromFolder, parseBackupZip, type BackupPayload } from '../lib/backup'
import { canvasBackground, type Theme } from '../lib/theme'
import { randomUuid } from '../lib/ids'

export type DashboardStatus = 'idle' | 'loading' | 'ready' | 'timeout' | 'error'

/**
 * One store for the dashboard shell and the screens under it.
 *
 * The sidebar and the page both read this store, so a route change swaps only
 * the page: the sidebar keeps its DOM and does not reload the workspace. State
 * lives in zustand (not React context), so a component re-renders only when the
 * slice it selects changes.
 *
 * The current view is NOT stored here. The URL is the source of truth, and the
 * routes read it through the router.
 */
type DashboardStore = {
  session: Session
  data: WorkspaceData | null
  status: DashboardStatus
  error: string
  query: string
  busy: boolean
  creatingCollection: boolean
  collectionName: string
  collectionQuery: string
  packQuery: string
  renamingCollection: { id: string; name: string } | null
  renaming: { id: string; title: string } | null
  settings: { name: string; grid: number | null }
  thumbTick: number

  load: () => Promise<void>
  refresh: () => Promise<void>
  retry: () => Promise<void>
  flash: (message: string) => void
  flashError: (message: string) => void
  flashSuccess: (message: string) => void
  flashWarning: (message: string) => void
  run: (action: () => Promise<unknown>, message?: string) => Promise<boolean>

  setQuery: (value: string) => void
  setCreatingCollection: (value: boolean) => void
  setCollectionName: (value: string) => void
  setCollectionQuery: (value: string) => void
  setPackQuery: (value: string) => void
  setRenamingCollection: (value: { id: string; name: string } | null) => void
  setRenaming: (value: { id: string; title: string } | null) => void
  setSettings: (value: Partial<{ name: string; grid: number | null }>) => void
  clearError: () => void
  saveSettings: (theme: Theme) => Promise<void>

  addCollection: (name: string) => Promise<void>
  renameCollection: (id: string, name: string) => Promise<void>
  removeCollection: (id: string) => Promise<void>

  createScene: (collectionId: string | null) => Promise<string | null>
  duplicateScene: (id: string) => Promise<void>
  deleteScene: (scene: SceneMeta) => Promise<void>
  moveScene: (id: string, collectionId: string | null, message?: string) => Promise<void>
  renameScene: (id: string, title: string) => Promise<void>
  toggleFavorite: (scene: SceneMeta) => Promise<void>

  addPack: (item: LibraryItem) => Promise<string | null>
  removePack: (item: LibraryItem) => Promise<void>

  createBackup: () => Promise<void>
  restoreFromZip: (file: File) => Promise<void>
  restoreFromFolder: () => Promise<void>
  stampThumbnails: () => Promise<void>
}

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export const useDashboardStore = create<DashboardStore>()((set, get) => ({
  session: { user: { sub: 'local', name: 'Local' }, mode: 'local', database: true },
  data: null,
  status: 'idle',
  error: '',
  query: '',
  busy: false,
  creatingCollection: false,
  collectionName: '',
  collectionQuery: '',
  packQuery: '',
  renamingCollection: null,
  renaming: null,
  settings: { name: '', grid: null },
  thumbTick: 0,

  async load() {
    if (get().status === 'loading' || get().status === 'ready') return
    set({ status: 'loading', error: '' })
    const timer = setTimeout(() => {
      if (get().status === 'loading') set({ status: 'timeout' })
    }, 6000)
    try {
      const workspace = await api.workspace()
      setWorkspace(workspace.workspace.id)
      set({ data: workspace, status: 'ready', error: '', settings: { name: workspace.workspace.name, grid: workspace.settings.gridSize } })
    } catch (e) {
      set({ status: 'error', error: message(e, 'Could not load your workspace.') })
    } finally {
      clearTimeout(timer)
    }
  },

  async refresh() {
    try {
      const workspace = await api.workspace()
      setWorkspace(workspace.workspace.id)
      set((state) => ({
        data: workspace,
        status: 'ready',
        error: '',
        // Keep an edited draft; take the stored name and grid only at load.
        settings: state.data ? state.settings : { name: workspace.workspace.name, grid: workspace.settings.gridSize },
      }))
    } catch (e) {
      set({ status: 'error', error: message(e, 'Could not load your workspace.') })
    }
  },

  async retry() {
    set({ status: 'idle', error: '' })
    await get().load()
  },

  flash(notice) {
    // One message surface for the app: the snackbar queue, not a local bar.
    useSnackbarStore.getState().push(kindForMessage(notice), notice)
  },

  flashError(messageText) {
    useSnackbarStore.getState().error(messageText)
  },

  flashSuccess(messageText) {
    useSnackbarStore.getState().success(messageText)
  },

  flashWarning(messageText) {
    useSnackbarStore.getState().warning(messageText)
  },

  async run(action, success) {
    set({ busy: true, error: '' })
    try {
      await action()
      await get().refresh()
      if (success) get().flashSuccess(success)
      return true
    } catch (e) {
      const text = message(e, 'Something went wrong.')
      set({ error: text })
      get().flashError(text)
      return false
    } finally {
      set({ busy: false })
    }
  },

  setQuery: (query) => set({ query }),
  setCreatingCollection: (creatingCollection) => set({ creatingCollection }),
  setCollectionName: (collectionName) => set({ collectionName }),
  setCollectionQuery: (collectionQuery) => set({ collectionQuery }),
  setPackQuery: (packQuery) => set({ packQuery }),
  setRenamingCollection: (renamingCollection) => set({ renamingCollection }),
  setRenaming: (renaming) => set({ renaming }),
  setSettings: (patch) => set((state) => ({ settings: { ...state.settings, ...patch } })),
  clearError: () => set({ error: '' }),

  async saveSettings(theme) {
    await get().run(async () => {
      const { settings } = get()
      await api.updateWorkspace({ name: settings.name, theme, gridSize: settings.grid })
    }, 'Settings saved.')
  },

  async addCollection(name) {
    await get().run(async () => {
      await api.createCollection(name)
      set({ collectionName: '', creatingCollection: false })
    }, 'Collection created.')
  },

  async renameCollection(id, name) {
    const value = name.trim()
    if (!value) return
    await get().run(async () => {
      await api.renameCollection(id, value)
      set({ renamingCollection: null })
    }, 'Collection renamed.')
  },

  async removeCollection(id) {
    await get().run(async () => {
      await api.deleteCollection(id)
    }, 'Collection deleted.')
  },

  async createScene(collectionId) {
    let id: string | null = null
    await get().run(async () => {
      const result = await api.createScene({ title: 'Untitled', collectionId })
      id = result.scene.id
    })
    return id
  },

  async duplicateScene(id) {
    await get().run(async () => {
      await api.duplicateScene(id)
    }, 'Scene duplicated.')
  },

  async deleteScene(scene) {
    if (!confirm(`Delete “${scene.title}”?`)) return
    await get().run(async () => {
      await api.deleteScene(scene.id)
    }, 'Scene deleted.')
  },

  async moveScene(id, collectionId, success) {
    await get().run(async () => {
      await api.updateScene(id, { collectionId })
    }, success)
  },

  async renameScene(id, title) {
    await get().run(async () => {
      await api.updateScene(id, { title })
      set({ renaming: null })
    })
  },

  async toggleFavorite(scene) {
    await get().run(async () => {
      await api.updateScene(scene.id, { favorite: !scene.favorite })
    })
  },

  async addPack(item) {
    let id: string | null = null
    await get().run(async () => {
      const elements = item.elements.map((el) => ({ ...el, id: randomUuid() }))
      // Give the new card a picture right away, so it never opens as a blank card.
      const thumbnail = await sceneThumbnail(elements, canvasBackground())
      const result = await api.createScene({ title: item.name, thumbnail, content: { elements, appState: {} } })
      id = result.scene.id
    })
    return id
  },

  async removePack(item) {
    if (!confirm(`Delete “${item.name}” from the shapes library?`)) return
    await get().run(async () => {
      await api.deleteLibrary(item.id)
    }, 'Shape pack deleted.')
  },

  async createBackup() {
    await get().run(async () => {
      const payload = await api.exportBackup()
      const { blob, manifest } = await backupToZip(payload)
      download(backupFileName(), blob, 'application/zip')
      get().flashSuccess(`Backup saved: ${manifest.counts.scenes} scenes, ${manifest.counts.libraries} shape packs.`)
    })
  },

  async restoreFromZip(file) {
    try {
      const payload = await parseBackupZip(file)
      await restore(payload, 'this backup')
    } catch (e) {
      get().flashError(message(e, 'Could not read the backup.'))
    }
  },

  async restoreFromFolder() {
    try {
      const handle = await (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker()
      const payload = await parseBackupFromFolder(handle)
      await restore(payload, 'this folder')
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') get().flashError(message(e, 'Could not read that folder.'))
    }
  },

  // Card pictures are baked images, so they must be redrawn for the theme on
  // screen. The guard is per session, never a stored flag: one bad save used
  // to poison localStorage and pictures stayed wrong forever.
  async stampThumbnails() {
    const data = get().data
    if (!data?.scenes.length) return
    const background = canvasBackground()
    for (const scene of data.scenes) {
      try {
        const full = await api.scene(scene.id)
        const thumbnail = await sceneThumbnail(full.scene.content.elements, background)
        if (!thumbnail) continue
        await api.updateScene(scene.id, { thumbnail })
      } catch {
        /* keep the old picture */
      }
    }
    await get().refresh()
    set((state) => ({ thumbTick: state.thumbTick + 1 }))
  },
}))

/** Restore talks to the user twice, so it sits outside the store object. */
async function restore(payload: BackupPayload, from: string) {
  if (!confirm(`Restore ${from}? This replaces all local scenes, shapes and settings.`)) return
  const store = useDashboardStore
  const ok = await store.getState().run(async () => {
    await api.restoreBackup(payload)
  })
  if (!ok) return
  store.getState().flashSuccess('Restored. Reloading…')
  setTimeout(() => window.location.reload(), 900)
}
