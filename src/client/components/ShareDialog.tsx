import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogClose, DialogHeader } from './ui/dialog'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { Input } from './ui/input'
import { Icon } from './Icon'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { snackbarSuccess } from '../store/snackbar'
import type { CollabPeerView, CollabRole } from '../collab/collab'
import type { LiveStatus } from '../collab/useCollab'

export type LiveView = {
  url: string
  selfId: string
  permission: 'view' | 'edit'
  role: CollabRole
  peers: CollabPeerView[]
  expiresAt: number
  status: LiveStatus
}

/**
 * Share dialog for a live session. There is no saved copy for a guest: the
 * link works only while the session runs, and the host ends it here.
 */
export function ShareDialog({
  sceneTitle,
  live,
  onStart,
  onEnd,
  onClose,
}: {
  sceneId: string
  sceneTitle: string
  live: LiveView | null
  onStart: (permission: 'view' | 'edit') => Promise<void>
  onEnd: () => Promise<void>
  onClose: () => void
}) {
  const [mode, setMode] = useState<'view' | 'edit'>('edit')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const guests = live?.peers.filter((peer) => peer.role !== 'host' && peer.peerId !== live.selfId) ?? []

  async function start() {
    setBusy(true)
    setError('')
    try {
      await onStart(mode)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the session.')
    } finally {
      setBusy(false)
    }
  }

  async function end() {
    setBusy(true)
    setError('')
    try {
      await onEnd()
      snackbarSuccess('Session ended. Guests have lost access.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not end the session.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-w-[560px]" aria-describedby="share-desc">
        <DialogHeader>
          <DialogTitle className="max-w-[calc(100%-2.5rem)] truncate">Share “{sceneTitle}”</DialogTitle>
        </DialogHeader>
        <DialogDescription id="share-desc" className="text-muted text-xs">
          A live session lets other people open this scene while it runs. Guests keep nothing after the
          session ends.
        </DialogDescription>

        {live && live.status !== 'ended' ? (
          <div className="my-4 flex flex-col gap-2.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[12px]">
                <span className="size-2 rounded-full bg-accent" aria-hidden />
                Live · {live.permission === 'edit' ? 'can edit' : 'view only'}
              </span>
              <span className="text-muted text-xs">
                {guests.length === 0 ? 'No guests yet' : `${guests.length} guest${guests.length === 1 ? '' : 's'}`}
              </span>
            </div>
            <div className="flex items-center gap-1.5 rounded-[9px] border border-line px-[7px] py-[5px] [&_input]:min-w-0 [&_input]:flex-1 [&_input]:border-0 [&_input]:bg-transparent [&_input]:px-1 [&_input]:py-0.5 [&_input]:text-[11.5px] [&_input]:text-muted [&_input]:shadow-none [&_input]:outline-none">
              <Input readOnly value={live.url} onFocus={(e) => e.target.select()} aria-label="Live session link" />
              <IconButton
                variant="ghost"
                size="lg"
                title="Copy link"
                aria-label="Copy link"
                onClick={() => {
                  void navigator.clipboard?.writeText(live.url)
                  setCopied(true)
                  window.setTimeout(() => setCopied(false), 1600)
                  snackbarSuccess('Copied.')
                }}
              >
                <Icon name={copied ? 'check' : 'copy'} size={16} />
              </IconButton>
            </div>
            {live.role === 'host' ? (
              <div className="flex justify-end">
                <Button type="button" variant="ghost" disabled={busy} onClick={() => void end()} className="text-destructive">
                  <Icon name="trash" size={15} /> End session
                </Button>
              </div>
            ) : (
              <p className="text-muted text-xs">The host controls this session. It ends when they end it.</p>
            )}
            <div className="border-t border-line pt-2">
              <h3 className="m-0 mb-1 text-[12px]">Guests here now</h3>
              {guests.length === 0 ? (
                <p className="text-muted text-xs">Nobody has joined yet.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                  {guests.map((peer) => (
                    <li key={peer.peerId} className="flex items-center gap-2 text-[12.5px]">
                      <span className="size-2 rounded-full bg-accent" aria-hidden />
                      {peer.name}
                      <span className="text-muted text-[11.5px]">{peer.role}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <div className="my-4 flex flex-col gap-2.5">
            <div className="[&_.segmented]:h-9 [&_.segmented]:min-w-[180px] [&_.segmented]:p-[3px]">
              <ToggleGroup
                type="single"
                value={mode}
                onValueChange={(v) => v && setMode(v as 'view' | 'edit')}
                aria-label="Guest permission"
                className="h-9 min-w-[180px]"
              >
                <ToggleGroupItem value="edit" aria-label="Guests can edit">
                  <Icon name="edit" size={14} /> Can edit
                </ToggleGroupItem>
                <ToggleGroupItem value="view" aria-label="Guests can view">
                  <Icon name="eye" size={14} /> View only
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <Button type="button" disabled={busy} onClick={() => void start()}>
              <Icon name="link" /> {busy ? 'Starting…' : 'Start live session'}
            </Button>
            <p className="text-muted text-xs">
              The link stops working when you end the session, or after 60 minutes. Guests who join cannot
              keep a copy.
            </p>
            {live?.status === 'ended' && (
              <p className="text-muted text-xs">The last session has ended. Start a new one to share again.</p>
            )}
          </div>
        )}

        {error && (
          <p className="rounded-[10px] border border-danger-soft bg-danger-soft px-3.5 py-2.5 text-[13px] text-destructive" role="alert">
            {error}
          </p>
        )}

        <div className="mt-[18px] flex justify-end gap-2">
          <DialogClose asChild>
            <Button type="button" variant="ghost">Done</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
