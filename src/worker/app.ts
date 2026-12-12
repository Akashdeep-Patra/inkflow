import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { currentUser, isLocalPreview, type Env } from './auth'
import { collabRoutes } from './collab/routes'

/**
 * The app data lives in the browser (IndexedDB). The server only serves the
 * files, reports the session, and runs live sessions.
 */
export function createApp(authenticate: typeof currentUser = currentUser) {
  const app = new Hono<{ Bindings: Env }>()

  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    await next()
  })

  app.get('/api/health', (c) => c.json({ ok: true }))

  app.get('/api/session', async (c) => {
    const user = await authenticate(c.req.raw, c.env)
    return c.json({
      user,
      mode: isLocalPreview(c.req.raw, c.env)
        ? 'local'
        : c.env.FREEBUFF_CLIENT_ID && c.env.APP_ORIGIN
          ? 'freebuff'
          : 'setup',
    })
  })

  app.use(
    '/api/*',
    bodyLimit({
      maxSize: 4 * 1024 * 1024,
      onError: (c) => c.json({ error: 'Request is too large.' }, 413),
    }),
  )

  // Live sessions are public: the link token is the whole permission to join.
  app.route('/', collabRoutes())

  app.notFound((c) =>
    c.req.path === '/api' || c.req.path.startsWith('/api/')
      ? c.json({ error: 'Endpoint not found.' }, 404)
      : c.env.ASSETS.fetch(c.req.raw),
  )
  app.onError(() => Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500 }))
  return app
}
