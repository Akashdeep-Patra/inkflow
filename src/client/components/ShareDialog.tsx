import { useEffect, useState } from 'react'
import type { ShareLink } from '../../shared/types'
import { api } from '../api'
import { Icon } from './Icon'
import { Input } from './Input'

export function ShareDialog({
  sceneId,
  sceneTitle,
  onClose,
  onToast,
}: {
  sceneId: string
  sceneTitle: string
  onClose: () => void
  onToast: (message: string) => void
}) {
  const [links, setLinks] = useState<ShareLink[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'view' | 'edit'>('view')
  const [copiedEmbed, setCopiedEmbed] = useState(false)

  useEffect(() => {
    void api
      .shareLinks(sceneId)
      .then((data) => setLinks(data.links))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load sharing.'))
  }, [sceneId])

  const urlFor = (link: ShareLink) => `${location.origin}/s/${link.id}`

  async function create(permission: 'view' | 'edit') {
    setBusy(true)
    setError('')
    try {
      const result = await api.share(sceneId, permission)
      setLinks((current) =>
        current.some((link) => link.id === result.link.id) ? current : [result.link, ...current],
      )
      await navigator.clipboard?.writeText(urlFor(result.link))
      onToast('Share link copied.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the link.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(link: ShareLink) {
    try {
      await api.unshare(sceneId, link.id)
      setLinks((current) => current.filter((item) => item.id !== link.id))
      onToast('Link removed.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove the link.')
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Share “{sceneTitle}”</h2>
          <button className="icon-button small" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <p className="muted small">
          People with the link can open this scene without an account. Edit links let guests draw;
          view links are read-only.
        </p>
        <div className="share-create">
          <div className="segmented">
            <button className={mode === 'view' ? 'active' : ''} onClick={() => setMode('view')}>
              <Icon name="eye" size={14} /> View only
            </button>
            <button className={mode === 'edit' ? 'active' : ''} onClick={() => setMode('edit')}>
              <Icon name="edit" size={14} /> Can edit
            </button>
          </div>
          <button className="primary" disabled={busy} onClick={() => void create(mode)}>
            <Icon name="link" /> Create link
          </button>
        </div>
        {error && <p className="error small">{error}</p>}
        <div className="share-links">
          {links.length === 0 && <p className="muted small">No links yet. Create one and send it to your team.</p>}
          {links.map((link) => (
            <div key={link.id} className="share-link-row">
              <span className={`badge ${link.permission}`}>
                {link.permission === 'edit' ? <Icon name="edit" size={13} /> : <Icon name="lock" size={13} />}
                {link.permission === 'edit' ? 'Can edit' : 'View only'}
              </span>
              <Input readOnly value={urlFor(link)} onFocus={(e) => e.target.select()} aria-label="Share link" />
              <button className="icon-button small" title="Copy link" onClick={() => { void navigator.clipboard?.writeText(urlFor(link)); onToast('Copied.') }}>
                <Icon name="copy" />
              </button>
              <button className="icon-button small danger" title="Remove link" onClick={() => void remove(link)}>
                <Icon name="trash" />
              </button>
            </div>
          ))}
        </div>
        {links[0] && (
          <div className="embed-box">
            <div className="embed-head">
              <h3>Embed this scene</h3>
              <button
                className="icon-button small"
                title="Copy embed code"
                onClick={() => {
                  void navigator.clipboard?.writeText(`<iframe src="${urlFor(links[0])}" width="800" height="500" frameborder="0"></iframe>`)
                  setCopiedEmbed(true)
                  window.setTimeout(() => setCopiedEmbed(false), 1600)
                }}
              >
                <Icon name={copiedEmbed ? 'check' : 'copy'} />
              </button>
            </div>
            <code>{`<iframe src="${urlFor(links[0])}" width="800" height="500" frameborder="0"></iframe>`}</code>
          </div>
        )}
        <div className="modal-actions">
          <button className="ghost" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  )
}
