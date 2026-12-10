/**
 * Single source of truth for every browser preference.
 *
 * One key in localStorage holds one typed object:
 *   inkflow.prefs.v1 = { v: 1, theme, workspaceId, showProperties,
 *                        lastMoreTool, welcomeTourSeen, guidedTourSeen }
 *
 * Rules for the whole app:
 * - Read and write only through this module (hooks in lib/hooks).
 * - Never read or write localStorage directly in a component.
 * - Old scattered keys (excalidraw.theme, inkflow.tourSeen, ...) are
 *   migrated once on first read and then deleted.
 * - Backup/restore uses this shape too (prefs.json), so a restore can
 *   never resurrect a deleted key or lose one.
 *
 * Theme stays special: the live theme is the `theme-dark` class on <html>
 * (see lib/theme). This store mirrors it so the class can be rebuilt on
 * the next load, and so backups carry the choice.
 */

export type ThemeName = 'light' | 'dark'

export type Preferences = {
  v: 1
  /** Last theme the user picked. The class on <html> is the live truth. */
  theme: ThemeName | null
  /** Active workspace id for the local api. */
  workspaceId: string | null
  /** Editor right panel visible. */
  showProperties: boolean
  /** Last tool picked from the More tools menu, or null. */
  lastMoreTool: string | null
  welcomeTourSeen: boolean
  guidedTourSeen: boolean
}

export const PREFS_KEY = 'inkflow.prefs.v1'

export const DEFAULT_PREFERENCES: Preferences = {
  v: 1,
  theme: null,
  workspaceId: null,
  showProperties: true,
  lastMoreTool: null,
  welcomeTourSeen: false,
  guidedTourSeen: false,
}

/** Old scattered keys, migrated once by migrateLegacyPrefs(). */
const LEGACY_KEYS = {
  theme: 'excalidraw.theme',
  workspaceId: 'excalidraw.workspace',
  showProperties: 'inkflow.showProperties',
  lastMoreTool: 'inkflow.lastMoreTool',
  welcomeTourSeen: 'inkflow.tourSeen',
  guidedTourSeen: 'inkflow.guidedTourSeen',
} as const

type Listener = (prefs: Preferences) => void

const listeners = new Set<Listener>()
let cache: Preferences | null = null

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode: keep the in-memory copy */
  }
}

function safeRemove(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* private mode */
  }
}

function parse(raw: string | null): Preferences | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<Preferences>
    if (!value || typeof value !== 'object' || value.v !== 1) return null
    return {
      v: 1,
      theme: value.theme === 'dark' || value.theme === 'light' ? value.theme : null,
      workspaceId: typeof value.workspaceId === 'string' && value.workspaceId ? value.workspaceId : null,
      showProperties: value.showProperties !== false,
      lastMoreTool: typeof value.lastMoreTool === 'string' && value.lastMoreTool ? value.lastMoreTool : null,
      welcomeTourSeen: value.welcomeTourSeen === true,
      guidedTourSeen: value.guidedTourSeen === true,
    }
  } catch {
    return null
  }
}

/**
 * Fold the old scattered keys into the one store, once. Only called when
 * the new key is missing. Legacy values delete themselves after the move,
 * so the old keys can never shadow the new store again.
 */
export function migrateLegacyPrefs(): Preferences {
  const from = (key: string) => safeGet(key)

  const themeRaw = from(LEGACY_KEYS.theme)
  const workspaceRaw = from(LEGACY_KEYS.workspaceId)
  const showRaw = from(LEGACY_KEYS.showProperties)
  const toolRaw = from(LEGACY_KEYS.lastMoreTool)
  const welcomeRaw = from(LEGACY_KEYS.welcomeTourSeen)
  const guidedRaw = from(LEGACY_KEYS.guidedTourSeen)

  const prefs: Preferences = {
    v: 1,
    theme: themeRaw === 'dark' || themeRaw === 'light' ? themeRaw : null,
    workspaceId: workspaceRaw || null,
    showProperties: showRaw !== 'false',
    lastMoreTool: toolRaw || null,
    welcomeTourSeen: welcomeRaw !== null,
    guidedTourSeen: guidedRaw !== null,
  }

  for (const key of Object.values(LEGACY_KEYS)) safeRemove(key)
  safeSet(PREFS_KEY, JSON.stringify(prefs))
  cache = prefs
  return prefs
}

