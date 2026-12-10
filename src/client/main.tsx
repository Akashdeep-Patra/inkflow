import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Session, WorkspaceData } from '../shared/types'
import { api, setWorkspace } from './api'
import { Dashboard } from './components/Dashboard'
import { Editor } from './components/Editor'
import { Icon } from './components/Icon'
import './style.css'

function usePath() {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const navigate = useCallback((next: string) => {
    window.history.pushState({}, '', next)
    setPath(next)
    window.scrollTo(0, 0)
  }, [])
  return { path, navigate }
}

function Landing({ session }: { session: Session | null }) {
  return (
    <div className="landing">
      <header className="landing-head">
        <div className="brand">
          <span className="brand-mark">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l9 5.5-9 5.5-9-5.5L12 3z" />
              <path d="M3 14l9 5.5L21 14" />
            </svg>
          </span>
          <span className="brand-name">Excalidraw<em>+</em></span>
        </div>
        <div className="landing-nav">
          {session?.mode === 'freebuff' && (
            <a className="primary" href="/auth/freebuff/signin?returnTo=%2F">Sign in</a>
          )}
          {session?.mode === 'local' && (
            <a className="primary" href="/">Open the workspace</a>
          )}
        </div>
      </header>
      <section className="landing-hero">
        <span className="eyebrow">Virtual whiteboard for teams</span>
        <h1>
          Think together.
          <br />
          Draw it out.
        </h1>
        <p>
          A hand-drawn canvas with cloud scenes, comments, presentations, libraries and AI tools.
          Built for teams that plan visually.
        </p>
        <div className="landing-actions">
          {session?.mode === 'freebuff' ? (
            <a className="primary large" href="/auth/freebuff/signin?returnTo=%2F">Start drawing free</a>
          ) : (
            <a className="primary large" href="/">Start drawing free</a>
          )}
          <span className="muted small">14 days of Plus features · no card required</span>
        </div>
        <div className="hero-canvas" aria-hidden="true">
          <div className="hero-shape rect" />
          <div className="hero-shape diamond" />
          <div className="hero-shape circle" />
          <svg className="hero-arrows" viewBox="0 0 800 260" fill="none" stroke="#1e1e1e" strokeWidth="2" strokeLinecap="round">
            <path d="M180 130 Q 260 100 330 130" />
            <path d="M330 130 l -12 -6 M330 130 l -12 6" />
            <path d="M500 130 Q 580 170 660 120" />
            <path d="M660 120 l -12 -2 M660 120 l -4 12" />
          </svg>
        </div>
        <ul className="landing-features">
          {[
            ['cloud', 'Unlimited scenes', 'Organized in collections, saved automatically'],
            ['team', 'Real-time collaboration', 'Invite guests, share links and leave comments'],
            ['play', 'Presentations', 'Frames become slides, export to PDF'],
            ['sparkles', 'AI diagrams', 'Text to diagram, Mermaid and wireframe to code'],
          ].map(([icon, title, text]) => (
            <li key={title}>
              <Icon name={icon!} />
              <div>
                <strong>{title}</strong>
                <span>{text}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <footer className="landing-footer">
        <span>Made for teams who think in diagrams.</span>
        <span className="muted small">Open-source core · your data stays yours</span>
      </footer>
    </div>
  )
}

function applyThemeClass() {
  const theme = (localStorage.getItem('excalidraw.theme') as 'light' | 'dark') || 'light'
  document.documentElement.classList.toggle('theme-dark', theme === 'dark')
}

function App() {
  const { path, navigate } = usePath()
  useEffect(() => {
    applyThemeClass()
    const onStorage = () => applyThemeClass()
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const [session, setSession] = useState<Session | null>(null)
  const [sessionLoaded, setSessionLoaded] = useState(false)
  const [data, setData] = useState<WorkspaceData | null>(null)
  const [error, setError] = useState('')
  const [joining, setJoining] = useState(false)

  const loadSession = useCallback(async () => {
    try {
      const current = await api.session()
      setSession(current)
      return current
    } catch {
      setSession(null)
      return null
    } finally {
      setSessionLoaded(true)
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const workspace = await api.workspace()
      setData(workspace)
      setWorkspace(workspace.workspace.id)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your workspace.')
    }
  }, [])

  useEffect(() => {
    void (async () => {
      const current = await loadSession()
      if (!current?.user || !current.database) return
      const joinMatch = path.match(/^\/join\/([^/]+)/)
      if (joinMatch) {
        setJoining(true)
        try {
          await api.acceptInvite(joinMatch[1]!)
          await refresh()
          navigate('/')
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Could not join the workspace.')
        } finally {
          setJoining(false)
        }
        return
      }
      await refresh()
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const sceneMatch = path.match(/^\/scene\/([0-9a-f-]{36})/)
  const shareMatch = path.match(/^\/s\/([^/]+)/)

  if (!sessionLoaded) {
    return <div className="boot"><span className="spinner large" />Loading…</div>
  }

  if (shareMatch) {
    return (
      <Editor
        sceneId={shareMatch[1]!}
        session={session ?? { user: null, mode: 'freebuff', database: true }}
        workspace={null}
        token={shareMatch[1]!}
        onExit={() => navigate('/')}
      />
    )
  }

  if (!session?.user || !session.database) {
    return (
      <>
        <Landing session={session} />
        {error && <p className="error floating">{error}</p>}
      </>
    )
  }

  if (sceneMatch) {
    return (
      <Editor
        sceneId={sceneMatch[1]!}
        session={session}
        workspace={data}
        onExit={() => {
          navigate('/')
          void refresh()
        }}
        onSceneChanged={(scene) =>
          setData((current) =>
            current
              ? {
                  ...current,
                  scenes: current.scenes.map((item) =>
                    item.id === scene.id ? { ...item, ...scene } : item,
                  ),
                }
              : current,
          )
        }
      />
    )
  }

  if (joining) {
    return <div className="boot"><span className="spinner large" />Joining the workspace…</div>
  }

  if (!data) {
    return (
      <div className="boot">
        {error ? (
          <>
            <p className="error">{error}</p>
            <button onClick={() => void refresh()}>Try again</button>
          </>
        ) : (
          <>
            <span className="spinner large" />
            Loading your workspace…
          </>
        )}
      </div>
    )
  }

  return (
    <>
      <Dashboard
        session={session}
        data={data}
        onOpenScene={(id) => navigate(`/scene/${id}`)}
        onRefresh={refresh}
        onWorkspaceChange={() => {
          setData(null)
          void refresh()
        }}
      />
      {error && <p className="error floating">{error}</p>}
    </>
  )
}

const container = document.getElementById('root')!
const globalRoot = globalThis as typeof globalThis & {
  __excalidrawRoot?: ReturnType<typeof createRoot>
}
const root = globalRoot.__excalidrawRoot ?? createRoot(container)
globalRoot.__excalidrawRoot = root
root.render(<App />)
