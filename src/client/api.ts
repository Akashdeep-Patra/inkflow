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
  WorkspaceData,
  WorkspaceSettings,
} from '../shared/types'

let workspaceId: string | null = localStorage.getItem('excalidraw.workspace')

export function setWorkspace(id: string | null) {
  workspaceId = id
  if (id) localStorage.setItem('excalidraw.workspace', id)
  else localStorage.removeItem('excalidraw.workspace')
}

export function getWorkspace() {
  return workspaceId
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(workspaceId ? { 'x-workspace': workspaceId } : {}),
      ...(init.headers ?? {}),
    },
  })
  const body = (await response.json().catch(() => null)) as (T & { error?: string; scene?: Scene }) | null
  if (!response.ok)
    throw new ApiError(body?.error || 'The request failed. Please try again.', response.status)
  return body as T
}

export const api = {
  session: () => request<Session>('/api/session'),
  workspace: () => request<WorkspaceData>('/api/workspace'),
  updateWorkspace: (patch: Partial<WorkspaceSettings> & { name?: string; byokKey?: string }) =>
    request<{ settings: WorkspaceSettings }>('/api/workspace', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  scenes: () => request<{ scenes: SceneMeta[] }>('/api/scenes'),
  scene: (id: string) => request<{ scene: Scene; canEdit: boolean }>(`/api/scenes/${id}`),
  createScene: (body: { title?: string; collectionId?: string | null; content?: SceneContent; thumbnail?: string | null }) =>
    request<{ scene: Scene }>('/api/scenes', { method: 'POST', body: JSON.stringify(body) }),
  updateScene: (
    id: string,
    body: {
      title?: string
      favorite?: boolean
      collectionId?: string | null
      content?: SceneContent
      thumbnail?: string | null
      version?: number
    },
  ) =>
    request<{ scene: Scene }>(`/api/scenes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteScene: (id: string) => request<{ ok: boolean }>(`/api/scenes/${id}`, { method: 'DELETE' }),
  duplicateScene: (id: string) =>
    request<{ scene: Scene }>(`/api/scenes/${id}/duplicate`, { method: 'POST' }),
  collections: () => request<{ collections: Collection[] }>('/api/collections'),
  createCollection: (name: string) =>
    request<{ collection: Collection }>('/api/collections', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  renameCollection: (id: string, name: string) =>
    request<{ collection: Collection }>(`/api/collections/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),
  deleteCollection: (id: string) =>
    request<{ ok: boolean }>(`/api/collections/${id}`, { method: 'DELETE' }),
  comments: (sceneId: string) => request<{ comments: Comment[] }>(`/api/scenes/${sceneId}/comments`),
  addComment: (sceneId: string, body: { body: string; elementId?: string | null; x: number; y: number }) =>
    request<{ comment: Comment }>(`/api/scenes/${sceneId}/comments`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateComment: (id: string, body: { resolved?: boolean; body?: string }) =>
    request<{ comment: Comment }>(`/api/comments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteComment: (id: string) => request<{ ok: boolean }>(`/api/comments/${id}`, { method: 'DELETE' }),
  shareLinks: (sceneId: string) => request<{ links: ShareLink[] }>(`/api/scenes/${sceneId}/share`),
  share: (sceneId: string, permission: 'view' | 'edit') =>
    request<{ link: ShareLink }>(`/api/scenes/${sceneId}/share`, {
      method: 'POST',
      body: JSON.stringify({ permission }),
    }),
  unshare: (sceneId: string, linkId: string) =>
    request<{ ok: boolean }>(`/api/scenes/${sceneId}/share/${linkId}`, { method: 'DELETE' }),
  saveLibrary: (body: { name: string; elements: unknown[] }) =>
    request<{ library: LibraryItem }>('/api/library', { method: 'POST', body: JSON.stringify(body) }),
  deleteLibrary: (id: string) => request<{ ok: boolean }>(`/api/library/${id}`, { method: 'DELETE' }),
  invite: (email: string, role: string) =>
    request<{ invite: Invite }>('/api/invites', { method: 'POST', body: JSON.stringify({ email, role }) }),
  removeMember: (sub: string) =>
    request<{ ok: boolean }>(`/api/members/${encodeURIComponent(sub)}`, { method: 'DELETE' }),
  apiKeys: () => request<{ keys: ApiKeyInfo[] }>('/api/api-keys'),
  createApiKey: (name: string) =>
    request<{ key: { id: string; name: string; secret: string } }>('/api/api-keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteApiKey: (id: string) =>
    request<{ ok: boolean }>(`/api/api-keys/${id}`, { method: 'DELETE' }),
  logs: () => request<{ logs: ActivityLog[] }>('/api/logs'),
  useAi: () => request<{ ai: { used: number; limit: number; byok: boolean } }>('/api/ai/use', { method: 'POST' }),
  presence: (sceneId: string) =>
    request<{ users: Array<{ sub: string; name: string; x: number; y: number }> }>(
      `/api/scenes/${sceneId}/presence`,
    ),
  sendPresence: (sceneId: string, x: number, y: number) =>
    request<{ ok: boolean }>(`/api/scenes/${sceneId}/presence`, {
      method: 'POST',
      body: JSON.stringify({ x, y }),
    }),
  acceptInvite: (code: string) =>
    request<{ workspaceId: string }>('/api/invites/accept', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  publicScene: (token: string) =>
    request<{
      scene: Scene
      permission: 'view' | 'edit'
      workspaceName: string
      settings: WorkspaceSettings
    }>(`/api/public/scenes/${token}`),
  savePublicScene: (token: string, content: SceneContent) =>
    request<{ scene: Scene }>(`/api/public/scenes/${token}`, {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    }),
}
