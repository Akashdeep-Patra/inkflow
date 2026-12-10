import { useState } from 'react'
import type { AiUsage, SceneElement } from '../../shared/types'
import { wireframeToCode } from '../lib/diagram'
import { Icon } from './Icon'

type Tab = 'text' | 'mermaid' | 'wireframe' | 'settings'

const EXAMPLES = [
  'idea -> sketch -> review -> ship',
  'User opens app, user signs in, dashboard loads, user creates a diagram',
  'Plan -> Design -> Build -> Test -> Launch',
]

const MERMAID_SAMPLE = `flowchart LR
  Idea[Idea] --> Sketch[Sketch]
  Sketch --> Review{Review}
  Review -->|yes| Ship[Ship]
  Review -->|no| Sketch`

export function AiDialog({
  onClose,
  onGenerate,
  onMermaid,
  onWireframe,
  onInsert,
  usage,
  selected,
}: {
  onClose: () => void
  onGenerate: (prompt: string) => Promise<void>
  onMermaid: (source: string) => void
  onWireframe: () => void
  onInsert: (elements: SceneElement[]) => void
  usage: AiUsage | undefined
  selected: SceneElement[]
}) {
  const [tab, setTab] = useState<Tab>('text')
  const [prompt, setPrompt] = useState('')
  const [mermaid, setMermaid] = useState(MERMAID_SAMPLE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [code, setCode] = useState('')

  async function generate() {
    if (!prompt.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await onGenerate(prompt.trim())
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not generate the diagram.')
    } finally {
      setBusy(false)
    }
  }

  const percent = usage ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 0

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal ai-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>
            <Icon name="sparkles" /> AI tools
          </h2>
          <button className="icon-button small" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {usage && (
          <div className="ai-usage">
            <div className="usage-bar"><span style={{ width: `${percent}%` }} /></div>
            <span className="muted small">
              {usage.byok ? 'Using your own API key (BYOK)' : `${usage.used} of ${usage.limit} requests used today`}
            </span>
          </div>
        )}
        <div className="ai-tabs">
          <button className={tab === 'text' ? 'active' : ''} onClick={() => setTab('text')}>Text to diagram</button>
          <button className={tab === 'mermaid' ? 'active' : ''} onClick={() => setTab('mermaid')}>Mermaid</button>
          <button className={tab === 'wireframe' ? 'active' : ''} onClick={() => setTab('wireframe')}>Wireframe to code</button>
          <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>Settings</button>
        </div>

        {tab === 'text' && (
          <div className="ai-body">
            <p className="muted small">Describe a flow in plain words. Each arrow becomes shapes and connectors on the canvas.</p>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="A user signs in, then sees the dashboard, then creates a diagram"
              rows={4}
              autoFocus
            />
            <div className="examples">
              {EXAMPLES.map((example) => (
                <button key={example} className="chip" onClick={() => setPrompt(example)}>{example}</button>
              ))}
            </div>
            {error && <p className="error small">{error}</p>}
            <div className="modal-actions">
              <button className="ghost" onClick={onClose}>Cancel</button>
              <button className="primary" disabled={!prompt.trim() || busy} onClick={() => void generate()}>
                {busy ? 'Generating…' : 'Generate diagram'}
              </button>
            </div>
          </div>
        )}

        {tab === 'mermaid' && (
          <div className="ai-body">
            <p className="muted small">Paste Mermaid flowchart code. It converts to native editable shapes with no AI request.</p>
            <textarea value={mermaid} onChange={(e) => setMermaid(e.target.value)} rows={8} className="code-input" spellCheck={false} />
            <div className="modal-actions">
              <button className="ghost" onClick={onClose}>Cancel</button>
              <button className="primary" onClick={() => { onMermaid(mermaid); onClose() }}>
                <Icon name="flow" /> Convert to shapes
              </button>
            </div>
          </div>
        )}

        {tab === 'wireframe' && (
          <div className="ai-body">
            <p className="muted small">
              Turn selected shapes, or a frame on the canvas, into an HTML prototype you can open in a browser.
            </p>
            <div className="row gap">
              <button className="ghost" onClick={() => setCode(wireframeToCode(selected))}>
                <Icon name="code" /> Preview code
              </button>
              <button className="primary" onClick={onWireframe}>
                <Icon name="download" /> Download prototype
              </button>
            </div>
            {code && <pre className="code-preview">{code}</pre>}
            {!selected.length && <p className="muted small">No selection — the whole frame is used when you download.</p>}
            <div className="modal-actions">
              <button className="ghost" onClick={onClose}>Close</button>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="ai-body">
            <p className="muted small">
              The workspace uses the Excalidraw key with 100 requests per day. Add your own API key
              in Settings → AI to remove the cap. Agents can also connect over MCP and the REST API.
            </p>
            <div className="settings-hint">
              <Icon name="key" />
              <div>
                <strong>Bring your own key (BYOK)</strong>
                <p className="muted small">Keys are stored per workspace and never sent to this page.</p>
              </div>
            </div>
            <div className="settings-hint">
              <Icon name="code" />
              <div>
                <strong>REST API and MCP</strong>
                <p className="muted small">Create an API key in Settings, then call /api/v1/scenes or the MCP endpoint.</p>
              </div>
            </div>
            <div className="modal-actions">
              <button className="ghost" onClick={onClose}>Close</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
