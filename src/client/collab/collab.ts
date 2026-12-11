import type { SceneContent } from '../../shared/types'
import type { CollabOp } from './ops'
import { createPeerLink, type PeerLink } from './peer'
import {
  endLiveSession,
  joinLiveSession,
  openSessionSocket,
  pushSnapshot,
  SessionRefused,
  type JoinTicket,
} from './session'
import { publicKeyText, type KeyPairJwk } from './keys'

export type CollabRole = 'host' | 'hub' | 'leaf' | 'viewer'
export type CollabStatus = 'connecting' | 'live' | 'reconnecting' | 'ended' | 'failed'
export type CollabPeerView = { peerId: string; name: string; role: CollabRole }
export type CollabCursor = { peerId: string; name: string; x: number; y: number; at: number }

export type CollabSessionInfo = {
  role: CollabRole
  selfId: string
  expiresAt: number
  permission: 'view' | 'edit'
}

export type CollabOptions = {
  token: string
  name: string
  keyPair?: KeyPairJwk
  getContent: () => SceneContent
  onRemoteOps: (ops: CollabOp[]) => void
  onSnapshot: (content: SceneContent, seq: number) => void
  onPeers: (peers: CollabPeerView[]) => void
  onCursors: (cursors: CollabCursor[]) => void
  onStatus: (status: CollabStatus, note?: string) => void
  onSession: (info: CollabSessionInfo) => void
  onEnd: (reason: string) => void
}

export type CollabHandle = {
  sendLocalOps: (ops: CollabOp[]) => void
  setCursor: (x: number, y: number) => void
  end: () => Promise<void>
  close: () => void
  stats: () => {
    role: CollabRole
    epoch: number
    parent: string | null
    children: string[]
    links: number
    seq: number
  }
}

type Wire = Record<string, unknown>
type PeerRecord = { name: string; role: CollabRole; pubkey: string }

const HEARTBEAT_MS = 15_000
const SNAPSHOT_MS = 5_000
const CURSOR_MS = 120
const RECONNECT_LIMIT = 5

