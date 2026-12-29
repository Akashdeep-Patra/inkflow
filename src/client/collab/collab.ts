import type { SceneContent } from '../../shared/types'
import { incomingAction, rememberOp, type CollabOp } from './ops'
import { createPeerLink, type PeerLink } from './peer'
import {
  endLiveSession,
  joinLiveSession,
  openSessionSocket,
  pushSnapshot,
  requestHandover,
  saveSessionKey,
  savedSessionKey,
  SessionRefused,
  type JoinTicket,
  type SessionSocket,
} from './session'
import { publicKeyText, type KeyPairJwk } from './keys'

export type CollabRole = 'host' | 'hub' | 'leaf' | 'viewer'
export type CollabStatus = 'connecting' | 'live' | 'reconnecting' | 'ended' | 'failed'
export type CollabPeerView = { peerId: string; name: string; role: CollabRole }
export type CollabCursor = {
  peerId: string
  name: string
  x: number
  y: number
  /** The tool the peer is on, so the bar can say what they are doing. */
  tool: string
  at: number
}

export type CollabSessionInfo = {
  role: CollabRole
  selfId: string
  expiresAt: number
  permission: 'view' | 'edit'
  /** The key this browser signs with. It is the host key after a handover. */
  keyPair?: KeyPairJwk
}

export type CollabOptions = {
  token: string
  name: string
  keyPair?: KeyPairJwk
  /** A named invite from the host. The invite, not the link, is the truth. */
  seat?: string
  claimId?: string
  getContent: () => SceneContent
  onRemoteOps: (ops: CollabOp[]) => void
  onSnapshot: (content: SceneContent, seq: number) => void
  onPeers: (peers: CollabPeerView[]) => void
  onCursors: (cursors: CollabCursor[]) => void
  onStatus: (status: CollabStatus, note?: string) => void
  onSession: (info: CollabSessionInfo) => void
  onEnd: (reason: string) => void
  /** A guest hears this when the host drops and when it comes back. */
  onHostAway?: (away: boolean) => void
}

export type CollabHandle = {
  sendLocalOps: (ops: CollabOp[]) => void
  setCursor: (x: number, y: number, tool?: string) => void
  /** Ask for the host seat while the host is away. */
  takeHost: () => Promise<void>
  end: () => Promise<void>
  close: () => void
  stats: () => {
    role: CollabRole
    epoch: number
    parent: string | null
    children: string[]
    links: number
    seq: number
    lastSeq: number
    peers: number
  }
}

type Wire = Record<string, unknown>
type PeerRecord = { name: string; role: CollabRole; pubkey: string }

const HEARTBEAT_MS = 15_000
const SNAPSHOT_MS = 5_000
const CURSOR_MS = 120
const RECONNECT_LIMIT = 10

