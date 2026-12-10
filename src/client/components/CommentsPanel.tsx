import { useEffect, useState } from 'react'
import type { Comment, Session } from '../../shared/types'
import { api } from '../api'
import { Icon } from './Icon'
import { Textarea } from './Input'

export function CommentsPanel({
  sceneId,
  session,
  readOnly,
  onClose,
  onComments,
  onCreateAtCursor,
}: {
  sceneId: string
  session: Session
  readOnly: boolean
  onClose: () => void
  onComments: (comments: Comment[]) => void
  onCreateAtCursor: (body: string) => Promise<void>
}) {
  const [comments, setComments] = useState<Comment[]>([])
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<'open' | 'all'>('open')

  useEffect(() => {
    let live = true
    void api
      .comments(sceneId)
      .then((data) => {
        if (!live) return
        setComments(data.comments)
        onComments(data.comments)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load comments.'))
    return () => {
      live = false
    }
  }, [sceneId])

  const update = (next: Comment[]) => {
    setComments(next)
    onComments(next)
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!body.trim() || busy || readOnly) return
    setBusy(true)
    setError('')
    try {
      await onCreateAtCursor(body.trim())
      const fresh = await api.comments(sceneId)
      update(fresh.comments)
      setBody('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the comment.')
    } finally {
      setBusy(false)
    }
  }

  async function toggle(comment: Comment) {
    try {
      const result = await api.updateComment(comment.id, { resolved: !comment.resolved })
      update(comments.map((item) => (item.id === comment.id ? result.comment : item)))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the comment.')
    }
  }

  async function remove(comment: Comment) {
    if (!confirm('Delete this comment?')) return
    try {
      await api.deleteComment(comment.id)
      update(comments.filter((item) => item.id !== comment.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the comment.')
    }
  }

  const visible = comments.filter((comment) => filter === 'all' || !comment.resolved)

  return (
    <aside className="comments-panel">
      <div className="panel-head">
        <h2>Comments</h2>
        <div className="row gap">
          <div className="segmented tiny">
            <button className={filter === 'open' ? 'active' : ''} onClick={() => setFilter('open')}>Open</button>
            <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button>
          </div>
          <button className="icon-button small" onClick={onClose} title="Close comments" aria-label="Close comments">
            <Icon name="x" />
          </button>
        </div>
      </div>
      <div className="comment-list">
        {visible.length === 0 && (
          <p className="muted small">No comments yet. Place the cursor on the canvas and start a thread.</p>
        )}
        {visible.map((comment) => (
          <article key={comment.id} className={`comment ${comment.resolved ? 'resolved' : ''}`}>
            <div className="comment-head">
              <span className="avatar tiny">{comment.authorName.slice(0, 1).toUpperCase()}</span>
              <strong>{comment.authorName}</strong>
              <time>{new Date(comment.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
            </div>
            <p>{comment.body}</p>
            <div className="comment-actions">
              {!readOnly && (
                <button className="ghost tiny" onClick={() => void toggle(comment)}>
                  <Icon name={comment.resolved ? 'undo' : 'check'} size={13} /> {comment.resolved ? 'Reopen' : 'Resolve'}
                </button>
              )}
              {(comment.authorSub === session.user?.sub || !readOnly) && (
                <button className="ghost tiny danger" onClick={() => void remove(comment)}>
                  <Icon name="trash" size={13} /> Delete
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {error && <p className="error small">{error}</p>}
      {!readOnly && (
        <form className="comment-form" onSubmit={submit}>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add a comment at the cursor…"
            rows={3}
            maxLength={2000}
          />
          <button disabled={!body.trim() || busy}>{busy ? 'Sending…' : 'Comment'}</button>
        </form>
      )}
    </aside>
  )
}
