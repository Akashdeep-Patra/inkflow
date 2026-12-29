import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogClose, DialogHeader } from './ui/dialog'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { Input } from './ui/input'
import { Icon } from './Icon'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { UserAvatar } from './UserAvatar'
import { activityLabel } from './PresenceBar'
import { snackbarSuccess } from '../store/snackbar'
import { inviteUrl, type LiveInvite } from '../collab/session'
import type { CollabCursor, CollabPeerView, CollabRole } from '../collab/collab'
import type { LiveStatus } from '../collab/useCollab'

export type LiveView = {
  token: string
  selfId: string
  permission: 'view' | 'edit'
  role: CollabRole
  peers: CollabPeerView[]
  cursors: CollabCursor[]
  invites: LiveInvite[]
  expiresAt: number
  status: LiveStatus
  hostAway: boolean
  /** The tunnel or local base URL that guest links point to. */
  shareBaseUrl?: string | null
}

/**
 * Share dialog for a live session. The host adds people by name and gets one
 * link for each. A link opens in one browser only, and it stops working when
 * the session ends or the host removes it.
 */
export function ShareDialog({
  sceneTitle,
  live,
  onStart,
  onEnd,
  onInvite,
  onRevoke,
  onTakeOver,
  onClose,
}: {
  sceneId: string
  sceneTitle: string
  live: LiveView | null
  onStart: (permission: 'view' | 'edit') => Promise<unknown>
  onEnd: () => Promise<void>
  onInvite: (name: string) => Promise<unknown>
  onRevoke: (seat: string) => Promise<void>
  onTakeOver: () => Promise<void>
  onClose: () => void
}) {
  const [mode, setMode] = useState<'view' | 'edit'>('edit')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [copied, setCopied] = useState('')
  // The object refuses a takeover for the first ten seconds, so the button
  // counts down instead of failing in the guest's face.
  const [wait, setWait] = useState(0)

  useEffect(() => {
    if (!live?.hostAway || live.role === 'host') {
      setWait(0)
      return
    }
    setWait(10)
    const timer = window.setInterval(() => setWait((n) => (n <= 1 ? 0 : n - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [live?.hostAway, live?.role])

  const guests = live?.peers.filter((peer) => peer.peerId !== live.selfId && peer.role !== 'host') ?? []
  const joinedNames = new Set(live?.peers.filter((peer) => peer.peerId !== live.selfId).map((peer) => peer.name))
  const byPeer = new Map((live?.cursors ?? []).map((cursor) => [cursor.peerId, cursor]))

  async function run(task: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  function copy(invite: LiveInvite) {
    if (!live) return
    const url = inviteUrl(live.token, invite.seat)
    void navigator.clipboard?.writeText(url)
    setCopied(invite.seat)
    window.setTimeout(() => setCopied(''), 1600)
    snackbarSuccess(`Link for ${invite.name} copied.`)
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[calc(100vh-96px)] max-w-[560px] overflow-y-auto" aria-describedby="share-desc">
        <DialogHeader>
          <DialogTitle className="max-w-[calc(100%-2.5rem)] truncate">Share “{sceneTitle}”</DialogTitle>
        </DialogHeader>
        <DialogDescription id="share-desc" className="text-muted text-xs">
          A live session shares this scene from this machine through a local tunnel. Guests open the
          link while it runs and keep nothing after the session ends.
        </DialogDescription>

        {live && live.status !== 'ended' ? (
          <div className="my-4 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[12px]">
                <span className="size-2 rounded-full bg-accent" aria-hidden />
                Live · {live.permission === 'edit' ? 'can edit' : 'view only'}
              </span>
              <span className="inline-flex items-center gap-1 text-muted text-xs">
                <span className="flex -space-x-1.5">
                  {live.peers.slice(0, 4).map((peer) => (
                    <UserAvatar key={peer.peerId} name={peer.name} seed={peer.peerId} size={18} ring />
                  ))}
                </span>
                {live.peers.length} here
              </span>
              {live.hostAway && <span className="text-muted text-xs">Host reconnecting…</span>}
            </div>
            {live.role === 'host' && live.shareBaseUrl && (
              <p className="m-0 text-muted text-[11px]">
                Guest links point to this machine: <span className="font-mono">{live.shareBaseUrl}</span>
              </p>
            )}

            {live.role === 'host' ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] text-foreground" htmlFor="invite-name">
                  Invite someone
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="invite-name"
                    value={name}
                    placeholder="Name, for example “Mina”"
                    maxLength={40}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') return
                      event.preventDefault()
                      const value = name.trim()
                      if (!value) return
                      void run(async () => {
                        await onInvite(value)
                        setName('')
                      })
                    }}
                  />
                  <Button
                    type="button"
                    disabled={busy || !name.trim()}
                    onClick={() =>
                      void run(async () => {
                        await onInvite(name.trim())
                        setName('')
                      })
                    }
                  >
                    <Icon name="link" size={15} /> Create link
                  </Button>
                </div>
                <p className="m-0 text-muted text-[11px]">
                  Each link works in one browser only. Send it to that person.
                </p>
              </div>
            ) : null}

            {live.role === 'host' && live.invites.length > 0 && (
              <div className="rounded-[10px] border border-line">
                <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
                  {live.invites.map((invite) => {
                    const joined = joinedNames.has(invite.name)
                    return (
                      <li key={invite.seat} className="flex items-center gap-2 px-2.5 py-2">
                        <UserAvatar name={invite.name} seed={invite.seat} size={28} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px]">{invite.name}</span>
                          <span className="flex items-center gap-1 text-[11px] text-muted">
                            <span className={`size-1.5 rounded-full ${joined ? 'bg-success' : 'bg-muted'}`} aria-hidden />
                            {joined ? 'Joined' : 'Waiting for them to open the link'}
                          </span>
                        </span>
                        <IconButton
                          variant="ghost"
                          size="lg"
                          title={`Copy ${invite.name}'s link`}
                          aria-label={`Copy ${invite.name}'s link`}
                          onClick={() => copy(invite)}
                        >
                          <Icon name={copied === invite.seat ? 'check' : 'copy'} size={15} />
                        </IconButton>
                        <IconButton
                          variant="ghost"
                          size="lg"
                          title={`Remove ${invite.name}`}
                          aria-label={`Remove ${invite.name}`}
                          disabled={busy}
                          onClick={() => void run(() => onRevoke(invite.seat))}
                        >
                          <Icon name="trash" size={15} />
                        </IconButton>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {live.role === 'host' ? (
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await onEnd()
                      snackbarSuccess('Session ended. Guests have lost access.')
                    })
                  }
                  className="text-destructive"
                >
                  <Icon name="trash" size={15} /> End session
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {live.hostAway && live.permission === 'edit' ? (
                  <div className="flex flex-col gap-1.5 rounded-[10px] border border-line p-2.5">
                    <p className="m-0 text-[12px]">
                      The host is away. You can take over this session and keep it going.
                    </p>
                    <Button
                      type="button"
                      disabled={busy || wait > 0}
                      onClick={() => void run(onTakeOver)}
                    >
                      <Icon name="key" size={15} />
                      {wait > 0 ? `Take over as host (${wait})` : 'Take over as host'}
                    </Button>
                  </div>
                ) : (
                  <p className="text-muted text-xs">
                    The host controls this session. It ends when they end it.
                  </p>
                )}
              </div>
            )}

            <div className="border-t border-line pt-2">
              <h3 className="m-0 mb-1.5 text-[12px]">Here now</h3>
              {live.peers.length === 0 ? (
                <p className="text-muted text-xs">Nobody has joined yet.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                  {live.peers.map((peer) => {
                    const mine = peer.peerId === live.selfId
                    return (
                      <li key={peer.peerId} className="flex items-center gap-2">
                        <UserAvatar name={peer.name} seed={peer.peerId} size={24} />
                        <span className="min-w-0 flex-1 truncate text-[12.5px]">
                          {peer.name}
                          {mine ? ' (you)' : ''}
                        </span>
                        <span className="text-muted text-[11.5px]">
                          {mine ? 'This tab' : activityLabel(byPeer.get(peer.peerId)?.tool, true)}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
              {guests.length === 0 && live.invites.length > 0 && (
                <p className="mt-1.5 mb-0 text-muted text-[11px]">
                  No guest has joined yet. A link shows “Joined” here when someone opens it.
                </p>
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
            <Button type="button" disabled={busy} onClick={() => void run(() => onStart(mode))}>
              <Icon name="link" /> {busy ? 'Starting…' : 'Start live session'}
            </Button>
            <p className="text-muted text-xs">
              Start the session, then add people by name. Each person gets a link for one browser, and it
              stops working when you end the session.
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
