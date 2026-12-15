import { Hono } from 'hono'
import type { Env } from '../auth'
import type { SceneContent } from '../../shared/types'

/**
 * Public routes for live sessions. They hold no data: every call is a thin
 * forward to the session object, which is keyed by the hash of the link
 * token, so the token itself never rests on the server.
 */

const MAX_CONTENT = 4 * 1024 * 1024
const encoder = new TextEncoder()

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function sameOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get('Origin')
  if (!origin) return true // a same-origin GET or a non-browser client
  try {
    const expected = new URL(env.APP_ORIGIN || request.url)
    return new URL(origin).host === expected.host
  } catch {
    return false
  }
}

export function collabRoutes() {
  const app = new Hono<{ Bindings: Env }>()
  // Every call needs the session object. Without it there is no live session.

  const stub = (env: Env, id: string) =>
    env.SESSIONS ? env.SESSIONS.get(env.SESSIONS.idFromName(id)) : null

  const call = async (namespace: DurableObjectStub, path: string, body: unknown) =>
    namespace.fetch(`https://session.internal${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  const unavailable = () => Response.json({ error: 'Live sessions are not set up here.' }, { status: 503 })

  app.post('/api/sessions', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as {
      sceneId?: string
      permission?: 'view' | 'edit'
      hostPublicKey?: JsonWebKey
      content?: SceneContent
      ttlMinutes?: number
    } | null
    if (!body?.sceneId || !body.hostPublicKey)
      return c.json({ error: 'A scene and a host key are required.' }, 400)
    const text = JSON.stringify(body.content ?? { elements: [], appState: {} })
    if (text.length > MAX_CONTENT) return c.json({ error: 'This scene is too large for a live session.' }, 413)
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')
    const id = await sha256Hex(token)
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    // Hash the same canonical text the browser sends on the socket, so the
    // host is recognised whatever field order the browser exported.
    const keyText = JSON.stringify({
      crv: body.hostPublicKey.crv,
      kty: body.hostPublicKey.kty,
      x: body.hostPublicKey.x,
      y: body.hostPublicKey.y,
    })
    const response = await call(namespace, '/create', {
      tokenHash: id,
      sceneId: body.sceneId,
      permission: body.permission === 'edit' ? 'edit' : 'view',
      hostPublicKey: body.hostPublicKey,
      hostKeyHash: await sha256Hex(keyText),
      content: body.content ?? { elements: [], appState: {} },
      ttlMinutes: body.ttlMinutes,
    })
    const data = (await response.json()) as { session?: unknown; error?: string }
    if (!response.ok) return c.json(data, response.status as 400)
    return c.json({ token, ...(data as object) }, 201)
  })

  app.post('/api/sessions/:token/link-create', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data || !body.sig) return c.json({ error: 'A signed invite is required.' }, 400)
    const id = await sha256Hex(c.req.param('token'))
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    const response = await call(namespace, '/link-create', body)
    return new Response(response.body, { status: response.status, headers: response.headers })
  })

  app.post('/api/sessions/:token/link-revoke', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data || !body.sig) return c.json({ error: 'A signed invite is required.' }, 400)
    const id = await sha256Hex(c.req.param('token'))
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    const response = await call(namespace, '/link-revoke', body)
    return new Response(response.body, { status: response.status, headers: response.headers })
  })

  app.get('/api/sessions/:token', async (c) => {
    const id = await sha256Hex(c.req.param('token'))
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    return namespace.fetch('https://session.internal/info')
  })

  app.post('/api/sessions/:token/join', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as {
      pubkey?: string
      name?: string
      peerId?: string
      seatToken?: string
      claimId?: string
    } | null
    if (!body?.pubkey) return c.json({ error: 'A peer key is required.' }, 400)
    const id = await sha256Hex(c.req.param('token'))
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    const response = await call(namespace, '/join', {
      tokenHash: id,
      pubkey: body.pubkey,
      name: body.name,
      peerId: body.peerId,
      seatToken: body.seatToken,
      claimId: body.claimId,
    })
    return new Response(response.body, { status: response.status, headers: response.headers })
  })

  app.post('/api/sessions/:token/snapshot', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data) return c.json({ error: 'A snapshot is required.' }, 400)
    const id = await sha256Hex(c.req.param('token'))
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    const response = await call(namespace, '/snapshot', body)
    return new Response(response.body, { status: response.status, headers: response.headers })
  })

  app.post('/api/sessions/:token/end', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as { nonce?: string; sig?: string } | null
    const id = await sha256Hex(c.req.param('token'))
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    const response = await call(namespace, '/end', body ?? {})
    return new Response(response.body, { status: response.status, headers: response.headers })
  })

  app.post('/api/sessions/:token/handover', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as {
      peerId?: string
      pubkey?: string
      nonce?: string
      sig?: string
    } | null
    if (!body?.peerId || !body.pubkey || !body.nonce || !body.sig)
      return c.json({ error: 'A signed request is required.' }, 400)
    const id = await sha256Hex(c.req.param('token'))
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    const response = await call(namespace, '/handover', body)
    return new Response(response.body, { status: response.status, headers: response.headers })
  })

  app.get('/api/sessions/:token/socket', async (c) => {
    if (!sameOrigin(c.req.raw, c.env))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (c.req.header('Upgrade') !== 'websocket')
      return c.json({ error: 'Expected a WebSocket upgrade.' }, 426)
    const id = await sha256Hex(c.req.param('token'))
    const namespace = stub(c.env, id)
    if (!namespace) return unavailable()
    const url = new URL(c.req.raw.url)
    const target = new Request(`https://session.internal/socket${url.search}`, c.req.raw)
    return namespace.fetch(target)
  })

  return app
}
