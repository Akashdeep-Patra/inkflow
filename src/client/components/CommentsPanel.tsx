import { useEffect, useState } from 'react'
import type { Comment, Session } from '../../shared/types'
import { api } from '../api'
import { Icon } from './Icon'
import { Textarea } from './ui/input'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { IconButton } from './ui/icon-button'
import { Button } from './ui/button'
import { snackbarError } from '../store/snackbar'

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
      const text = e instanceof Error ? e.message : 'Could not add the comment.'
      setError(text)
      snackbarError(text)
    } finally {
      setBusy(false)
    }
  }

  async function toggle(comment: Comment) {
    try {
      const result = await api.updateComment(comment.id, { resolved: !comment.resolved })
      update(comments.map((item) => (item.id === comment.id ? result.comment : item)))
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Could not update the comment.'
      setError(text)
      snackbarError(text)
    }
  }

  async function remove(comment: Comment) {
    if (!confirm('Delete this comment?')) return
    try {
      await api.deleteComment(comment.id)
      update(comments.filter((item) => item.id !== comment.id))
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Could not delete the comment.'
      setError(text)
      snackbarError(text)
    }
  }

  const visible = comments.filter((comment) => filter === 'all' || !comment.resolved)

  return (
    <aside className="absolute top-16 right-3 bottom-[62px] z-[22] flex w-[300px] flex-col overflow-hidden rounded-[14px] border border-line bg-paper shadow-[0_12px_30px_-18px_rgba(20,20,40,0.3)]">
      <div className="flex items-center justify-between border-b border-line px-3 py-[11px] [&_h2]:text-sm">
        <h2>Comments</h2>
        <div className="flex items-center gap-2">
          <ToggleGroup
            type="single"
            value={filter}
            onValueChange={(v) => v && setFilter(v as 'open' | 'all')}
            aria-label="Comment filter"
            size="sm"
            className="gap-0.5 rounded-md border border-line bg-surface p-0.5 [&_[data-slot=toggle-group-item]]:rounded-[5px] [&_[data-slot=toggle-group-item][data-state=on]]:bg-paper [&_[data-slot=toggle-group-item][data-state=on]]:text-foreground [&_[data-slot=toggle-group-item][data-state=on]]:shadow-sm [&_[data-slot=toggle-group-item][data-state=off]]:bg-transparent [&_[data-slot=toggle-group-item][data-state=off]]:text-muted"
          >
            <ToggleGroupItem value="open">Open</ToggleGroupItem>
            <ToggleGroupItem value="all">All</ToggleGroupItem>
          </ToggleGroup>
          <IconButton variant="ghost" size="sm" onClick={onClose} title="Close comments" aria-label="Close comments">
            <Icon name="x" />
          </IconButton>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {visible.length === 0 && (
          <p className="text-muted text-xs">No comments yet. Place the cursor on the canvas and start a thread.</p>
        )}
        {visible.map((comment) => (
          <article key={comment.id} className={`rounded-[10px] border border-line bg-paper p-[9px_10px] dark:bg-elevated [&_p]:my-[7px] [&_p]:text-xs [&_p]:whitespace-pre-wrap${comment.resolved ? 'opacity-55' : ''}`}>
            <div className="flex items-center gap-1.5 text-xs [&_time]:ml-auto [&_time]:text-[10px] [&_time]:text-muted">
              <span className="inline-grid size-7 shrink-0 place-items-center rounded-full border-2 border-paper bg-accent text-xs font-semibold text-white text-[11.5px]">{comment.authorName.slice(0, 1).toUpperCase()}</span>
              <strong>{comment.authorName}</strong>
              <time>{new Date(comment.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
            </div>
            <p>{comment.body}</p>
            <div className="flex gap-0.5">
              {!readOnly && (
                <Button variant="ghost" size="xs" onClick={() => void toggle(comment)}>
                  <Icon name={comment.resolved ? 'undo' : 'check'} size={13} /> {comment.resolved ? 'Reopen' : 'Resolve'}
                </Button>
              )}
              {(comment.authorSub === session.user?.sub || !readOnly) && (
                <Button variant="ghost" size="xs" className="text-destructive hover:bg-danger-soft hover:text-destructive" onClick={() => void remove(comment)}>
                  <Icon name="trash" size={13} /> Delete
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
      {error && <p className="rounded-[10px] border border-danger-soft bg-danger-soft px-3.5 py-2.5 text-[13px] text-destructive text-xs">{error}</p>}
      {!readOnly && (
        <form className="flex flex-col gap-[7px] border-t border-line p-2.5 [&_textarea]:resize-y [&_textarea]:rounded-[9px] [&_textarea]:border [&_textarea]:border-line [&_textarea]:bg-paper [&_textarea]:px-2 [&_textarea]:py-2 [&_textarea]:text-xs" onSubmit={submit}>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add a comment at the cursor…"
            rows={3}
            maxLength={2000}
          />
          <Button type="submit" disabled={!body.trim() || busy}>{busy ? 'Sending…' : 'Comment'}</Button>
        </form>
      )}
    </aside>
  )
}
