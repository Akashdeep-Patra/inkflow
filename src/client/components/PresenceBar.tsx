import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { UserAvatar } from './UserAvatar'
import { Icon } from './Icon'
import type { CollabCursor, CollabPeerView, CollabRole } from '../collab/collab'

const TOOL_LABEL: Record<string, string> = {
  select: 'Selecting',
  hand: 'Moving the canvas',
  freedraw: 'Drawing',
  rectangle: 'Drawing a box',
  diamond: 'Drawing a diamond',
  ellipse: 'Drawing a circle',
  arrow: 'Drawing an arrow',
  line: 'Drawing a line',
  text: 'Writing text',
  eraser: 'Erasing',
  laser: 'Pointing',
  frame: 'Making a frame',
  stickynote: 'Writing a note',
  image: 'Placing an image',
  embed: 'Placing a link',
  bucket: 'Filling',
  lasso: 'Lassoing',
}

/** What a person is doing, from the last cursor they sent. */
export function activityLabel(tool?: string, recent = false): string {
  if (!tool) return recent ? 'Here' : 'Away'
  return TOOL_LABEL[tool] ?? 'Working'
}

function roleLabel(role: CollabRole): string {
  if (role === 'host') return 'Host'
  if (role === 'viewer') return 'View only'
  return 'Can edit'
}

/**
 * The floating presence bar. It shows who is here and what they are doing,
 * the same way a browser board would: a stack of marks and one count.
 */
export function PresenceBar({
  peers,
  selfId,
  cursors,
  role,
  permission,
  hostAway,
  reconnecting,
  onOpenPeople,
}: {
  peers: CollabPeerView[]
  selfId: string
  cursors: CollabCursor[]
  role: CollabRole
  permission: 'view' | 'edit'
  hostAway: boolean
  reconnecting: boolean
  onOpenPeople: () => void
}) {
  const others = peers.filter((peer) => peer.peerId !== selfId)
  const byPeer = new Map(cursors.map((cursor) => [cursor.peerId, cursor]))
  const shown = others.slice(0, 3)
  const extra = others.length - shown.length

  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-line bg-paper/95 p-1 pl-2 shadow-[0_10px_30px_-18px_rgba(20,20,40,0.45)] backdrop-blur">
      <span className="flex items-center gap-1.5 pr-0.5 text-[11.5px] text-muted">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-2 animate-ping rounded-full bg-accent opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-accent" />
        </span>
        {others.length + 1}
      </span>

      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex cursor-pointer items-center rounded-full p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${others.length + 1} people in this session. Show who is here.`}
            title="Who is here"
          >
            <span className="flex items-center -space-x-1.5">
              {shown.map((peer) => (
                <UserAvatar
                  key={peer.peerId}
                  name={peer.name}
                  seed={peer.peerId}
                  size={24}
                  ring
                  title={`${peer.name} · ${activityLabel(byPeer.get(peer.peerId)?.tool, true)}`}
                />
              ))}
              {extra > 0 && (
                <span className="inline-flex size-6 items-center justify-center rounded-full bg-surface text-[10.5px] text-foreground ring-2 ring-paper">
                  +{extra}
                </span>
              )}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" sideOffset={8} className="w-64 p-2">
          <p className="m-0 px-2 py-1 text-[11px] tracking-wide text-muted uppercase">In this session</p>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {peers.map((peer) => {
              const mine = peer.peerId === selfId
              const activity = activityLabel(byPeer.get(peer.peerId)?.tool, true)
              return (
                <li key={peer.peerId} className="flex items-center gap-2 rounded-md px-2 py-1.5">
                  <UserAvatar name={peer.name} seed={peer.peerId} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] text-foreground">
                      {peer.name}
                      {mine ? ' (you)' : ''}
                    </span>
                    <span className="block truncate text-[11px] text-muted">
                      {mine ? roleLabel(peer.role) : `${activity} · ${roleLabel(peer.role)}`}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        </PopoverContent>
      </Popover>

      <span className="max-w-[180px] truncate px-1 text-[11.5px] text-muted">
        {hostAway ? 'Host reconnecting…' : reconnecting ? 'Reconnecting…' : role === 'host' ? 'You are the host' : permission === 'edit' ? 'You can edit' : 'View only'}
      </span>

      <button
        type="button"
        onClick={onOpenPeople}
        className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        title="Invite people"
        aria-label="Invite people"
      >
        <Icon name="plus" size={15} />
      </button>
    </div>
  )
}
