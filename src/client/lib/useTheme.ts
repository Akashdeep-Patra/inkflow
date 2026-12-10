import { useEffect, useState } from 'react'
import { getTheme, setTheme, subscribeTheme, type Theme } from './theme'

/**
 * The live theme, kept in sync with the theme-dark class on <html>.
 * Toggle with setTheme from lib/theme — this hook never writes by itself.
 */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(() => getTheme())

  useEffect(() => {
    setThemeState(getTheme())
    return subscribeTheme(setThemeState)
  }, [])

  return [theme, setTheme]
}
