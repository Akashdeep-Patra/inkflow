import { Hono } from 'hono'
import type { SceneContent } from '../../shared/types'
import { sha256Hex, type CollabSession } from './sessionObject'
import type { SessionManager } from './sessions'
import { isOriginAllowed } from '../domains'
import { originOfRequest, type TunnelInfo, type TunnelManager } from '../tunnel'

/**
 * Public routes for live sessions. They hold no data: every call is a thin
 * forward to the session object, which is keyed by the hash of the link
 * token, so the token itself never rests on the server.
 */

const MAX_CONTENT = 4 * 1024 * 1024

function sameOrigin(request: Request, domains: string[]): boolean {
  const origin = request.headers.get('Origin')
  if (!origin) return true // a same-origin GET or a non-browser client
  try {
    return isOriginAllowed(origin, new URL(request.url).host, domains)
  } catch {
    return false
  }
}

export function collabRoutes(
  sessions: SessionManager,
  domains: string[] = [],
  tunnel?: TunnelManager,
) {
  const app = new Hono()

  const call = (session: CollabSession, path: string, body: unknown) =>
    session.fetch(
      new Request(`https://session.internal${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )

  app.post('/api/sessions', async (c) => {
    if (!sameOrigin(c.req.raw, domains))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    if (tunnel?.isTunnelHost(c.req.header('host')))
      return c.json({ error: 'Start a live session from the Inkflow tab on this machine.' }, 403)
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
    let shareBaseUrl = originOfRequest(c.req.raw)
    let tunnelInfo: TunnelInfo | null = null
    if (tunnel) {
      try {
        tunnelInfo = await tunnel.ensure(shareBaseUrl)
        if (tunnelInfo.publicUrl) shareBaseUrl = tunnelInfo.publicUrl
      } catch (error) {
        return c.json(
          {
            error: error instanceof Error ? error.message : 'Could not start a share tunnel.',
            code: 'tunnel-unavailable',
            tunnel: tunnel.info(),
          },
          503,
        )
      }
    }
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')
    const id = await sha256Hex(token)
    // Hash the same canonical text the browser sends on the socket, so the
    // host is recognised whatever field order the browser exported.
    const keyText = JSON.stringify({
      crv: body.hostPublicKey.crv,
      kty: body.hostPublicKey.kty,
      x: body.hostPublicKey.x,
      y: body.hostPublicKey.y,
    })
    const response = await call(sessions.ensure(id), '/create', {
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
    return c.json({ token, shareBaseUrl, tunnel: tunnelInfo, ...(data as object) }, 201)
  })

  app.post('/api/sessions/:token/link-create', async (c) => {
    if (!sameOrigin(c.req.raw, domains))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data || !body.sig) return c.json({ error: 'A signed invite is required.' }, 400)
    const session = sessions.get(await sha256Hex(c.req.param('token')))
    if (!session) return c.json({ error: 'No such session.' }, 404)
    return call(session, '/link-create', body)
  })

  app.post('/api/sessions/:token/link-revoke', async (c) => {
    if (!sameOrigin(c.req.raw, domains))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data || !body.sig) return c.json({ error: 'A signed invite is required.' }, 400)
    const session = sessions.get(await sha256Hex(c.req.param('token')))
    if (!session) return c.json({ error: 'No such session.' }, 404)
    return call(session, '/link-revoke', body)
  })

  app.get('/api/sessions/:token', async (c) => {
    const session = sessions.get(await sha256Hex(c.req.param('token')))
    if (!session) return c.json({ error: 'No such session.' }, 404)
    return session.fetch(new Request('https://session.internal/info'))
  })

  app.post('/api/sessions/:token/join', async (c) => {
    if (!sameOrigin(c.req.raw, domains))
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
    const session = sessions.get(id)
    if (!session) return c.json({ error: 'No such session.' }, 404)
    return call(session, '/join', {
      tokenHash: id,
      pubkey: body.pubkey,
      name: body.name,
      peerId: body.peerId,
      seatToken: body.seatToken,
      claimId: body.claimId,
    })
  })

  app.post('/api/sessions/:token/snapshot', async (c) => {
    if (!sameOrigin(c.req.raw, domains))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!body?.data) return c.json({ error: 'A snapshot is required.' }, 400)
    const snapSession = sessions.get(await sha256Hex(c.req.param('token')))
    if (!snapSession) return c.json({ error: 'No such session.' }, 404)
    return call(snapSession, '/snapshot', body)
  })

  app.post('/api/sessions/:token/end', async (c) => {
    if (!sameOrigin(c.req.raw, domains))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as { nonce?: string; sig?: string } | null
    const endSession = sessions.get(await sha256Hex(c.req.param('token')))
    if (!endSession) return c.json({ error: 'No such session.' }, 404)
    return call(endSession, '/end', body ?? {})
  })

  app.post('/api/sessions/:token/handover', async (c) => {
    if (!sameOrigin(c.req.raw, domains))
      return c.json({ error: 'Cross-origin request refused.' }, 403)
    const body = (await c.req.json().catch(() => null)) as {
      peerId?: string
      pubkey?: string
      nonce?: string
      sig?: string
    } | null
    if (!body?.peerId || !body.pubkey || !body.nonce || !body.sig)
      return c.json({ error: 'A signed request is required.' }, 400)
    const handoverSession = sessions.get(await sha256Hex(c.req.param('token')))
    if (!handoverSession) return c.json({ error: 'No such session.' }, 404)
    return call(handoverSession, '/handover', body)
  })

  return app
}
