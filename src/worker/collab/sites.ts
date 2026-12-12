import { Hono } from 'hono'
import type { Env } from '../auth'
import type { SceneContent, SceneElement } from '../../shared/types'

/**
 * Live sessions on Freebuff Sites. Sites cannot host a Durable Object, so
 * this path keeps the session row, the invites and the snapshot in D1 and
 * carries the messages over a managed realtime room. The host is still the
 * only writer: every op must arrive with a `host:` user id, which only the
 * ticket route can hand out.
 */

const ROOM_PREFIX = 'collab:'
const MAX_CONTENT = 4 * 1024 * 1024
const MAX_SNAPSHOT = 4 * 1024 * 1024
/** The host may drop off for this long without ending the room. */
export const HOST_GRACE = 10 * 60 * 1000
/** A host quiet for this long leaves its seat open for a new connection. */
const HOST_STALE = 90_000
/** A guest that stops reporting for this long is gone. */
const PEER_IDLE = 5 * 60 * 1000

type Role = 'host' | 'leaf' | 'viewer'

type SessionRow = {
  token_hash: string
  scene_id: string
  permission: 'view' | 'edit'
  host_public_key: string
  host_key_hash: string
  created_at: number
  expires_at: number
  last_host_at: number
  ended_at: number | null
  end_reason: string | null
  epoch: number
  seq: number
  snapshot: string | null
}

type PeerRow = {
  token_hash: string
  peer_id: string
  name: string
  role: Role
  token_hash_value: string
  last_seen: number
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

const encoder = new TextEncoder()

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function randomHex(bytes: number): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes))
  return [...data].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function sameOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get('Origin')
  if (!origin) return true
  try {
    const expected = new URL(env.APP_ORIGIN || request.url)
    return new URL(origin).host === expected.host
  } catch {
    return false
  }
}

/**
 * Room and ticket calls. These are the two calls the generated Sites helper
 * makes; they live here so the Worker bundle stays self-contained.
 */
function hub(env: Env): DurableObjectStub {
  if (!env.REALTIME) throw new Error('Realtime is not enabled for this site.')
  return env.REALTIME.get(env.REALTIME.idFromName('hub'))
}

async function realtimeCall(env: Env, path: string, body: unknown): Promise<Response> {
  const response = await hub(env).fetch(
    new Request(`https://realtime${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  if (!response.ok) throw new Error(`Realtime request failed (${response.status}).`)
  return response
}

async function createRealtimeTicket(
  env: Env,
  input: { room: string; userId: string; origin: string; publish: boolean; presence: boolean },
): Promise<Record<string, unknown>> {
  return (await (await realtimeCall(env, '/ticket', input)).json()) as Record<string, unknown>
}

async function publishRealtime(env: Env, room: string, event: string, data: unknown) {
  await realtimeCall(env, '/publish', { room, event, data })
}

let schemaReady: Promise<void> | null = null

async function ensureCollabSchema(db: D1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS collab_sessions (
             token_hash TEXT PRIMARY KEY,
             scene_id TEXT NOT NULL,
             permission TEXT NOT NULL,
             host_public_key TEXT NOT NULL,
             host_key_hash TEXT NOT NULL,
             created_at INTEGER NOT NULL,
             expires_at INTEGER NOT NULL,
             last_host_at INTEGER NOT NULL,
             ended_at INTEGER,
             end_reason TEXT,
             epoch INTEGER NOT NULL DEFAULT 1,
             seq INTEGER NOT NULL DEFAULT 0,
             snapshot TEXT
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS collab_peers (
             token_hash TEXT NOT NULL,
             peer_id TEXT NOT NULL,
             name TEXT NOT NULL,
             role TEXT NOT NULL,
             token_hash_value TEXT NOT NULL,
             last_seen INTEGER NOT NULL,
             PRIMARY KEY (token_hash, peer_id)
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS collab_seats (
             token_hash TEXT NOT NULL,
             seat_hash TEXT NOT NULL,
             name TEXT NOT NULL,
             claim_id TEXT,
             claimed_at INTEGER,
             created_at INTEGER NOT NULL,
             PRIMARY KEY (token_hash, seat_hash)
           )`,
        ),
      ])
      .then(() => undefined)
      .catch((error) => {
        schemaReady = null
        throw error
      })
  }
  await schemaReady
}