export function connectCollab(opts: CollabOptions): CollabHandle {
  let socket: WebSocket | null = null
  let ticket: JoinTicket | null = null
  let role: CollabRole = 'leaf'
  let selfId = ''
  let epoch = 0
  let parent: string | null = null
  let children: string[] = []
  let seq = 0
  let lastSeq = 0
  let closed = false
  let ended = false
  let retries = 0
  let dirty = false
  let lastCursorAt = 0
  const peers = new Map<string, PeerRecord>()
  const links = new Map<string, PeerLink>()
  const cursors = new Map<string, CollabCursor>()
  const timers: number[] = []

  opts.onStatus('connecting')

  function emitPeers() {
    opts.onPeers(
      [...peers.entries()].map(([peerId, peer]) => ({
        peerId,
        name: peer.name,
        role: peer.role,
      })),
    )
  }

  function emitCursors() {
    opts.onCursors([...cursors.values()])
  }

  function send(message: Wire) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  function sendSignal(to: string, data: unknown) {
    send({ t: 'signal', to, data })
  }

  function linkTo(peerId: string, initiator: boolean): PeerLink {
    const existing = links.get(peerId)
    if (existing) return existing
    const link = createPeerLink({
      peerId,
      initiator,
      sendSignal,
      onMessage: (data) => receive(data as Wire, peerId),
      onClose: () => {
        links.delete(peerId)
      },
    })
    links.set(peerId, link)
    return link
  }

  // ---- inbound -------------------------------------------------------------

  function receive(message: Wire, from?: string) {
    const kind = String(message.t ?? '')
    if (kind === 'op') {
      if (role === 'host') return
      const opEpoch = Number(message.epoch ?? epoch)
      const opSeq = Number(message.seq ?? 0)
      if (opEpoch < epoch) return
      if (opEpoch === epoch && opSeq && opSeq <= lastSeq) return
      if (opSeq) lastSeq = opSeq
      opts.onRemoteOps((message.ops as CollabOp[]) ?? [])
      return
    }
    if (kind === 'intent') {
      if (role !== 'host') return
      opts.onRemoteOps((message.ops as CollabOp[]) ?? [])
      return
    }
    if (kind === 'cur') {
      const peerId = String(message.from ?? from ?? '')
      if (!peerId || peerId === selfId) return
      cursors.set(peerId, {
        peerId,
        name: String(message.name ?? peers.get(peerId)?.name ?? 'Guest'),
        x: Number(message.x) || 0,
        y: Number(message.y) || 0,
        at: Date.now(),
      })
      emitCursors()
    }
  }

  function handleTree(tree: Wire) {
    role = (tree.role as CollabRole) ?? role
    epoch = Number(tree.epoch ?? epoch)
    parent = (tree.parent as string | null) ?? null
    children = Array.isArray(tree.children) ? (tree.children as string[]) : []
    if (Array.isArray(tree.peers)) {
      peers.clear()
      for (const raw of tree.peers as Array<Record<string, unknown>>) {
        peers.set(String(raw.peerId), {
          name: String(raw.name ?? 'Guest'),
          role: (raw.role as CollabRole) ?? 'leaf',
          pubkey: String(raw.pubkey ?? ''),
        })
      }
      emitPeers()
    }
    // The parent always offers, so only children need a new link here.
    for (const child of children) if (!links.has(child)) linkTo(child, true)
    for (const [peerId, link] of links) {
      if (peerId !== parent && !children.includes(peerId)) {
        link.close()
        links.delete(peerId)
      }
    }
    opts.onSession({ role, selfId, expiresAt: ticket?.expiresAt ?? 0, permission: ticket?.permission ?? 'view' })
  }

  function handleMessage(message: Wire) {
    switch (String(message.t ?? '')) {
      case 'welcome': {
        selfId = String(message.selfId ?? '')
        role = (message.role as CollabRole) ?? 'leaf'
        epoch = Number(message.epoch ?? 1)
        seq = Number(message.seq ?? 0)
        lastSeq = seq
        retries = 0
        if (Array.isArray(message.peers)) {
          for (const raw of message.peers as Array<Record<string, unknown>>) {
            peers.set(String(raw.peerId), {
              name: String(raw.name ?? 'Guest'),
              role: (raw.role as CollabRole) ?? 'leaf',
              pubkey: String(raw.pubkey ?? ''),
            })
          }
          emitPeers()
        }
        if (message.snapshot && role !== 'host') {
          opts.onSnapshot(message.snapshot as SceneContent, seq)
        }
        opts.onStatus('live')
        opts.onSession({
          role,
          selfId,
          expiresAt: Number(message.expiresAt ?? 0),
          permission: (message.permission as 'view' | 'edit') ?? 'view',
        })
        return
      }
      case 'tree':
        handleTree(message)
        return
      case 'peer-join': {
        const peer = message.peer as Record<string, unknown> | undefined
        if (!peer) return
        peers.set(String(peer.peerId), {
          name: String(peer.name ?? 'Guest'),
          role: (peer.role as CollabRole) ?? 'leaf',
          pubkey: String(peer.pubkey ?? ''),
        })
        emitPeers()
        return
      }
      case 'peer-leave': {
        const peerId = String(message.peer ?? '')
        peers.delete(peerId)
        cursors.delete(peerId)
        links.get(peerId)?.close()
        links.delete(peerId)
        emitPeers()
        emitCursors()
        return
      }
      case 'signal': {
        const from = String(message.from ?? '')
        if (!from) return
        const data = message.data as Wire | undefined
        if (!data) return
        let link = links.get(from)
        if (!link) {
          if (data.type !== 'offer') return
          link = linkTo(from, false)
        }
        void link.handleSignal(data)
        return
      }
      case 'relay': {
        receive((message.data as Wire) ?? {}, String(message.from ?? ''))
        return
      }
      case 'op':
      case 'intent':
      case 'cur':
        receive(message)
        return
      case 'session-end': {
        ended = true
        opts.onStatus('ended')
        opts.onEnd(String(message.reason ?? 'host'))
        return
      }
      case 'heartbeat':
        return
      default:
        return
    }
  }

  // ---- connection ----------------------------------------------------------

  async function connect(isRetry = false) {
    if (closed || ended) return
    try {
      if (!isRetry || !ticket) ticket = await joinLiveSession(opts.token, opts.name, opts.keyPair)
      // A StrictMode remount, or an early close, must not open a second socket.
      if (closed || ended) return
      const keyText = publicKeyText(ticket.keyPair.publicKey)
      socket = openSessionSocket(opts.token, ticket.ticket, ticket.peerId, keyText)
      socket.onmessage = (event) => {
        try {
          handleMessage(JSON.parse(String(event.data)) as Wire)
        } catch {
          /* ignore a malformed frame */
        }
      }
      socket.onclose = () => {
        if (closed || ended) return
        if (retries >= RECONNECT_LIMIT) {
          opts.onStatus('failed', 'The connection to the session was lost.')
          return
        }
        retries += 1
        opts.onStatus('reconnecting')
        window.setTimeout(() => void connect(false), 1200 * retries)
      }
      socket.onerror = () => {
        /* onclose runs after this */
      }
    } catch (error) {
      if (error instanceof SessionRefused) {
        ended = true
        opts.onStatus(error.status === 410 ? 'ended' : 'failed', error.message)
        if (error.status === 410) opts.onEnd('expired')
        return
      }
      opts.onStatus('failed', error instanceof Error ? error.message : 'Could not join the session.')
    }
  }

  timers.push(
    window.setInterval(() => {
      send({ t: 'heartbeat' })
      const now = Date.now()
      let removed = false
      for (const [peerId, cursor] of cursors) {
        if (now - cursor.at > 4000) {
          cursors.delete(peerId)
          removed = true
        }
      }
      if (removed) emitCursors()
    }, HEARTBEAT_MS),
  )

  timers.push(
    window.setInterval(() => {
      if (role !== 'host' || !dirty || !ticket || closed) return
      dirty = false
      void pushSnapshot(opts.token, seq, opts.getContent(), ticket.keyPair).catch(() => undefined)
    }, SNAPSHOT_MS),
  )

  void connect()

  return {
    sendLocalOps(ops) {
      if (closed || ended || !ops.length) return
      dirty = true
      if (role === 'host') {
        seq += 1
        const payload: Wire = { t: 'op', seq, epoch, from: selfId, ops }
        const targets = new Set([...children, ...peers.keys()])
        targets.delete(selfId)
        for (const peerId of targets) {
          if (peerId === parent) continue
          const link = links.get(peerId)
          if (link?.send(payload)) continue
          // A guest whose channel is not open yet still gets the change.
          send({ t: 'relay', to: peerId, data: payload })
        }
        return
      }
      const payload: Wire = { t: 'intent', ops }
      if (parent) {
        const link = links.get(parent)
        if (link?.send(payload)) return
      }
      send(payload)
    },
    setCursor(x, y) {
      if (closed || ended) return
      const now = Date.now()
      if (now - lastCursorAt < CURSOR_MS) return
      lastCursorAt = now
      send({ t: 'cur', x, y })
    },
    async end() {
      ended = true
      if (ticket) await endLiveSession(opts.token, ticket.keyPair)
      opts.onStatus('ended')
      opts.onEnd('host')
      closeAll()
    },
    close: closeAll,
    stats: () => ({ role, epoch, parent, children, links: links.size, seq }),
  }

  function closeAll() {
    closed = true
    for (const timer of timers) window.clearInterval(timer)
    for (const link of links.values()) link.close()
    links.clear()
    try {
      socket?.close(1000, 'left')
    } catch {
      /* already closed */
    }
    socket = null
  }
}