export function connectCollab(opts: CollabOptions): CollabHandle {
  let socket: SessionSocket | null = null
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
  let resyncRequested = false
  let lastCursorAt = 0
  /** Last frame from the server. A sleeping tab can miss all of them. */
  let lastServerAt = 0
  const peers = new Map<string, PeerRecord>()
  const links = new Map<string, PeerLink>()
  const cursors = new Map<string, CollabCursor>()
  const seenOps = new Set<string>()
  const fullSent = new Set<string>()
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

  /** The host's own op numbers survive a reload through sessionStorage. */
  function seqKey(): string {
    return `inkflow.collab.seq.${opts.token}`
  }

  function rememberSeq() {
    try {
      sessionStorage.setItem(seqKey(), String(seq))
    } catch {
      /* storage can be off */
    }
  }

  /** A complete scene for one peer: used after a gap and for a newcomer. */
  function sendFull(peerId: string) {
    if (role !== 'host' || !peerId) return
    seq += 1
    rememberSeq()
    fullSent.add(peerId)
    sendTo(peerId, {
      t: 'op',
      seq,
      epoch,
      from: selfId,
      full: true,
      opId: `full-${seq}`,
      ops: [{ kind: 'replace', elements: opts.getContent().elements }],
    })
  }

  /** One peer, direct when its channel is open, else relayed by the object. */
  function sendTo(peerId: string, payload: Wire) {
    const link = links.get(peerId)
    if (link?.send(payload)) return
    send({ t: 'relay', to: peerId, data: payload })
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
      if (opEpoch < epoch) return
      const opId = String(message.opId ?? '')
      if (opId && seenOps.has(opId)) return
      const opSeq = Number(message.seq ?? 0)
      const isFull = message.full === true
      const action = incomingAction(lastSeq, opSeq, isFull)
      if (action === 'drop') return
      if (action === 'gap') {
        // An op went missing: ask once, then take the next full state.
        if (!resyncRequested) {
          resyncRequested = true
          send({ t: 'resync' })
        }
        return
      }
      if (opId) rememberOp(seenOps, opId)
      if (opSeq) lastSeq = opSeq
      resyncRequested = false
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
        tool: String(message.tool ?? ''),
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
    // A peer that joined while the host was away needs the truth too.
    if (role === 'host') {
      for (const peerId of peers.keys()) {
        if (peerId !== selfId && !fullSent.has(peerId)) sendFull(peerId)
      }
    }
    // The parent always offers, so only children need a new link here.
    for (const child of children) if (!links.has(child)) linkTo(child, true)
    for (const [peerId, link] of links) {
      if (peerId !== parent && !children.includes(peerId)) {
        link.close()
        links.delete(peerId)
      }
    }
    opts.onSession({
      role,
      selfId,
      expiresAt: ticket?.expiresAt ?? 0,
      permission: ticket?.permission ?? 'view',
      keyPair: role === 'host' ? ticket?.keyPair : undefined,
    })
  }

  function handleMessage(message: Wire) {
    switch (String(message.t ?? '')) {
      case 'welcome': {
        selfId = String(message.selfId ?? '')
        role = (message.role as CollabRole) ?? 'leaf'
        epoch = Number(message.epoch ?? 1)
        seq = Number(message.seq ?? 0)
        if (role === 'host') {
          let stored = 0
          try {
            stored = Number(sessionStorage.getItem(seqKey()) ?? 0) || 0
          } catch {
            stored = 0
          }
          seq = Math.max(seq, stored)
          rememberSeq()
        }
        lastSeq = seq
        resyncRequested = false
        seenOps.clear()
        fullSent.clear()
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
        if (role !== 'host') opts.onHostAway?.(message.hostAway === true)
        opts.onStatus('live')
        opts.onSession({
          role,
          selfId,
          expiresAt: Number(message.expiresAt ?? 0),
          permission: (message.permission as 'view' | 'edit') ?? 'view',
          keyPair: role === 'host' ? ticket?.keyPair : undefined,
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
        // The stored snapshot can be seconds old; send the truth now.
        if (role === 'host') sendFull(String(peer.peerId))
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
      case 'resync': {
        if (role !== 'host') return
        sendFull(String(message.from ?? ''))
        return
      }
      case 'host-away': {
        if (role !== 'host') opts.onHostAway?.(true)
        return
      }
      case 'host-back': {
        if (role !== 'host') opts.onHostAway?.(false)
        return
      }
      case 'host-changed': {
        const hostId = String(message.host ?? '')
        if (!hostId) return
        for (const [peerId, peer] of peers) {
          if (peerId === hostId) peer.role = 'host'
          else if (peer.role === 'host') peer.role = 'leaf'
        }
        emitPeers()
        opts.onHostAway?.(false)
        if (hostId === selfId) {
          // This browser holds the seat now: it is the writer and the source
          // of the snapshot, so it starts from the room's op number.
          role = 'host'
          seq = Math.max(seq, Number(message.seq ?? 0))
          lastSeq = seq
          rememberSeq()
          fullSent.clear()
          opts.onStatus('live')
          opts.onSession({
            role,
            selfId,
            expiresAt: ticket?.expiresAt ?? 0,
            permission: ticket?.permission ?? 'view',
            keyPair: ticket?.keyPair,
          })
          for (const peerId of peers.keys()) if (peerId !== selfId) sendFull(peerId)
          return
        }
        if (role === 'host') {
          role = 'leaf'
          opts.onSession({
            role,
            selfId,
            expiresAt: ticket?.expiresAt ?? 0,
            permission: ticket?.permission ?? 'view',
          })
        }
        return
      }
      case 'session-end': {
        ended = true
        if (role !== 'host') opts.onHostAway?.(false)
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
      if (!isRetry || !ticket)
        ticket = await joinLiveSession(
          opts.token,
          opts.name,
          opts.keyPair ?? savedSessionKey(opts.token) ?? undefined,
          { seat: opts.seat, claimId: opts.claimId },
        )
      // A StrictMode remount, or an early close, must not open a second socket.
      if (closed || ended) return
      const keyText = publicKeyText(ticket.keyPair.publicKey)
      socket = openSessionSocket(opts.token, ticket, keyText)
      socket.onmessage = (event) => {
        lastServerAt = Date.now()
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
        const t = window.setTimeout(() => void connect(false), Math.min(1200 * retries, 5000))
        timers.push(t)
      }
      socket.onerror = () => {
        /* onclose runs after this */
      }
    } catch (error) {
      if (error instanceof SessionRefused) {
        // Another tab may still hold the writer role for a moment after a
        // reload. Wait for it, then give up with a clear message.
        if (error.status === 409 && retries < 3 && !closed) {
          retries += 1
          opts.onStatus('reconnecting', error.message)
          const t = window.setTimeout(() => void connect(false), 800 * retries)
          timers.push(t)
          return
        }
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

  /**
   * A background tab is throttled and may freeze. When it comes back, do not
   * wait for the next timer: check the socket and reconnect now.
   */
  function wake() {
    if (closed || ended || document.visibilityState !== 'visible') return
    // A long sleep can leave a socket that looks open but is dead on the
    // server, and a frozen tab does not answer its heartbeat. Only a socket
    // that heard from the server in the last 45 s is trusted.
    const fresh = socket?.readyState === WebSocket.OPEN && Date.now() - lastServerAt < 45_000
    if (fresh) {
      send({ t: 'heartbeat' })
      return
    }
    if (socket && socket.readyState === WebSocket.CONNECTING) return
    retries = 0
    const old = socket
    socket = null
    if (old) {
      // The next socket replaces this one; do not fire the retry loop.
      old.onclose = null
      try {
        old.close()
      } catch {
        /* already closed */
      }
    }
    void connect(false)
  }
  document.addEventListener('visibilitychange', wake)

  void connect()

  return {
    sendLocalOps(ops) {
      if (closed || ended || !ops.length) return
      dirty = true
      if (role === 'host') {
        seq += 1
        rememberSeq()
        const payload: Wire = { t: 'op', seq, epoch, from: selfId, opId: `op-${seq}`, ops }
        const targets = new Set([...children, ...peers.keys()])
        targets.delete(selfId)
        for (const peerId of targets) {
          if (peerId === parent) continue
          // A guest whose channel is not open yet still gets the change.
          sendTo(peerId, payload)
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
    setCursor(x, y, tool) {
      if (closed || ended) return
      const now = Date.now()
      if (now - lastCursorAt < CURSOR_MS) return
      lastCursorAt = now
      send({ t: 'cur', x, y, tool })
    },
    async takeHost() {
      if (!ticket || !selfId) throw new Error('Join the session first.')
      await requestHandover(opts.token, selfId, ticket.keyPair)
      // Keep the key, so a reload of this tab stays the host.
      saveSessionKey(opts.token, ticket.keyPair)
    },
    async end() {
      ended = true
      try {
        if (ticket) await endLiveSession(opts.token, ticket.keyPair)
      } catch {
        // The room may already be gone. The local UI must still finish.
      } finally {
        opts.onStatus('ended')
        opts.onEnd('host')
        closeAll()
      }
    },
    close: closeAll,
    stats: () => ({ role, epoch, parent, children, links: links.size, seq, lastSeq, peers: peers.size }),
  }

  function closeAll() {
    closed = true
    document.removeEventListener('visibilitychange', wake)
    for (const timer of timers) {
      window.clearInterval(timer)
      window.clearTimeout(timer)
    }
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
