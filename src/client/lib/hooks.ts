import { useCallback, useEffect, useState } from 'react'
import {
  getPreferences,
  setPreferences,
  subscribePreferences,
  type Preferences,
} from './preferences'

/**
 * Design-system hooks. Components read preferences only through these.
 * Each hook is a typed view on the one preference store (lib/preferences),
 * so every component always sees the same value, in every tab.
 */

/** Whole preference object, live. */
export function usePreferences(): Preferences {
  const [prefs, setPrefsState] = useState<Preferences>(() => getPreferences())

  useEffect(() => {
    setPrefsState(getPreferences())
    return subscribePreferences(setPrefsState)
  }, [])

  return prefs
}

/**
 * One boolean preference, live everywhere.
 *   const [show, setShow] = useBooleanPreference('showProperties', true)
 */
export function useBooleanPreference<K extends 'showProperties' | 'welcomeTourSeen' | 'guidedTourSeen'>(
  key: K,
  fallback: boolean,
): [boolean, (value: boolean) => void] {
  const prefs = usePreferences()
  const value = prefs[key]
  const set = useCallback(
    (next: boolean) => {
      setPreferences({ [key]: next } as Partial<Preferences>)
    },
    [key],
  )
  return [typeof value === 'boolean' ? value : fallback, set]
}

/**
 * One string preference, or null when unset.
 *   const [tool, setTool] = useStringPreference('lastMoreTool')
 */
export function useStringPreference<K extends 'lastMoreTool'>(
  key: K,
): [string | null, (value: string | null) => void] {
  const prefs = usePreferences()
  const value = prefs[key]
  const set = useCallback(
    (next: string | null) => {
      setPreferences({ [key]: next } as Partial<Preferences>)
    },
    [key],
  )
  return [typeof value === 'string' ? value : null, set]
}
