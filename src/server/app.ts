import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { collabRoutes } from './collab/routes'
import type { SessionManager } from './collab/sessions'
import type { TunnelManager } from './tunnel'
import { tunnelRoutes } from './tunnelRoutes'

/**
 * API routes for the local server. Scene data lives in the browser
 * (IndexedDB); the server only runs live sessions.
 */
export function createApp(sessions: SessionManager, domains: string[] = [], tunnel?: TunnelManager) {
  const app = new Hono()

  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    await next()
  })

  app.use(
    '/api/*',
    bodyLimit({
      maxSize: 4 * 1024 * 1024,
      onError: (c) => c.json({ error: 'Request is too large.' }, 413),
    }),
  )

  // Live sessions are public: the link token is the whole permission to join.
  app.route('/', collabRoutes(sessions, domains, tunnel))
  if (tunnel) app.route('/', tunnelRoutes(tunnel, domains))

  app.notFound((c) => c.json({ error: 'Endpoint not found.' }, 404))
  app.onError(() => Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500 }))
  return app
}
