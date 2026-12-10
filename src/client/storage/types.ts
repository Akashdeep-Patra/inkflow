import type { Collection, Comment, LibraryItem, Scene, SceneContent, SceneMeta, Workspace, WorkspaceSettings } from '../../shared/types'

export type IndexData = {
  workspace: Workspace
  workspaces: Workspace[]
  collections: Collection[]
  scenes: SceneMeta[]
  libraries: LibraryItem[]
  settings: WorkspaceSettings
  lastSceneId: string | null
}

export interface StorageProvider {
  kind: 'indexeddb' | 'filesystem'
  init(): Promise<void>
  loadIndex(): Promise<IndexData>
  saveIndex(index: IndexData): Promise<void>
  loadScene(id: string): Promise<SceneContent | null>
  saveScene(scene: Scene): Promise<void>
  deleteScene(id: string): Promise<void>
  loadComments(sceneId: string): Promise<Comment[]>
  saveComment(c: Comment): Promise<void>
  deleteComment(id: string): Promise<void>
  loadLibrary(): Promise<LibraryItem[]>
  saveLibrary(item: LibraryItem): Promise<void>
  deleteLibrary(id: string): Promise<void>
}