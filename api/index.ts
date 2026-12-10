import { createApp } from '../src/worker/app'
import { getAuth } from '../src/worker/auth'
import { createPgDb } from '../src/worker/db-pg'
import { handle } from 'hono/vercel'

const env: Record<string, unknown> = {
  ALLOW_OPEN_ACCESS: process.env.ALLOW_OPEN_ACCESS,
  FREEBUFF_CLIENT_ID: process.env.FREEBUFF_CLIENT_ID,
  FREEBUFF_ISSUER: process.env.FREEBUFF_ISSUER,
  APP_ORIGIN: process.env.APP_ORIGIN,
}

const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL
if (databaseUrl) {
  env.DB = createPgDb(databaseUrl)
}

const app = createApp()

// Inject env as bindings for Hono (c.env).
app.use('*', async (c, next) => {
  c.env = env as any
  await next()
})

const auth = getAuth(env as any)

const vercelApp = {
  fetch: (request: Request) =>
    auth
      ? auth.wrap((r: Request) => app.fetch(r, env as any))(request)
      : app.fetch(request, env as any),
}

export default handle(vercelApp as any)
