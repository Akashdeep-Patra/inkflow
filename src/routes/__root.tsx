import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { resolveInitialTheme, setTheme } from '@/client/lib/theme'
import { handleStorageEvent } from '@/client/lib/preferences'
import { SnackbarViewport } from '@/client/components/SnackbarViewport'
import { AgentHost } from '@/client/components/AgentHost'
import '@/client/styles/globals.css'

/**
 * Root document. Theme is applied before first paint from the one
 * preference store (lib/theme setTheme is the only writer of the
 * theme-dark class), and kept in sync across tabs through the same
 * store. The inline script reads the same stored key so SSR HTML and
 * the client agree on the first frame.
 */
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1.0' },
      {
        name: 'description',
        content: 'Inkflow: a local-first hand-drawn whiteboard. Your data stays on your machine.',
      },
      { name: 'theme-color', content: '#c2410c' },
      { title: 'Inkflow — Local-first whiteboard' },
    ],
    links: [
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'apple-touch-icon', href: '/icons/icon-180.png' },
      { rel: 'icon', href: '/icons/icon-32.png' },
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Caveat:wght@400;500;600&family=Inter:wght@400;500;600;650&display=swap',
      },
    ],
    scripts: [
      {
        children: `(function(){try{var v=localStorage.getItem('inkflow.prefs.v1');var t=v?JSON.parse(v).theme:null;if(t==='dark')document.documentElement.classList.add('theme-dark');}catch(e){}})();`,
      },
    ],
  }),
  component: RootDocument,
})

function RootDocument() {
  useEffect(() => {
    setTheme(resolveInitialTheme())
    const onStorage = (e: StorageEvent) => {
      handleStorageEvent(e)
      setTheme(resolveInitialTheme())
    }
    window.addEventListener('storage', onStorage)
    // The offline worker caches pages. In development that cache can serve
    // an old page that never updates, so register it only in a real build.
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {})
      })
    }
    // A worker registered by an older development build would keep serving
    // its saved page, so remove it (and its caches) once while developing.
    if (!import.meta.env.PROD && 'serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
        .then(() => ('caches' in window ? caches.keys() : Promise.resolve([])))
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .catch(() => {})
    }
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <AgentHost />
        <SnackbarViewport />
        <Scripts />
      </body>
    </html>
  )
}
