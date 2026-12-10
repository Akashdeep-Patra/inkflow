import { isSameOriginRequest } from '@freebuff/auth'
import type { FreebuffUser } from '@freebuff/auth'
import { Hono, type Context, type Next } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { appOrigin, currentUser, isLocalPreview, type Env } from './auth'
import {
  DEFAULT_SETTINGS,
  ensureSchema,
  mapCollection,
  mapComment,
  mapInvite,
  mapLibrary,
  mapLog,
  mapMember,
  mapScene,
  mapSceneMeta,
  mapShare,
  mapWorkspace,
  parseContent,
  readSettings,
  type SceneRow,
} from './db'
import type { SceneContent, SceneElement } from '../shared/types'

type Variables = {
  user: FreebuffUser
  db: D1Database
  workspaceId: string
  role: 'owner' | 'admin' | 'member' | 'viewer'
}
type AppContext = { Bindings: Env; Variables: Variables }
type Authenticate = (request: Request, env: Env) => Promise<FreebuffUser | null>

const WRITE_ROLES = new Set(['owner', 'admin', 'member'])
const ADMIN_ROLES = new Set(['owner', 'admin'])
const MAX_CONTENT = 4 * 1024 * 1024

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const clampText = (value: string, max: number) =>
  value.replace(/\s+/g, ' ').trim().slice(0, max)

function sanitizeContent(value: unknown): SceneContent | null {
  if (!isRecord(value) || !Array.isArray(value.elements)) return null
  if (value.elements.length > 5000) return null
  const elements = value.elements.filter(isRecord).map((element) => {
    const next = { ...element } as SceneElement
    next.id = String(next.id ?? '')
    next.type = String(next.type ?? 'rectangle') as SceneElement['type']
    for (const key of ['x', 'y', 'width', 'height', 'angle'] as const) {
      next[key] = Number.isFinite(Number(next[key])) ? Number(next[key]) : 0
    }
    next.version = Number.isFinite(Number(next.version))
      ? Number(next.version)
      : 1
    return next
  })
  const appState = isRecord(value.appState) ? value.appState : {}
  return { elements, appState }
}

function safeJson(value: unknown, max: number): string | null {
  try {
    const text = JSON.stringify(value)
    return text.length > max ? null : text
  } catch {
    return null
  }
}