function cleanContent(value: unknown): SceneContent | null {
  if (!value || typeof value !== 'object') return null
  const content = value as Partial<SceneContent>
  if (!Array.isArray(content.elements) || content.elements.length > 5000) return null
  const elements = content.elements.filter(
    (el): el is SceneElement => Boolean(el) && typeof el === 'object' && typeof el.id === 'string',
  )
  return {
    elements,
    appState: content.appState && typeof content.appState === 'object' ? content.appState : {},
  }
}

function base64UrlToBytes(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function verifySignature(
  key: JsonWebKey,
  data: string,
  signature: string,
): Promise<boolean> {
  try {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      key,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    )
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      cryptoKey,
      base64UrlToBytes(signature).buffer as ArrayBuffer,
      encoder.encode(data).buffer as ArrayBuffer,
    )
  } catch {
    return false
  }
}

export function createSitesCollabRoutes() {
  const app = new Hono<{ Bindings: Env }>()

  async function session(db: D1Database, token: string): Promise<SessionRow | null> {
    return db
      .prepare('SELECT * FROM collab_sessions WHERE token_hash = ?')
      .bind(await sha256Hex(token))
      .first<SessionRow>()
  }

  /** Mark a timed-out session as over, once. */
  async function retireIfExpired(db: D1Database, row: SessionRow): Promise<boolean> {
    if (row.ended_at) return true
    if (Date.now() <= row.expires_at) return false
    await db
      .prepare(
        `UPDATE collab_sessions SET ended_at = ?, end_reason = 'expired', snapshot = NULL
         WHERE token_hash = ? AND ended_at IS NULL`,
      )
      .bind(row.expires_at, row.token_hash)
      .run()
    await db.prepare('DELETE FROM collab_peers WHERE token_hash = ?').bind(row.token_hash).run()
    return true
  }

  /** 404 when there is no session, 410 when it is over. */
  async function load(
    db: D1Database,
    token: string,
  ): Promise<{ row: SessionRow } | { error: Response }> {
    const row = await session(db, token)
    if (!row) return { error: json({ error: 'No such session.' }, 404) }
    const over = await retireIfExpired(db, row)
    if (over) return { error: json({ error: 'This session has ended.' }, 410) }
    return { row }
  }

  async function peerFor(
    db: D1Database,
    tokenHash: string,
    peerId: string,
    peerToken: string,
  ): Promise<PeerRow | null> {
    const row = await db
      .prepare('SELECT * FROM collab_peers WHERE token_hash = ? AND peer_id = ?')
      .bind(tokenHash, peerId)
      .first<PeerRow>()
    if (!row) return null
    return row.token_hash_value === (await sha256Hex(peerToken)) ? row : null
  }

  app.post('/api/sessions', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (!c.env.DB) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    if (!c.env.REALTIME) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    const body = (await c.req.json().catch(() => null)) as {
      sceneId?: string
      permission?: 'view' | 'edit'
      hostPublicKey?: JsonWebKey
      content?: SceneContent
      ttlMinutes?: number
    } | null
    if (!body?.sceneId || !body.hostPublicKey)
      return c.json({ error: 'A scene and a host key are required.' }, 400)
    const content = cleanContent(body.content ?? { elements: [], appState: {} })
    if (!content) return c.json({ error: 'Invalid scene content.' }, 400)
    const text = JSON.stringify(content)
    if (text.length > MAX_CONTENT)
      return c.json({ error: 'This scene is too large for a live session.' }, 413)

    await ensureCollabSchema(c.env.DB)
    const token = randomHex(24)
    const tokenHash = await sha256Hex(token)
    const keyText = JSON.stringify({
      crv: body.hostPublicKey.crv,
      kty: body.hostPublicKey.kty,
      x: body.hostPublicKey.x,
      y: body.hostPublicKey.y,
    })
    const now = Date.now()
    const ttl = Math.min(Math.max(Number(body.ttlMinutes) || 60, 5), 240) * 60 * 1000
    await c.env.DB.prepare(
      `INSERT INTO collab_sessions
         (token_hash, scene_id, permission, host_public_key, host_key_hash, created_at,
          expires_at, last_host_at, ended_at, end_reason, epoch, seq, snapshot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 1, 0, ?)`,
    )
      .bind(
        tokenHash,
        body.sceneId,
        body.permission === 'edit' ? 'edit' : 'view',
        JSON.stringify(body.hostPublicKey),
        await sha256Hex(keyText),
        now,
        now + ttl,
        now,
        text,
      )
      .run()
    return c.json(
      {
        token,
        session: {
          id: tokenHash,
          sceneId: body.sceneId,
          permission: body.permission === 'edit' ? 'edit' : 'view',
          expiresAt: now + ttl,
        },
      },
      201,
    )
  })

  app.get('/api/sessions/:token', async (c) => {
    if (!c.env.DB) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    await ensureCollabSchema(c.env.DB)
    const row = await session(c.env.DB, c.req.param('token'))
    if (!row) return c.json({ error: 'No such session.' }, 404)
    const over = await retireIfExpired(c.env.DB, row)
    const peers = over
      ? 0
      : (
          await c.env.DB.prepare(
            'SELECT COUNT(*) AS n FROM collab_peers WHERE token_hash = ? AND last_seen > ?',
          )
            .bind(row.token_hash, Date.now() - PEER_IDLE)
            .first<{ n: number }>()
        )?.n ?? 0
    return c.json({
      live: !over,
      permission: row.permission,
      sceneId: row.scene_id,
      expiresAt: row.expires_at,
      peers,
    })
  })

  app.post('/api/sessions/:token/join', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (!c.env.DB) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    await ensureCollabSchema(c.env.DB)
    const body = (await c.req.json().catch(() => null)) as {
      pubkey?: string
      name?: string
      peerId?: string
      seatToken?: string
      claimId?: string
    } | null
    if (!body?.pubkey) return c.json({ error: 'A peer key is required.' }, 400)
    const found = await load(c.env.DB, c.req.param('token'))
    if ('error' in found) return found.error
    const row = found.row
    const now = Date.now()
    const db = c.env.DB

    // Drop peers that stopped reporting, so one stale row cannot block a seat.
    await db
      .prepare('DELETE FROM collab_peers WHERE token_hash = ? AND last_seen < ?')
      .bind(row.token_hash, now - PEER_IDLE)
      .run()

    let role: Role = row.permission === 'view' ? 'viewer' : 'leaf'
    if ((await sha256Hex(body.pubkey)) === row.host_key_hash) {
      role = 'host'
      const peerId = String(body.peerId ?? '').slice(0, 64)
      const other = await db
        .prepare(
          `SELECT peer_id FROM collab_peers
           WHERE token_hash = ? AND role = 'host' AND peer_id != ? AND last_seen > ?`,
        )
        .bind(row.token_hash, peerId, now - HOST_STALE)
        .first<{ peer_id: string }>()
      if (other)
        return c.json(
          { error: 'This scene is already live in another tab.', code: 'host-busy' },
          409,
        )
    }

    let seatName = ''
    if (body.seatToken) {
      const seatHash = await sha256Hex(body.seatToken)
      const seat = await db
        .prepare('SELECT * FROM collab_seats WHERE token_hash = ? AND seat_hash = ?')
        .bind(row.token_hash, seatHash)
        .first<{ name: string; claim_id: string | null }>()
      if (!seat) return c.json({ error: 'This invite link is not valid any more.' }, 404)
      const claimId = String(body.claimId ?? '').slice(0, 64)
      if (seat.claim_id && seat.claim_id !== claimId)
        return c.json(
          { error: 'This invite link is already open in another browser.', code: 'link-claimed' },
          409,
        )
      if (!seat.claim_id)
        await db
          .prepare(
            'UPDATE collab_seats SET claim_id = ?, claimed_at = ? WHERE token_hash = ? AND seat_hash = ?',
          )
          .bind(claimId || crypto.randomUUID(), now, row.token_hash, seatHash)
          .run()
      seatName = seat.name
      if (role === 'leaf' && row.permission === 'edit') role = 'leaf'
    }

    const peerId = body.peerId?.slice(0, 64) || crypto.randomUUID()
    const peerToken = randomHex(24)
    const name = (seatName || body.name || (role === 'host' ? 'Host' : 'Guest')).slice(0, 40)
    await db
      .prepare(
        `INSERT INTO collab_peers (token_hash, peer_id, name, role, token_hash_value, last_seen)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(token_hash, peer_id) DO UPDATE SET
           name = excluded.name, role = excluded.role,
           token_hash_value = excluded.token_hash_value, last_seen = excluded.last_seen`,
      )
      .bind(row.token_hash, peerId, name, role, await sha256Hex(peerToken), now)
      .run()
    if (role === 'host')
      await db
        .prepare('UPDATE collab_sessions SET last_host_at = ? WHERE token_hash = ?')
        .bind(now, row.token_hash)
        .run()
    return c.json({
      ticket: peerToken,
      peerId,
      exp: now + 60 * 60 * 1000,
      permission: row.permission,
      sceneId: row.scene_id,
      expiresAt: row.expires_at,
      epoch: row.epoch,
      seq: row.seq,
      snapshot: row.snapshot ? (JSON.parse(row.snapshot) as SceneContent) : null,
      name,
      role,
      transport: 'realtime',
    })
  })

  /** A short-lived room ticket for the browser. The link token is the key. */
  app.post('/api/sessions/:token/ticket', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (!c.env.DB || !c.env.REALTIME)
      return c.json({ error: 'Live sessions are not set up here.' }, 503)
    await ensureCollabSchema(c.env.DB)
    const body = (await c.req.json().catch(() => null)) as {
      peerId?: string
      peerToken?: string
    } | null
    if (!body?.peerId || !body.peerToken)
      return c.json({ error: 'A joined peer is required.' }, 401)
    const found = await load(c.env.DB, c.req.param('token'))
    if ('error' in found) return found.error
    const row = found.row
    const peer = await peerFor(c.env.DB, row.token_hash, body.peerId, body.peerToken)
    if (!peer) return c.json({ error: 'This peer is not part of the session.' }, 401)
    await c.env.DB.prepare(
      'UPDATE collab_peers SET last_seen = ? WHERE token_hash = ? AND peer_id = ?',
    )
      .bind(Date.now(), row.token_hash, body.peerId)
      .run()
    const ticket = await createRealtimeTicket(c.env, {
      room: `${ROOM_PREFIX}${row.token_hash}`,
      userId: `${peer.role}:${peer.peer_id}`,
      origin: c.env.APP_ORIGIN || new URL(c.req.raw.url).origin,
      publish: true,
      presence: true,
    })
    return c.json(ticket)
  })

  /** Keeps a peer and its host seat fresh while it holds no socket. */
  app.post('/api/sessions/:token/heartbeat', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (!c.env.DB) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    await ensureCollabSchema(c.env.DB)
    const body = (await c.req.json().catch(() => null)) as {
      peerId?: string
      peerToken?: string
    } | null
    if (!body?.peerId || !body.peerToken) return c.json({ ok: false }, 400)
    const row = await session(c.env.DB, c.req.param('token'))
    if (!row) return c.json({ error: 'No such session.' }, 404)
    if (await retireIfExpired(c.env.DB, row))
      return c.json({ error: 'This session has ended.' }, 410)
    const peer = await peerFor(c.env.DB, row.token_hash, body.peerId, body.peerToken)
    if (!peer) return c.json({ error: 'This peer is not part of the session.' }, 401)
    const now = Date.now()
    await c.env.DB.batch([
      c.env.DB.prepare(
        'UPDATE collab_peers SET last_seen = ? WHERE token_hash = ? AND peer_id = ?',
      ).bind(now, row.token_hash, body.peerId),
      peer.role === 'host'
        ? c.env.DB.prepare('UPDATE collab_sessions SET last_host_at = ? WHERE token_hash = ?').bind(
            now,
            row.token_hash,
          )
        : c.env.DB.prepare('SELECT 1').bind(),
    ])
    return c.json({ ok: true })
  })

  app.post('/api/sessions/:token/link-create', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (!c.env.DB) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    await ensureCollabSchema(c.env.DB)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data || !body.sig) return c.json({ error: 'A signed invite is required.' }, 400)
    const found = await load(c.env.DB, c.req.param('token'))
    if ('error' in found) return found.error
    const row = found.row
    if (!(await verifySignature(JSON.parse(row.host_public_key) as JsonWebKey, body.data, body.sig)))
      return c.json({ error: 'Only the host can invite people.' }, 403)
    let name = 'Guest'
    try {
      name = String((JSON.parse(body.data) as { name?: string }).name ?? '').trim().slice(0, 40) || 'Guest'
    } catch {
      return c.json({ error: 'Invalid invite.' }, 400)
    }
    const count = await c.env.DB.prepare(
      'SELECT COUNT(*) AS n FROM collab_seats WHERE token_hash = ?',
    )
      .bind(row.token_hash)
      .first<{ n: number }>()
    if ((count?.n ?? 0) >= 40)
      return c.json({ error: 'This session has the most invites it can hold.' }, 429)
    const seatToken = randomHex(24)
    await c.env.DB.prepare(
      `INSERT INTO collab_seats (token_hash, seat_hash, name, claim_id, claimed_at, created_at)
       VALUES (?, ?, ?, NULL, NULL, ?)`,
    )
      .bind(row.token_hash, await sha256Hex(seatToken), name, Date.now())
      .run()
    return c.json({ seatToken, name }, 201)
  })

  app.post('/api/sessions/:token/link-revoke', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (!c.env.DB) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    await ensureCollabSchema(c.env.DB)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data || !body.sig) return c.json({ error: 'A signed invite is required.' }, 400)
    const found = await load(c.env.DB, c.req.param('token'))
    if ('error' in found) return found.error
    const row = found.row
    if (!(await verifySignature(JSON.parse(row.host_public_key) as JsonWebKey, body.data, body.sig)))
      return c.json({ error: 'Only the host can remove an invite.' }, 403)
    const seatToken = String((JSON.parse(body.data) as { seatToken?: string }).seatToken ?? '')
    if (!seatToken) return c.json({ error: 'An invite is required.' }, 400)
    const seatHash = await sha256Hex(seatToken)
    await c.env.DB.prepare('DELETE FROM collab_seats WHERE token_hash = ? AND seat_hash = ?')
      .bind(row.token_hash, seatHash)
      .run()
    await c.env.DB.prepare('DELETE FROM collab_peers WHERE token_hash = ? AND name = ?')
      .bind(
        row.token_hash,
        (
          await c.env.DB.prepare(
            'SELECT name FROM collab_seats WHERE token_hash = ? AND seat_hash = ?',
          )
            .bind(row.token_hash, seatHash)
            .first<{ name: string }>()
        )?.name ?? '',
      )
      .run()
    return c.json({ ok: true })
  })

  app.post('/api/sessions/:token/snapshot', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (!c.env.DB) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    await ensureCollabSchema(c.env.DB)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data || !body.sig) return c.json({ error: 'A snapshot is required.' }, 400)
    if (body.data.length > MAX_SNAPSHOT) return c.json({ error: 'Snapshot is too large.' }, 413)
    const found = await load(c.env.DB, c.req.param('token'))
    if ('error' in found) return found.error
    const row = found.row
    if (!(await verifySignature(JSON.parse(row.host_public_key) as JsonWebKey, body.data, body.sig)))
      return c.json({ error: 'Only the host can set the snapshot.' }, 403)
    const parsed = JSON.parse(body.data) as { seq?: number; content?: SceneContent }
    const content = cleanContent(parsed.content)
    if (!content) return c.json({ error: 'Invalid scene content.' }, 400)
    const seq = Math.max(row.seq, Number(parsed.seq) || 0)
    await c.env.DB.prepare(
      'UPDATE collab_sessions SET snapshot = ?, seq = ? WHERE token_hash = ?',
    )
      .bind(JSON.stringify(content), seq, row.token_hash)
      .run()
    return c.json({ ok: true, seq })
  })

  app.post('/api/sessions/:token/end', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (!c.env.DB) return c.json({ error: 'Live sessions are not set up here.' }, 503)
    await ensureCollabSchema(c.env.DB)
    const body = (await c.req.json().catch(() => null)) as {
      nonce?: string
      sig?: string
      reason?: string
    } | null
    const row = await session(c.env.DB, c.req.param('token'))
    if (!row) return c.json({ error: 'No such session.' }, 404)
    if (row.ended_at) return c.json({ ok: true })
    if (!body?.nonce || !body.sig) return c.json({ error: 'A signed nonce is required.' }, 400)
    if (
      !(await verifySignature(
        JSON.parse(row.host_public_key) as JsonWebKey,
        body.nonce,
        body.sig,
      ))
    )
      return c.json({ error: 'Only the host can end the session.' }, 403)
    const reason = body.reason === 'expired' ? 'expired' : 'host'
    const now = Date.now()
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE collab_sessions SET ended_at = ?, end_reason = ?, snapshot = NULL
         WHERE token_hash = ? AND ended_at IS NULL`,
      ).bind(now, reason, row.token_hash),
      c.env.DB.prepare('DELETE FROM collab_peers WHERE token_hash = ?').bind(row.token_hash),
      c.env.DB.prepare('DELETE FROM collab_seats WHERE token_hash = ?').bind(row.token_hash),
    ])
    if (c.env.REALTIME) {
      await publishRealtime(c.env, `${ROOM_PREFIX}${row.token_hash}`, 'session-end', { reason }).catch(
        () => undefined,
      )
    }
    return c.json({ ok: true })
  })

  return app
}
