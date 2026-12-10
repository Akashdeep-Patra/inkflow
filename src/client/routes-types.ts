/**
 * Dashboard view union. The path part is gone: TanStack file routes in
 * src/routes own the paths now; this type only says which screen a
 * route renders.
 */
export type DashboardView =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'collection'; id: string }
  | { kind: 'others' }
  | { kind: 'shapes' }
  | { kind: 'team' }
  | { kind: 'settings' }
  | { kind: 'api' }
