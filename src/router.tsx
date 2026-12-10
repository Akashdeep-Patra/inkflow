import { createRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'

/**
 * The one router. Route files live in src/routes — TanStack Router builds
 * the typed route tree from them (routeTree.gen.ts, regenerated on dev
 * and build), which gives typesafe links and params everywhere.
 * `getRouter` is the factory TanStack Start calls on server and client.
 */
export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