export function createApp(authenticate: Authenticate = currentUser) {
  const app = new Hono<AppContext>()

  app.get('/api/health', (c) => c.json({ ok: true }))
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    await next()
  })

  app.get('/api/session', async (c) => {
    const user = await authenticate(c.req.raw, c.env)
    return c.json({
      user,
      mode: isLocalPreview(c.req.raw, c.env)
        ? 'local'
        : c.env.FREEBUFF_CLIENT_ID && c.env.APP_ORIGIN
          ? 'freebuff'
          : 'setup',
      database: Boolean(c.env.DB),
    })
  })

  // ---- helpers -------------------------------------------------------------
  async function ensureWorkspace(
    db: D1Database,
    user: FreebuffUser,
  ): Promise<string> {
    const id = `ws_${user.sub}`
    const existing = await db
      .prepare('SELECT id FROM workspaces WHERE owner_sub = ? LIMIT 1')
      .bind(user.sub)
      .first<{ id: string }>()
    if (existing) {
      await db
        .prepare(
          'INSERT OR IGNORE INTO members (workspace_id, sub, name, email, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(
          existing.id,
          user.sub,
          user.name || 'You',
          user.email ?? null,
          'owner',
          Date.now(),
        )
        .run()
      return existing.id
    }
    const now = Date.now()
    await db
      .prepare(
        'INSERT INTO workspaces (id, name, owner_sub, settings, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(id, `${user.name || 'My'} workspace`, user.sub, JSON.stringify(DEFAULT_SETTINGS), now)
      .run()
    await db
      .prepare(
        'INSERT INTO members (workspace_id, sub, name, email, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(id, user.sub, user.name || 'You', user.email ?? null, 'owner', now)
      .run()
    return id
  }

  async function resolveWorkspace(
    db: D1Database,
    user: FreebuffUser,
    requested: string | null,
  ): Promise<{ id: string; role: Variables['role'] } | null> {
    const own = await ensureWorkspace(db, user)
    if (!requested || requested === own) return { id: own, role: 'owner' }
    const member = await db
      .prepare('SELECT role FROM members WHERE workspace_id = ? AND sub = ?')
      .bind(requested, user.sub)
      .first<{ role: Variables['role'] }>()
    return member ? { id: requested, role: member.role } : null
  }

  async function writeLog(
    db: D1Database,
    workspaceId: string,
    actor: string,
    action: string,
    target: string,
  ) {
    await db
      .prepare(
        'INSERT INTO logs (id, workspace_id, actor_name, action, target, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(crypto.randomUUID(), workspaceId, actor, action, target, Date.now())
      .run()
  }

  async function sceneRow(
    db: D1Database,
    id: string,
    workspaceId: string,
  ): Promise<SceneRow | null> {
    return db
      .prepare('SELECT * FROM scenes WHERE id = ? AND workspace_id = ?')
      .bind(id, workspaceId)
      .first<SceneRow>()
  }

  async function aiUsage(db: D1Database, workspaceId: string) {
    const day = new Date().toISOString().slice(0, 10)
    const row = await db
      .prepare('SELECT used FROM ai_usage WHERE workspace_id = ? AND day = ?')
      .bind(workspaceId, day)
      .first<{ used: number }>()
    const workspace = await db
      .prepare('SELECT settings FROM workspaces WHERE id = ?')
      .bind(workspaceId)
      .first<{ settings: string }>()
    const settings = readSettings(workspace?.settings ?? '{}')
    return { used: row?.used ?? 0, limit: 100, byok: settings.byokSet }
  }

  // ---- session auth for app routes ----------------------------------------
  const appAuth = async (c: Context<AppContext>, next: Next) => {
    const user = await authenticate(c.req.raw, c.env)
    if (!user) return c.json({ error: 'Sign in required.' }, 401)
    if (!['GET', 'HEAD'].includes(c.req.method)) {
      const origin = appOrigin(c.req.raw, c.env)
      if (!origin || !isSameOriginRequest(c.req.raw, origin))
        return c.json({ error: 'Cross-origin request refused.' }, 403)
    }
    if (!c.env.DB)
      return c.json(
        { error: 'This app is still being set up. Please try again later.' },
        503,
      )
    await ensureSchema(c.env.DB)
    const workspace = await resolveWorkspace(
      c.env.DB,
      user,
      c.req.header('x-workspace') || c.req.query('workspace') || null,
    )
    if (!workspace)
      return c.json({ error: 'Workspace not found.' }, 404)
    c.set('user', user)
    c.set('db', c.env.DB)
    c.set('workspaceId', workspace.id)
    c.set('role', workspace.role)
    await next()
  }

  app.use('/api/workspace', appAuth)
  app.use('/api/workspaces', appAuth)
  app.use('/api/scenes*', appAuth)
  app.use('/api/collections*', appAuth)
  app.use('/api/comments*', appAuth)
  app.use('/api/library*', appAuth)
  app.use('/api/members*', appAuth)
  app.use('/api/invites*', appAuth)
  app.use('/api/api-keys*', appAuth)
  app.use('/api/logs*', appAuth)
  app.use('/api/ai*', appAuth)

  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_CONTENT,
      onError: (c) => c.json({ error: 'Request is too large.' }, 413),
    }),
  )

  const canWrite = (c: Context<AppContext>, roles: Set<string>) =>
    roles.has(c.get('role'))

  // ---- workspace -----------------------------------------------------------
  app.get('/api/workspaces', async (c) => {
    const db = c.get('db')
    const rows = await db
      .prepare(
        'SELECT w.*, m.role FROM workspaces w JOIN members m ON m.workspace_id = w.id WHERE m.sub = ? ORDER BY w.created_at ASC',
      )
      .bind(c.get('user').sub)
      .all<Record<string, unknown>>()
    return c.json({
      workspaces: rows.results.map((row) =>
        mapWorkspace(row, String(row.role) as Variables['role']),
      ),
    })
  })

  app.get('/api/workspace', async (c) => {
    const db = c.get('db')
    const workspaceId = c.get('workspaceId')
    const workspace = await db
      .prepare('SELECT * FROM workspaces WHERE id = ?')
      .bind(workspaceId)
      .first<Record<string, unknown>>()
    if (!workspace) return c.json({ error: 'Workspace not found.' }, 404)
    const [members, invites, collections, scenes, libraries, workspaces, ai] =
      await Promise.all([
        db
          .prepare('SELECT * FROM members WHERE workspace_id = ? ORDER BY created_at ASC')
          .bind(workspaceId)
          .all<Record<string, unknown>>(),
        db
          .prepare('SELECT * FROM invites WHERE workspace_id = ? ORDER BY created_at DESC')
          .bind(workspaceId)
          .all<Record<string, unknown>>(),
        db
          .prepare(
            `SELECT c.*, (SELECT COUNT(*) FROM scenes s WHERE s.collection_id = c.id) AS scene_count
             FROM collections c WHERE c.workspace_id = ? ORDER BY c.created_at ASC`,
          )
          .bind(workspaceId)
          .all<Record<string, unknown>>(),
        db
          .prepare(
            'SELECT * FROM scenes WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 500',
          )
          .bind(workspaceId)
          .all<SceneRow>(),
        db
          .prepare('SELECT * FROM libraries WHERE workspace_id = ? ORDER BY created_at ASC')
          .bind(workspaceId)
          .all<Record<string, unknown>>(),
        db
          .prepare(
            'SELECT w.*, m.role FROM workspaces w JOIN members m ON m.workspace_id = w.id WHERE m.sub = ? ORDER BY w.created_at ASC',
          )
          .bind(c.get('user').sub)
          .all<Record<string, unknown>>(),
        aiUsage(db, workspaceId),
      ])
    const shares = await db
      .prepare(
        'SELECT DISTINCT scene_id FROM share_links WHERE scene_id IN (SELECT id FROM scenes WHERE workspace_id = ?)',
      )
      .bind(workspaceId)
      .all<{ scene_id: string }>()
    const shared = new Set(shares.results.map((row) => row.scene_id))
    return c.json({
      workspace: mapWorkspace(workspace, c.get('role')),
      workspaces: workspaces.results.map((row) =>
        mapWorkspace(row, String(row.role) as Variables['role']),
      ),
      members: members.results.map(mapMember),
      invites: invites.results.map(mapInvite),
      collections: collections.results.map(mapCollection),
      scenes: scenes.results.map((row) => mapSceneMeta(row, shared.has(row.id))),
      libraries: libraries.results.map(mapLibrary),
      ai,
      settings: readSettings(String(workspace.settings)),
    })
  })

  app.patch('/api/workspace', async (c) => {
    if (!canWrite(c, ADMIN_ROLES))
      return c.json({ error: 'Only admins can change the workspace.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body)) return c.json({ error: 'Invalid workspace update.' }, 400)
    const db = c.get('db')
    const workspaceId = c.get('workspaceId')
    const row = await db
      .prepare('SELECT * FROM workspaces WHERE id = ?')
      .bind(workspaceId)
      .first<Record<string, unknown>>()
    if (!row) return c.json({ error: 'Workspace not found.' }, 404)
    const settings = readSettings(String(row.settings))
    if (typeof body.name === 'string' && body.name.trim())
      await db
        .prepare('UPDATE workspaces SET name = ? WHERE id = ?')
        .bind(clampText(body.name, 60), workspaceId)
        .run()
    const next = { ...settings }
    if (body.theme === 'light' || body.theme === 'dark') next.theme = body.theme
    if (body.gridSize === null) next.gridSize = null
    else if (typeof body.gridSize === 'number' && body.gridSize >= 5 && body.gridSize <= 100)
      next.gridSize = body.gridSize
    if (typeof body.aiModel === 'string') next.aiModel = clampText(body.aiModel, 80)
    if (typeof body.aiEnabled === 'boolean') next.aiEnabled = body.aiEnabled
    if (typeof body.byokKey === 'string')
      next.byokSet = body.byokKey.trim().length > 0
    await db
      .prepare('UPDATE workspaces SET settings = ? WHERE id = ?')
      .bind(JSON.stringify(next), workspaceId)
      .run()
    return c.json({ settings: next })
  })

  // ---- scenes --------------------------------------------------------------
  app.get('/api/scenes', async (c) => {
    const db = c.get('db')
    const rows = await db
      .prepare(
        'SELECT * FROM scenes WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 500',
      )
      .bind(c.get('workspaceId'))
      .all<SceneRow>()
    const shares = await db
      .prepare(
        'SELECT DISTINCT scene_id FROM share_links WHERE scene_id IN (SELECT id FROM scenes WHERE workspace_id = ?)',
      )
      .bind(c.get('workspaceId'))
      .all<{ scene_id: string }>()
    const shared = new Set(shares.results.map((row) => row.scene_id))
    const query = (c.req.query('query') || '').toLowerCase()
    const collection = c.req.query('collection')
    const favorite = c.req.query('favorite')
    const list = rows.results
      .filter((row) => !collection || row.collection_id === collection)
      .filter((row) => favorite !== '1' || row.favorite)
      .filter((row) => !query || row.title.toLowerCase().includes(query))
      .map((row) => mapSceneMeta(row, shared.has(row.id)))
    return c.json({ scenes: list })
  })

  app.post('/api/scenes', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    const data = isRecord(body) ? body : {}
    const content = data.content === undefined ? { elements: [], appState: {} } : sanitizeContent(data.content)
    if (!content) return c.json({ error: 'Invalid scene content.' }, 400)
    const db = c.get('db')
    const id = crypto.randomUUID()
    const now = Date.now()
    const title = clampText(String(data.title ?? 'Untitled'), 120) || 'Untitled'
    const collectionId =
      typeof data.collectionId === 'string' && data.collectionId
        ? data.collectionId
        : null
    await db
      .prepare(
        `INSERT INTO scenes (id, workspace_id, owner_sub, collection_id, title, content, thumbnail, favorite, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
      )
      .bind(
        id,
        c.get('workspaceId'),
        c.get('user').sub,
        collectionId,
        title,
        JSON.stringify(content),
        null,
        now,
        now,
      )
      .run()
    await writeLog(db, c.get('workspaceId'), c.get('user').name || 'Someone', 'created scene', title)
    const row = await sceneRow(db, id, c.get('workspaceId'))
    return c.json({ scene: row ? mapScene(row) : null }, 201)
  })

  app.get('/api/scenes/:id', async (c) => {
    const db = c.get('db')
    const row = await sceneRow(db, c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    const shares = await db
      .prepare('SELECT id FROM share_links WHERE scene_id = ? LIMIT 1')
      .bind(row.id)
      .first<{ id: string }>()
    return c.json({
      scene: mapScene(row, Boolean(shares)),
      canEdit: canWrite(c, WRITE_ROLES),
    })
  })

  app.patch('/api/scenes/:id', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body)) return c.json({ error: 'Invalid scene update.' }, 400)
    const db = c.get('db')
    const workspaceId = c.get('workspaceId')
    const existing = await sceneRow(db, c.req.param('id'), workspaceId)
    if (!existing) return c.json({ error: 'Scene not found.' }, 404)
    if (
      typeof body.version === 'number' &&
      body.version !== existing.version
    ) {
      return c.json(
        { error: 'This scene changed in another tab.', scene: mapScene(existing) },
        409,
      )
    }
    let content = existing.content
    if (body.content !== undefined) {
      const next = sanitizeContent(body.content)
      if (!next) return c.json({ error: 'Invalid scene content.' }, 400)
      content = JSON.stringify(next)
    }
    const title =
      typeof body.title === 'string'
        ? clampText(body.title, 120) || 'Untitled'
        : existing.title
    const thumbnail =
      typeof body.thumbnail === 'string' && body.thumbnail.length < 400_000
        ? body.thumbnail
        : existing.thumbnail
    const favorite =
      typeof body.favorite === 'boolean' ? Number(body.favorite) : existing.favorite
    const collectionId =
      body.collectionId === null
        ? null
        : typeof body.collectionId === 'string'
          ? body.collectionId
          : existing.collection_id
    const result = await db
      .prepare(
        `UPDATE scenes SET title = ?, content = ?, thumbnail = ?, favorite = ?, collection_id = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND workspace_id = ? RETURNING *`,
      )
      .bind(
        title,
        content,
        thumbnail,
        favorite,
        collectionId,
        Date.now(),
        existing.id,
        workspaceId,
      )
      .first<SceneRow>()
    return c.json({ scene: result ? mapScene(result) : null })
  })

  app.delete('/api/scenes/:id', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const db = c.get('db')
    const row = await sceneRow(db, c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    await db.batch([
      db.prepare('DELETE FROM share_links WHERE scene_id = ?').bind(row.id),
      db.prepare('DELETE FROM comments WHERE scene_id = ?').bind(row.id),
      db.prepare('DELETE FROM presence WHERE scene_id = ?').bind(row.id),
      db.prepare('DELETE FROM scenes WHERE id = ?').bind(row.id),
    ])
    await writeLog(
      db,
      c.get('workspaceId'),
      c.get('user').name || 'Someone',
      'deleted scene',
      row.title,
    )
    return c.json({ ok: true })
  })

  app.post('/api/scenes/:id/duplicate', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const db = c.get('db')
    const row = await sceneRow(db, c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    const id = crypto.randomUUID()
    const now = Date.now()
    await db
      .prepare(
        `INSERT INTO scenes (id, workspace_id, owner_sub, collection_id, title, content, thumbnail, favorite, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
      )
      .bind(
        id,
        c.get('workspaceId'),
        c.get('user').sub,
        row.collection_id,
        `${row.title} copy`.slice(0, 120),
        row.content,
        row.thumbnail,
        now,
        now,
      )
      .run()
    const copy = await sceneRow(db, id, c.get('workspaceId'))
    return c.json({ scene: copy ? mapScene(copy) : null }, 201)
  })

  // ---- sharing -------------------------------------------------------------
  app.get('/api/scenes/:id/share', async (c) => {
    const db = c.get('db')
    const row = await sceneRow(db, c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    const links = await db
      .prepare('SELECT * FROM share_links WHERE scene_id = ? ORDER BY created_at DESC')
      .bind(row.id)
      .all<Record<string, unknown>>()
    return c.json({ links: links.results.map(mapShare) })
  })

  app.post('/api/scenes/:id/share', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    const permission = isRecord(body) && body.permission === 'edit' ? 'edit' : 'view'
    const db = c.get('db')
    const row = await sceneRow(db, c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    const existing = await db
      .prepare('SELECT * FROM share_links WHERE scene_id = ? AND permission = ?')
      .bind(row.id, permission)
      .first<Record<string, unknown>>()
    if (existing) return c.json({ link: mapShare(existing) })
    const link = {
      id: crypto.randomUUID(),
      sceneId: row.id,
      permission: permission as 'view' | 'edit',
      createdAt: Date.now(),
    }
    await db
      .prepare('INSERT INTO share_links (id, scene_id, permission, created_at) VALUES (?, ?, ?, ?)')
      .bind(link.id, link.sceneId, link.permission, link.createdAt)
      .run()
    await writeLog(
      db,
      c.get('workspaceId'),
      c.get('user').name || 'Someone',
      'shared scene',
      row.title,
    )
    return c.json({ link }, 201)
  })

  app.delete('/api/scenes/:id/share/:linkId', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const db = c.get('db')
    const row = await sceneRow(db, c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    await db
      .prepare('DELETE FROM share_links WHERE id = ? AND scene_id = ?')
      .bind(c.req.param('linkId'), row.id)
      .run()
    return c.json({ ok: true })
  })

  // public share access (no account needed)
  app.get('/api/public/scenes/:token', async (c) => {
    if (!c.env.DB) return c.json({ error: 'Unavailable.' }, 503)
    await ensureSchema(c.env.DB)
    const link = await c.env.DB
      .prepare('SELECT * FROM share_links WHERE id = ?')
      .bind(c.req.param('token'))
      .first<Record<string, unknown>>()
    if (!link) return c.json({ error: 'This link is no longer available.' }, 404)
    const row = await c.env.DB
      .prepare('SELECT * FROM scenes WHERE id = ?')
      .bind(String(link.scene_id))
      .first<SceneRow>()
    if (!row) return c.json({ error: 'This scene was deleted.' }, 404)
    const workspace = await c.env.DB
      .prepare('SELECT name, settings FROM workspaces WHERE id = ?')
      .bind(row.workspace_id)
      .first<{ name: string; settings: string }>()
    return c.json({
      scene: mapScene(row, true),
      permission: link.permission,
      workspaceName: workspace?.name ?? '',
      settings: readSettings(workspace?.settings ?? '{}'),
    })
  })

  app.patch('/api/public/scenes/:token', async (c) => {
    if (!c.env.DB) return c.json({ error: 'Unavailable.' }, 503)
    await ensureSchema(c.env.DB)
    const link = await c.env.DB
      .prepare('SELECT * FROM share_links WHERE id = ?')
      .bind(c.req.param('token'))
      .first<Record<string, unknown>>()
    if (!link || link.permission !== 'edit')
      return c.json({ error: 'This link is view-only.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body)) return c.json({ error: 'Invalid scene update.' }, 400)
    const content = sanitizeContent(body.content)
    if (!content) return c.json({ error: 'Invalid scene content.' }, 400)
    const row = await c.env.DB
      .prepare(
        'UPDATE scenes SET content = ?, version = version + 1, updated_at = ? WHERE id = ? RETURNING *',
      )
      .bind(JSON.stringify(content), Date.now(), String(link.scene_id))
      .first<SceneRow>()
    return c.json({ scene: row ? mapScene(row, true) : null })
  })

  // ---- comments ------------------------------------------------------------
  app.get('/api/scenes/:id/comments', async (c) => {
    const db = c.get('db')
    const row = await sceneRow(db, c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    const rows = await db
      .prepare('SELECT * FROM comments WHERE scene_id = ? ORDER BY created_at ASC')
      .bind(row.id)
      .all<Record<string, unknown>>()
    return c.json({ comments: rows.results.map(mapComment) })
  })

  app.post('/api/scenes/:id/comments', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body) || typeof body.body !== 'string' || !body.body.trim())
      return c.json({ error: 'Write a comment first.' }, 400)
    const db = c.get('db')
    const row = await sceneRow(db, c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    const comment = {
      id: crypto.randomUUID(),
      sceneId: row.id,
      authorSub: c.get('user').sub,
      authorName: c.get('user').name || 'Someone',
      body: clampText(body.body, 2000),
      elementId: typeof body.elementId === 'string' ? body.elementId : null,
      x: Number(body.x) || 0,
      y: Number(body.y) || 0,
      resolved: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await db
      .prepare(
        `INSERT INTO comments (id, scene_id, author_sub, author_name, body, element_id, x, y, resolved, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(
        comment.id,
        comment.sceneId,
        comment.authorSub,
        comment.authorName,
        comment.body,
        comment.elementId,
        comment.x,
        comment.y,
        comment.createdAt,
        comment.updatedAt,
      )
      .run()
    return c.json({ comment }, 201)
  })

  app.patch('/api/comments/:id', async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body)) return c.json({ error: 'Invalid comment update.' }, 400)
    const db = c.get('db')
    const existing = await db
      .prepare(
        'SELECT * FROM comments WHERE id = ? AND scene_id IN (SELECT id FROM scenes WHERE workspace_id = ?)',
      )
      .bind(c.req.param('id'), c.get('workspaceId'))
      .first<Record<string, unknown>>()
    if (!existing) return c.json({ error: 'Comment not found.' }, 404)
    if (
      String(existing.author_sub) !== c.get('user').sub &&
      !canWrite(c, ADMIN_ROLES)
    )
      return c.json({ error: 'Only the author can change this comment.' }, 403)
    const resolved =
      typeof body.resolved === 'boolean' ? Number(body.resolved) : Number(existing.resolved)
    const text =
      typeof body.body === 'string' && body.body.trim()
        ? clampText(body.body, 2000)
        : String(existing.body)
    const row = await db
      .prepare(
        'UPDATE comments SET body = ?, resolved = ?, updated_at = ? WHERE id = ? RETURNING *',
      )
      .bind(text, resolved, Date.now(), String(existing.id))
      .first<Record<string, unknown>>()
    return c.json({ comment: row ? mapComment(row) : null })
  })

  app.delete('/api/comments/:id', async (c) => {
    const db = c.get('db')
    const existing = await db
      .prepare(
        'SELECT * FROM comments WHERE id = ? AND scene_id IN (SELECT id FROM scenes WHERE workspace_id = ?)',
      )
      .bind(c.req.param('id'), c.get('workspaceId'))
      .first<Record<string, unknown>>()
    if (!existing) return c.json({ error: 'Comment not found.' }, 404)
    if (
      String(existing.author_sub) !== c.get('user').sub &&
      !canWrite(c, ADMIN_ROLES)
    )
      return c.json({ error: 'Only the author can delete this comment.' }, 403)
    await db.prepare('DELETE FROM comments WHERE id = ?').bind(String(existing.id)).run()
    return c.json({ ok: true })
  })

  // ---- presence ------------------------------------------------------------
  app.get('/api/scenes/:id/presence', async (c) => {
    const db = c.get('db')
    const sceneId = c.req.param('id')
    await db
      .prepare('DELETE FROM presence WHERE scene_id = ? AND updated_at < ?')
      .bind(sceneId, Date.now() - 20_000)
      .run()
    const rows = await db
      .prepare('SELECT * FROM presence WHERE scene_id = ?')
      .bind(sceneId)
      .all<Record<string, unknown>>()
    return c.json({
      users: rows.results
        .filter((row) => String(row.sub) !== c.get('user').sub)
        .map((row) => ({
          sub: String(row.sub),
          name: String(row.name),
          x: Number(row.cursor_x ?? 0),
          y: Number(row.cursor_y ?? 0),
        })),
    })
  })

  app.post('/api/scenes/:id/presence', async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    const db = c.get('db')
    const data = isRecord(body) ? body : {}
    await db
      .prepare(
        `INSERT INTO presence (scene_id, sub, name, cursor_x, cursor_y, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(scene_id, sub) DO UPDATE SET name = excluded.name, cursor_x = excluded.cursor_x, cursor_y = excluded.cursor_y, updated_at = excluded.updated_at`,
      )
      .bind(
        c.req.param('id'),
        c.get('user').sub,
        c.get('user').name || 'Someone',
        Number(data.x) || 0,
        Number(data.y) || 0,
        Date.now(),
      )
      .run()
    return c.json({ ok: true })
  })

  // ---- collections ---------------------------------------------------------
  app.get('/api/collections', async (c) => {
    const rows = await c
      .get('db')
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM scenes s WHERE s.collection_id = c.id) AS scene_count
         FROM collections c WHERE c.workspace_id = ? ORDER BY c.created_at ASC`,
      )
      .bind(c.get('workspaceId'))
      .all<Record<string, unknown>>()
    return c.json({ collections: rows.results.map(mapCollection) })
  })

  app.post('/api/collections', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body) || typeof body.name !== 'string' || !body.name.trim())
      return c.json({ error: 'Give the collection a name.' }, 400)
    const id = crypto.randomUUID()
    const now = Date.now()
    await c
      .get('db')
      .prepare('INSERT INTO collections (id, workspace_id, name, created_at) VALUES (?, ?, ?, ?)')
      .bind(id, c.get('workspaceId'), clampText(body.name, 60), now)
      .run()
    return c.json(
      { collection: { id, name: clampText(body.name, 60), createdAt: now, sceneCount: 0 } },
      201,
    )
  })

  app.patch('/api/collections/:id', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body) || typeof body.name !== 'string' || !body.name.trim())
      return c.json({ error: 'Give the collection a name.' }, 400)
    const row = await c
      .get('db')
      .prepare('UPDATE collections SET name = ? WHERE id = ? AND workspace_id = ? RETURNING *')
      .bind(clampText(body.name, 60), c.req.param('id'), c.get('workspaceId'))
      .first<Record<string, unknown>>()
    return row
      ? c.json({ collection: mapCollection({ ...row, scene_count: 0 }) })
      : c.json({ error: 'Collection not found.' }, 404)
  })

  app.delete('/api/collections/:id', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const db = c.get('db')
    const workspaceId = c.get('workspaceId')
    const id = c.req.param('id')
    await db.batch([
      db.prepare('UPDATE scenes SET collection_id = NULL WHERE collection_id = ? AND workspace_id = ?').bind(id, workspaceId),
      db.prepare('DELETE FROM collections WHERE id = ? AND workspace_id = ?').bind(id, workspaceId),
    ])
    return c.json({ ok: true })
  })

  // ---- libraries -----------------------------------------------------------
  app.get('/api/library', async (c) => {
    const rows = await c
      .get('db')
      .prepare('SELECT * FROM libraries WHERE workspace_id = ? ORDER BY created_at ASC')
      .bind(c.get('workspaceId'))
      .all<Record<string, unknown>>()
    return c.json({ libraries: rows.results.map(mapLibrary) })
  })

  app.post('/api/library', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body) || !Array.isArray(body.elements))
      return c.json({ error: 'Nothing to save.' }, 400)
    const elements = sanitizeContent({ elements: body.elements })?.elements
    if (!elements || !elements.length)
      return c.json({ error: 'Select some shapes first.' }, 400)
    const name =
      clampText(String(body.name ?? 'Library item'), 60) || 'Library item'
    const id = crypto.randomUUID()
    await c
      .get('db')
      .prepare(
        'INSERT INTO libraries (id, workspace_id, owner_sub, name, items, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(
        id,
        c.get('workspaceId'),
        c.get('user').sub,
        name,
        safeJson(elements, 100_000) ?? '[]',
        Date.now(),
      )
      .run()
    const row = await c
      .get('db')
      .prepare('SELECT * FROM libraries WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>()
    return c.json({ library: row ? mapLibrary(row) : null }, 201)
  })

  app.delete('/api/library/:id', async (c) => {
    if (!canWrite(c, WRITE_ROLES))
      return c.json({ error: 'You have view-only access.' }, 403)
    await c
      .get('db')
      .prepare('DELETE FROM libraries WHERE id = ? AND workspace_id = ?')
      .bind(c.req.param('id'), c.get('workspaceId'))
      .run()
    return c.json({ ok: true })
  })

  // ---- members and invites -------------------------------------------------
  app.get('/api/members', async (c) => {
    const rows = await c
      .get('db')
      .prepare('SELECT * FROM members WHERE workspace_id = ? ORDER BY created_at ASC')
      .bind(c.get('workspaceId'))
      .all<Record<string, unknown>>()
    return c.json({ members: rows.results.map(mapMember) })
  })

  app.post('/api/invites', async (c) => {
    if (!canWrite(c, ADMIN_ROLES))
      return c.json({ error: 'Only admins can invite people.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body) || typeof body.email !== 'string' || !body.email.includes('@'))
      return c.json({ error: 'Enter an email address.' }, 400)
    const role =
      body.role === 'admin' || body.role === 'viewer' ? body.role : 'member'
    const invite = {
      id: crypto.randomUUID(),
      email: clampText(body.email, 200).toLowerCase(),
      role,
      code: crypto.randomUUID().slice(0, 12),
      createdAt: Date.now(),
    }
    await c
      .get('db')
      .prepare(
        'INSERT INTO invites (id, workspace_id, email, role, code, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(
        invite.id,
        c.get('workspaceId'),
        invite.email,
        invite.role,
        invite.code,
        invite.createdAt,
      )
      .run()
    await writeLog(
      c.get('db'),
      c.get('workspaceId'),
      c.get('user').name || 'Someone',
      'invited',
      invite.email,
    )
    return c.json({ invite }, 201)
  })

  app.post('/api/invites/accept', async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body) || typeof body.code !== 'string')
      return c.json({ error: 'Invite code required.' }, 400)
    const db = c.get('db')
    const invite = await db
      .prepare('SELECT * FROM invites WHERE code = ?')
      .bind(body.code.trim())
      .first<Record<string, unknown>>()
    if (!invite) return c.json({ error: 'This invite is not valid.' }, 404)
    const workspaceId = String(invite.workspace_id)
    await db
      .prepare(
        'INSERT OR REPLACE INTO members (workspace_id, sub, name, email, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(
        workspaceId,
        c.get('user').sub,
        c.get('user').name || 'Member',
        c.get('user').email ?? (invite.email ? String(invite.email) : null),
        String(invite.role),
        Date.now(),
      )
      .run()
    await db.prepare('DELETE FROM invites WHERE id = ?').bind(String(invite.id)).run()
    await writeLog(
      db,
      workspaceId,
      c.get('user').name || 'Someone',
      'joined the workspace',
      String(invite.email),
    )
    return c.json({ workspaceId })
  })

  app.delete('/api/members/:sub', async (c) => {
    if (!canWrite(c, ADMIN_ROLES))
      return c.json({ error: 'Only admins can remove people.' }, 403)
    if (c.req.param('sub') === c.get('user').sub)
      return c.json({ error: 'You cannot remove yourself.' }, 400)
    await c
      .get('db')
      .prepare('DELETE FROM members WHERE workspace_id = ? AND sub = ? AND role != ?')
      .bind(c.get('workspaceId'), c.req.param('sub'), 'owner')
      .run()
    return c.json({ ok: true })
  })

  // ---- api keys ------------------------------------------------------------
  app.get('/api/api-keys', async (c) => {
    const rows = await c
      .get('db')
      .prepare(
        'SELECT id, name, prefix, created_at, last_used_at FROM api_keys WHERE workspace_id = ? ORDER BY created_at DESC',
      )
      .bind(c.get('workspaceId'))
      .all<Record<string, unknown>>()
    return c.json({
      keys: rows.results.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        prefix: String(row.prefix),
        createdAt: Number(row.created_at),
        lastUsedAt: row.last_used_at ? Number(row.last_used_at) : null,
      })),
    })
  })

  app.post('/api/api-keys', async (c) => {
    if (!canWrite(c, ADMIN_ROLES))
      return c.json({ error: 'Only admins can create keys.' }, 403)
    const body: unknown = await c.req.json().catch(() => null)
    const name =
      isRecord(body) && typeof body.name === 'string' && body.name.trim()
        ? clampText(body.name, 60)
        : 'API key'
    const secret = `exa_${crypto.randomUUID().replace(/-/g, '')}`
    const hash = await sha256(secret)
    const id = crypto.randomUUID()
    await c
      .get('db')
      .prepare(
        'INSERT INTO api_keys (id, workspace_id, owner_sub, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        id,
        c.get('workspaceId'),
        c.get('user').sub,
        name,
        secret.slice(0, 12),
        hash,
        Date.now(),
      )
      .run()
    return c.json({ key: { id, name, secret } }, 201)
  })

  app.delete('/api/api-keys/:id', async (c) => {
    if (!canWrite(c, ADMIN_ROLES))
      return c.json({ error: 'Only admins can delete keys.' }, 403)
    await c
      .get('db')
      .prepare('DELETE FROM api_keys WHERE id = ? AND workspace_id = ?')
      .bind(c.req.param('id'), c.get('workspaceId'))
      .run()
    return c.json({ ok: true })
  })

  // ---- logs, ai ------------------------------------------------------------
  app.get('/api/logs', async (c) => {
    const rows = await c
      .get('db')
      .prepare('SELECT * FROM logs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100')
      .bind(c.get('workspaceId'))
      .all<Record<string, unknown>>()
    return c.json({ logs: rows.results.map(mapLog) })
  })

  app.post('/api/ai/use', async (c) => {
    const db = c.get('db')
    const workspaceId = c.get('workspaceId')
    const usage = await aiUsage(db, workspaceId)
    if (!usage.byok && usage.used >= usage.limit)
      return c.json({ error: 'Daily AI limit reached. Add your own key in settings.' }, 429)
    const day = new Date().toISOString().slice(0, 10)
    await db
      .prepare(
        `INSERT INTO ai_usage (workspace_id, day, used) VALUES (?, ?, 1)
         ON CONFLICT(workspace_id, day) DO UPDATE SET used = used + 1`,
      )
      .bind(workspaceId, day)
      .run()
    return c.json({ ai: await aiUsage(db, workspaceId) })
  })

  app.get('/api/ai', async (c) => c.json({ ai: await aiUsage(c.get('db'), c.get('workspaceId')) }))

  // ---- REST API v1 (API key auth) -----------------------------------------
  const v1 = new Hono<AppContext>()
  v1.use('*', async (c, next) => {
    const header = c.req.header('Authorization') || ''
    const secret = header.replace(/^Bearer\s+/i, '').trim()
    if (!c.env.DB) return c.json({ error: 'Unavailable.' }, 503)
    await ensureSchema(c.env.DB)
    if (!secret) return c.json({ error: 'API key required.' }, 401)
    const hash = await sha256(secret)
    const key = await c.env.DB
      .prepare('SELECT * FROM api_keys WHERE hash = ?')
      .bind(hash)
      .first<Record<string, unknown>>()
    if (!key) return c.json({ error: 'Invalid API key.' }, 401)
    await c.env.DB
      .prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?')
      .bind(Date.now(), String(key.id))
      .run()
    c.set('db', c.env.DB)
    c.set('workspaceId', String(key.workspace_id))
    c.set('role', 'admin')
    c.set('user', {
      sub: String(key.owner_sub),
      name: 'API',
    })
    await next()
  })

  v1.get('/workspace', async (c) => {
    const row = await c
      .get('db')
      .prepare('SELECT * FROM workspaces WHERE id = ?')
      .bind(c.get('workspaceId'))
      .first<Record<string, unknown>>()
    if (!row) return c.json({ error: 'Workspace not found.' }, 404)
    return c.json({
      workspace: mapWorkspace(row, 'owner'),
      settings: readSettings(String(row.settings)),
    })
  })

  v1.get('/scenes', async (c) => {
    const rows = await c
      .get('db')
      .prepare('SELECT * FROM scenes WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 500')
      .bind(c.get('workspaceId'))
      .all<SceneRow>()
    return c.json({ scenes: rows.results.map((row) => mapSceneMeta(row)) })
  })

  v1.post('/scenes', async (c) => {
    const body: unknown = await c.req.json().catch(() => ({}))
    const data = isRecord(body) ? body : {}
    const content = sanitizeContent(data.content ?? { elements: [], appState: {} })
    if (!content) return c.json({ error: 'Invalid scene content.' }, 400)
    const id = crypto.randomUUID()
    const now = Date.now()
    await c
      .get('db')
      .prepare(
        `INSERT INTO scenes (id, workspace_id, owner_sub, collection_id, title, content, thumbnail, favorite, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 0, 1, ?, ?)`,
      )
      .bind(
        id,
        c.get('workspaceId'),
        c.get('user').sub,
        typeof data.collectionId === 'string' ? data.collectionId : null,
        clampText(String(data.title ?? 'Untitled'), 120) || 'Untitled',
        JSON.stringify(content),
        now,
        now,
      )
      .run()
    const row = await sceneRow(c.get('db'), id, c.get('workspaceId'))
    return c.json({ scene: row ? mapScene(row) : null }, 201)
  })

  v1.get('/scenes/:id', async (c) => {
    const row = await sceneRow(c.get('db'), c.req.param('id'), c.get('workspaceId'))
    return row ? c.json({ scene: mapScene(row) }) : c.json({ error: 'Scene not found.' }, 404)
  })

  v1.patch('/scenes/:id', async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body)) return c.json({ error: 'Invalid scene update.' }, 400)
    const existing = await sceneRow(c.get('db'), c.req.param('id'), c.get('workspaceId'))
    if (!existing) return c.json({ error: 'Scene not found.' }, 404)
    const nextContent = body.content === undefined ? existing.content : sanitizeContent(body.content)
    if (!nextContent) return c.json({ error: 'Invalid scene content.' }, 400)
    const content =
      typeof nextContent === 'string' ? nextContent : JSON.stringify(nextContent)
    const row = await c
      .get('db')
      .prepare(
        'UPDATE scenes SET title = ?, content = ?, favorite = ?, collection_id = ?, version = version + 1, updated_at = ? WHERE id = ? RETURNING *',
      )
      .bind(
        typeof body.title === 'string'
          ? clampText(body.title, 120) || 'Untitled'
          : existing.title,
        content,
        typeof body.favorite === 'boolean' ? Number(body.favorite) : existing.favorite,
        body.collectionId === null
          ? null
          : typeof body.collectionId === 'string'
            ? body.collectionId
            : existing.collection_id,
        Date.now(),
        existing.id,
      )
      .first<SceneRow>()
    return c.json({ scene: row ? mapScene(row) : null })
  })

  v1.delete('/scenes/:id', async (c) => {
    const row = await sceneRow(c.get('db'), c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    await c
      .get('db')
      .prepare('DELETE FROM scenes WHERE id = ?')
      .bind(row.id)
      .run()
    return c.json({ ok: true })
  })

  v1.get('/scenes/:id/content', async (c) => {
    const row = await sceneRow(c.get('db'), c.req.param('id'), c.get('workspaceId'))
    return row
      ? c.json({ content: parseContent(row.content), version: row.version })
      : c.json({ error: 'Scene not found.' }, 404)
  })

  v1.put('/scenes/:id/content', async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    const content = sanitizeContent(body)
    if (!content) return c.json({ error: 'Invalid scene content.' }, 400)
    const row = await c
      .get('db')
      .prepare(
        'UPDATE scenes SET content = ?, version = version + 1, updated_at = ? WHERE id = ? AND workspace_id = ? RETURNING *',
      )
      .bind(JSON.stringify(content), Date.now(), c.req.param('id'), c.get('workspaceId'))
      .first<SceneRow>()
    return row ? c.json({ version: row.version }) : c.json({ error: 'Scene not found.' }, 404)
  })

  v1.post('/scenes/:id/link', async (c) => {
    const body: unknown = await c.req.json().catch(() => ({}))
    const permission =
      isRecord(body) && body.permission === 'edit' ? 'edit' : 'view'
    const row = await sceneRow(c.get('db'), c.req.param('id'), c.get('workspaceId'))
    if (!row) return c.json({ error: 'Scene not found.' }, 404)
    const id = crypto.randomUUID()
    await c
      .get('db')
      .prepare('INSERT INTO share_links (id, scene_id, permission, created_at) VALUES (?, ?, ?, ?)')
      .bind(id, row.id, permission, Date.now())
      .run()
    return c.json({ link: { id, sceneId: row.id, permission, createdAt: Date.now() } }, 201)
  })

  v1.get('/collections', async (c) => {
    const rows = await c
      .get('db')
      .prepare('SELECT * FROM collections WHERE workspace_id = ? ORDER BY created_at ASC')
      .bind(c.get('workspaceId'))
      .all<Record<string, unknown>>()
    return c.json({ collections: rows.results.map(mapCollection) })
  })

  v1.post('/collections', async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    if (!isRecord(body) || typeof body.name !== 'string' || !body.name.trim())
      return c.json({ error: 'Give the collection a name.' }, 400)
    const id = crypto.randomUUID()
    const now = Date.now()
    await c
      .get('db')
      .prepare('INSERT INTO collections (id, workspace_id, name, created_at) VALUES (?, ?, ?, ?)')
      .bind(id, c.get('workspaceId'), clampText(body.name, 60), now)
      .run()
    return c.json({ collection: { id, name: clampText(body.name, 60), createdAt: now, sceneCount: 0 } }, 201)
  })

  v1.get('/users', async (c) => {
    const rows = await c
      .get('db')
      .prepare('SELECT * FROM members WHERE workspace_id = ?')
      .bind(c.get('workspaceId'))
      .all<Record<string, unknown>>()
    return c.json({ users: rows.results.map(mapMember) })
  })

  v1.get('/logs', async (c) => {
    const rows = await c
      .get('db')
      .prepare('SELECT * FROM logs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100')
      .bind(c.get('workspaceId'))
      .all<Record<string, unknown>>()
    return c.json({ logs: rows.results.map(mapLog) })
  })

  app.route('/api/v1', v1)

  app.notFound((c) =>
    c.req.path === '/api' || c.req.path.startsWith('/api/')
      ? c.json({ error: 'Endpoint not found.' }, 404)
      : c.env.ASSETS.fetch(c.req.raw),
  )
  app.onError((_error, c) =>
    c.json({ error: 'Something went wrong. Please try again.' }, 500),
  )
  return app
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}
