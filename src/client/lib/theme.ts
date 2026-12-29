/**
 * One theme source for the whole app.
 *
 * The live theme is the `theme-dark` class on <html>. Everything derives
 * from it:
 * - CSS tokens (--canvas-bg and friends) switch with the class; style.css
 *   holds the one token table (light in :root, dark overrides under
 *   html.theme-dark). Never hard-code a theme colour in a component.
 * - React components subscribe with useTheme() (lib/useTheme).
 * - Canvas drawing (thumbnails) reads the live token value.
 * - The last picked theme is mirrored in the preference store
 *   (lib/preferences) so the class can be rebuilt on load and carried
 *   in backups. Writers go through setTheme() only.
 *
 * Never write localStorage directly, never toggle the class by hand, and
 * never keep a second copy of the theme in component state. That is how
 * the thumbnail theme broke before: three writers disagreed, and the
 * redraw guard trusted a localStorage flag one bad save poisoned forever.
 */

import { getPreferences, setPreferences } from './preferences'

export type Theme = 'light' | 'dark'

/** The theme the page is actually showing right now. */
export function getTheme(): Theme {
  if (typeof document === 'undefined') return 'light'
  return document.documentElement.classList.contains('theme-dark') ? 'dark' : 'light'
}

/** Apply a theme: class on <html> (drives every token) plus the stored copy. */
export function setTheme(theme: Theme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('theme-dark', theme === 'dark')
  }
  setPreferences({ theme })
}

/**
 * Startup theme, resolved once before first paint in main.tsx:
 * stored choice first, then the saved settings value, then light.
 * Settings may lag behind (a restore can rewrite them), so the stored
 * choice wins — the user last picked it explicitly.
 */
export function resolveInitialTheme(settingsTheme?: string | null): Theme {
  const stored = getPreferences().theme
  if (stored) return stored
  return settingsTheme === 'dark' ? 'dark' : 'light'
}

/** Live value of a CSS token, e.g. canvasBackground() for --canvas-bg. */
export function cssToken(name: string): string {
  if (typeof document === 'undefined') return ''
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/**
 * Canvas background that matches the current theme. Thumbnails are baked
 * with this colour, so a thumbnail always matches the theme it was made
 * in — and the dashboard redraws them whenever the theme changes.
 */
export function canvasBackground(): string {
  return cssToken('--canvas-bg') || '#ffffff'
}

const listeners = new Set<(theme: Theme) => void>()
let observer: MutationObserver | null = null

function ensureObserver(): void {
  if (observer || typeof document === 'undefined') return
  observer = new MutationObserver(() => {
    const theme = getTheme()
    for (const listen of listeners) listen(theme)
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
}

/** Subscribe to class-driven theme changes. Returns an unsubscribe function. */
export function subscribeTheme(listen: (theme: Theme) => void): () => void {
  listeners.add(listen)
  ensureObserver()
  return () => {
    listeners.delete(listen)
    if (listeners.size === 0 && observer) {
      observer.disconnect()
      observer = null
    }
  }
}
