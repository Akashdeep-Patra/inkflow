import server from '@tanstack/react-start/server-entry'
import { createApp } from './worker/app'
export { CollabSession } from './worker/collab/sessionObject'
import { getAuth, type Env } from './worker/auth'

/**
 * One Cloudflare Worker entry: the Hono API from the old stack runs first
 * (same routes, same auth, same D1), then TanStack Start renders pages.
 * Local mode keeps the old client-side IndexedDB data path untouched.
 */
const api = createApp()

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      try {
        const handler = (req: Request) => Promise.resolve(api.fetch(req, env, ctx))
        const auth = getAuth(env)
        return await (auth ? auth.wrap(handler)(request) : handler(request))
      } catch {
        return Response.json(
          { error: 'Sign-in setup is unavailable. Please try again later.' },
          { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
        )
      }
    }
    // Static client assets live in the ASSETS binding (public/ + the
    // TanStack client build). Serve a real file when one exists; every
    // other path is a page route for Start to render.
    if (env.ASSETS && request.method === 'GET') {
      const asset = await env.ASSETS.fetch(new Request(new URL(request.url).origin + url.pathname, request))
      if (asset.status !== 404) return asset
    }
    return server.fetch(request, { context: { env, ctx } } as never)
  },
}