/** Current preferences. Migrates legacy keys on the very first read. */
export function getPreferences(): Preferences {
  if (cache) return cache
  const stored = parse(safeGet(PREFS_KEY))
  if (stored) {
    cache = stored
    return stored
  }
  return migrateLegacyPrefs()
}

/** Merge a patch into the store, persist it, and notify every hook. */
export function setPreferences(patch: Partial<Omit<Preferences, 'v'>>): Preferences {
  const next: Preferences = { ...getPreferences(), ...patch, v: 1 }
  cache = next
  safeSet(PREFS_KEY, JSON.stringify(next))
  for (const listen of listeners) listen(next)
  return next
}

/** Subscribe to store changes (same tab). Returns an unsubscribe function. */
export function subscribePreferences(listen: Listener): () => void {
  listeners.add(listen)
  return () => {
    listeners.delete(listen)
  }
}

/**
 * Cross-tab sync. Another tab writes the same key; adopt its value and
 * notify. Also used after a backup restore writes prefs from outside.
 */
export function handleStorageEvent(event: StorageEvent): void {
  if (event.key !== PREFS_KEY) return
  const next = parse(event.newValue)
  if (!next) return
  cache = next
  for (const listen of listeners) listen(next)
}

/** Parse a stored prefs JSON string (one key) into the typed store. */
export function parseStoredPrefs(raw: string): Preferences | null {
  return parse(raw)
}

/** Convert an old backup's raw localStorage rows into the one store shape. */
export function legacyToPreferences(rows: Record<string, string>): Preferences {
  const themeRaw = rows[LEGACY_KEYS.theme]
  const workspaceRaw = rows[LEGACY_KEYS.workspaceId]
  const showRaw = rows[LEGACY_KEYS.showProperties]
  return {
    v: 1,
    theme: themeRaw === 'dark' || themeRaw === 'light' ? themeRaw : null,
    workspaceId: workspaceRaw || null,
    showProperties: showRaw !== 'false',
    lastMoreTool: rows[LEGACY_KEYS.lastMoreTool] || null,
    welcomeTourSeen: rows[LEGACY_KEYS.welcomeTourSeen] !== undefined,
    guidedTourSeen: rows[LEGACY_KEYS.guidedTourSeen] !== undefined,
  }
}

export function replacePreferences(raw: unknown): Preferences {
  if (raw && typeof raw === 'object' && !('v' in (raw as object))) {
    const asRows = raw as Record<string, unknown>
    const rows: Record<string, string> = {}
    for (const [key, value] of Object.entries(asRows)) {
      if (typeof value === 'string') rows[key] = value
    }
    const migrated = legacyToPreferences(rows)
    const looksLegacy =
      LEGACY_KEYS.theme in rows ||
      LEGACY_KEYS.workspaceId in rows ||
      LEGACY_KEYS.showProperties in rows ||
      LEGACY_KEYS.lastMoreTool in rows ||
      LEGACY_KEYS.welcomeTourSeen in rows ||
      LEGACY_KEYS.guidedTourSeen in rows
    if (looksLegacy) {
      cache = migrated
      safeSet(PREFS_KEY, JSON.stringify(migrated))
      for (const listen of listeners) listen(migrated)
      return migrated
    }
  }
  const parsed = parse(raw && typeof raw === 'object' ? JSON.stringify(raw) : null)
  const next: Preferences = parsed ?? { ...DEFAULT_PREFERENCES }
  cache = next
  safeSet(PREFS_KEY, JSON.stringify(next))
  for (const listen of listeners) listen(next)
  return next
}
