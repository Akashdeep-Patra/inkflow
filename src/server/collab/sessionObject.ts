import { Buffer } from 'node:buffer'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import type { SceneContent, SceneElement } from '../../shared/types'

/**
 * One live session. It does control only: signalling, the peer tree, the
 * session clock, keys and one scene snapshot. Drawing data travels between
 * browsers; the only exception is the relay fallback for a peer whose
 * WebRTC channel did not open.
 */

export type CollabRole = 'host' | 'hub' | 'leaf' | 'viewer'

type Peer = {
  peerId: string
  name: string
  role: CollabRole
  pubkey: string
  /** Set when the peer came in through a named invite link. */
  seat?: string
  joinedAt: number
  lastSeen: number
  rtt: number
  socket: WebSocket
}

type SessionRow = {
  id: string
  tokenHash: string
  sceneId: string
  permission: 'view' | 'edit'
  hostPublicKey: JsonWebKey
  hostKeyHash: string
  createdAt: number
  expiresAt: number
  endedAt: number | null
  endReason: string | null
  epoch: number
}

type Ticket = { exp: number; pubkey: string; peerId: string; name?: string; seat?: string }

/** One named invite. A link is claimed by the first browser that opens it. */
type Seat = {
  name: string
  claimId: string | null
  claimedAt: number | null
  createdAt: number
}

const MAX_MESSAGE = 32 * 1024
const MAX_RATE = 30
const TICKET_TTL = 2 * 60 * 1000
const PROMOTE_AT = 9
const HUB_TARGET = 2
const MAX_SNAPSHOT = 4 * 1024 * 1024
/**
 * The host may close, reload, sleep its laptop or lose its network for as
 * long as the session runs. The host browser holds the data, so the room
 * waits for it: a sleeping laptop must not end a session that was meant to
 * last an hour. Only the session clock ends it.
 */
/** A guest that sends nothing for this long is dropped. */
const PEER_IDLE = 2 * 60 * 1000
/** A guest may take over only after the host has been away this long. */
export const HANDOVER_WAIT = 10_000
/** A host that sends nothing for this long counts as away. */
const HOST_IDLE = 3 * 60 * 1000
/** A host quiet for this long leaves its seat open for a new connection. */
const HOST_STALE = 90_000
/** An ended session row is kept this long so late joins still get 410. */
const ENDED_TTL = 30 * 60 * 1000

const wss = new WebSocketServer({ noServer: true })

const STATUS_TEXT: Record<number, string> = {
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  410: 'Gone',
  426: 'Upgrade Required',
  429: 'Too Many Requests',
}

/** Answer a refused WebSocket upgrade with a plain HTTP error. */
export function rejectUpgrade(socket: Duplex, status: number, error: string): void {
  const body = JSON.stringify({ error })
  socket.write(
    `HTTP/1.1 ${status} ${STATUS_TEXT[status] ?? 'Error'}\r\n` +
      'Content-Type: application/json\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      'Connection: close\r\n\r\n' +
      body,
  )
  socket.destroy()
}

/**
 * Why a guest may not take the host seat, or null when it may. The rule is
 * pure so the tests can check it without a room.
 */
export function handoverRefusal(input: {
  live: boolean
  permission: 'view' | 'edit'
  role: CollabRole
  hostPresent: boolean
  awayMs: number | null
}): string | null {
  if (!input.live) return 'This session has ended.'
  if (input.permission !== 'edit') return 'This session is view only.'
  if (input.role === 'host') return 'You are already the host.'
  if (input.role === 'viewer') return 'A viewer cannot take over.'
  if (input.hostPresent || input.awayMs === null) return 'The host is still here.'
  if (input.awayMs < HANDOVER_WAIT) return 'Wait a moment, then try again.'
  return null
}

/**
 * The role a joining key gets. After a handover the host key hash belongs to
 * the new host, so the old host key joins as a normal guest.
 */
export function roleForJoiningKey(input: {
  permission: 'view' | 'edit'
  keyHash: string
  hostKeyHash: string
}): 'host' | 'viewer' | 'leaf' {
  if (input.keyHash === input.hostKeyHash) return 'host'
  return input.permission === 'view' ? 'viewer' : 'leaf'
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

export class CollabSession {
  private session: SessionRow | null = null
  private peers = new Map<string, Peer>()
  private tickets = new Map<string, Ticket>()
  private seats: Record<string, Seat> = {}
  private snapshot: SceneContent | null = null
  private seq = 0
  private lastParents = ''
  private rates = new Map<string, { start: number; count: number }>()
  private hostAwayAt: number | null = null
  private alarmTimer: ReturnType<typeof setTimeout> | null = null
  private cleanupTimer: ReturnType<typeof setTimeout> | null = null
  private readonly onDispose: () => void

  constructor(onDispose: () => void = () => {}) {
    this.onDispose = onDispose
  }

  // ---- HTTP -----------------------------------------------------------------

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.endsWith('/create')) return this.create(request)
    if (url.pathname.endsWith('/join')) return this.join(request)
    if (url.pathname.endsWith('/link-create')) return this.createLink(request)
    if (url.pathname.endsWith('/link-revoke')) return this.revokeLink(request)
    if (url.pathname.endsWith('/info')) return this.info()
    if (url.pathname.endsWith('/snapshot')) return this.saveSnapshot(request)
    if (url.pathname.endsWith('/end')) return this.end(request)
    if (url.pathname.endsWith('/handover')) return this.handover(request)
    return json({ error: 'Unknown session action.' }, 404)
  }

  private async create(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as {
      tokenHash?: string
      sceneId?: string
      permission?: 'view' | 'edit'
      hostPublicKey?: JsonWebKey
      hostKeyHash?: string
      content?: SceneContent
      ttlMinutes?: number
    } | null
    if (!body?.tokenHash || !body.sceneId || !body.hostPublicKey || !body.hostKeyHash)
      return json({ error: 'Session details are incomplete.' }, 400)
    if (this.session && !this.session.endedAt)
      return json({ error: 'This scene already has a live session.' }, 409)
    const now = Date.now()
    const ttl = Math.min(Math.max(Number(body.ttlMinutes) || 60, 5), 240) * 60 * 1000
    const session: SessionRow = {
      id: body.tokenHash,
      tokenHash: body.tokenHash,
      sceneId: body.sceneId,
      permission: body.permission === 'edit' ? 'edit' : 'view',
      hostPublicKey: body.hostPublicKey,
      hostKeyHash: body.hostKeyHash,
      createdAt: now,
      expiresAt: now + ttl,
      endedAt: null,
      endReason: null,
      epoch: 1,
    }
    this.session = session
    this.snapshot = this.cleanContent(body.content) ?? { elements: [], appState: {} }
    this.seq = 0
    this.armAlarm()
    return json({
      session: {
        id: session.id,
        sceneId: session.sceneId,
        permission: session.permission,
        expiresAt: session.expiresAt,
      },
    })
  }

  /** The host names a person; the object makes the one-browser link. */
  private async createLink(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as { data?: string; sig?: string } | null
    if (!this.session || this.session.endedAt)
      return json({ error: 'This session has ended.' }, 410)
    if (!body?.data || !body.sig) return json({ error: 'A signed invite is required.' }, 400)
    if (!(await verifySignature(this.session.hostPublicKey, body.data, body.sig)))
      return json({ error: 'Only the host can invite people.' }, 403)
    let name = 'Guest'
    try {
      const parsed = JSON.parse(body.data) as { name?: string }
      name = String(parsed.name ?? '').trim().slice(0, 40) || 'Guest'
    } catch {
      return json({ error: 'Invalid invite.' }, 400)
    }
    if (Object.keys(this.seats).length >= 40)
      return json({ error: 'This session has the most invites it can hold.' }, 429)
    const seatToken = randomHex(24)
    this.seats[await sha256Hex(seatToken)] = {
      name,
      claimId: null,
      claimedAt: null,
      createdAt: Date.now(),
    }
    return json({ seatToken, name }, 201)
  }

  /** Take an invite back: the link stops working and any peer drops out. */
  private async revokeLink(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as
      | { data?: string; sig?: string }
      | null
    if (!this.session || this.session.endedAt)
      return json({ error: 'This session has ended.' }, 410)
    if (!body?.data || !body.sig) return json({ error: 'A signed invite is required.' }, 400)
    if (!(await verifySignature(this.session.hostPublicKey, body.data, body.sig)))
      return json({ error: 'Only the host can remove an invite.' }, 403)
    let seatToken = ''
    try {
      seatToken = String((JSON.parse(body.data) as { seatToken?: string }).seatToken ?? '')
    } catch {
      return json({ error: 'Invalid invite.' }, 400)
    }
    if (!seatToken) return json({ error: 'An invite is required.' }, 400)
    const hash = await sha256Hex(seatToken)
    delete this.seats[hash]
    for (const peer of [...this.peers.values()]) {
      if (peer.seat === hash) void this.drop(peer.peerId, 'invite removed')
    }
    return json({ ok: true })
  }

  private async join(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as {
      tokenHash?: string
      pubkey?: string
      name?: string
      peerId?: string
      seatToken?: string
      claimId?: string
    } | null
    const refusal = this.refuse(body?.tokenHash)
    if (refusal) return refusal
    if (!body?.pubkey) return json({ error: 'A peer key is required.' }, 400)
    // Only one tab can drive a session. A second tab of the same browser has
    // the same host key, so it is refused instead of fighting for the writer.
    // A host that went quiet or lost its socket may take its seat back, and
    // the same tab (same peerId) always may: it is a resume, not a new writer.
    if ((await sha256Hex(body.pubkey)) === this.session?.hostKeyHash) {
      const current = this.host()
      const sameTab = Boolean(current && body.peerId && body.peerId === current.peerId)
      const alive =
        current &&
        !sameTab &&
        Date.now() - current.lastSeen <= HOST_STALE &&
        current.socket.readyState === 1
      if (alive)
        return json(
          { error: 'This scene is already live in another tab.', code: 'host-busy' },
          409,
        )
      // Keep `hostAwayAt` as it is: the socket that opens next clears it and
      // sends `host-back`, so guests stop showing "Host reconnecting…".
    }
    // A named invite is the truth for one browser: the first browser to open
    // it claims it, and every other browser is refused.
    let seatHash = ''
    let seatName = ''
    if (body.seatToken) {
      seatHash = await sha256Hex(body.seatToken)
      const seat = this.seats[seatHash]
      if (!seat) return json({ error: 'This invite link is not valid any more.' }, 404)
      const claimId = String(body.claimId ?? '').slice(0, 64)
      if (seat.claimId && seat.claimId !== claimId)
        return json(
          { error: 'This invite link is already open in another browser.', code: 'link-claimed' },
          409,
        )
      if (!seat.claimId) {
        seat.claimId = claimId || crypto.randomUUID()
        seat.claimedAt = Date.now()
      }
      seatName = seat.name
    }
    const peerId = body.peerId?.slice(0, 64) || crypto.randomUUID()
    const ticket = crypto.randomUUID() + crypto.randomUUID()
    this.tickets.set(ticket, {
      exp: Date.now() + TICKET_TTL,
      pubkey: body.pubkey,
      peerId,
      name: seatName || body.name,
      seat: seatHash || undefined,
    })
    return json({
      ticket,
      peerId,
      exp: Date.now() + TICKET_TTL,
      permission: this.session!.permission,
      sceneId: this.session!.sceneId,
      expiresAt: this.session!.expiresAt,
      epoch: this.session!.epoch,
      seq: this.seq,
      snapshot: this.snapshot,
      name: (seatName || body.name || 'Guest').slice(0, 40),
    })
  }

  /** True only while the session is live and the host browser tab is connected. */
  isSharingActive(): boolean {
    const session = this.session
    if (!session || session.endedAt || Date.now() > session.expiresAt) return false
    const host = this.host()
    return Boolean(host && host.socket.readyState === 1)
  }

  private info(): Response {
    const session = this.session
    if (!session) return json({ error: 'No such session.' }, 404)
    return json({
      live: !session.endedAt,
      permission: session.permission,
      sceneId: session.sceneId,
      expiresAt: session.expiresAt,
      peers: this.peers.size,
    })
  }

  private async saveSnapshot(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as
      | { data?: string; sig?: string }
      | null
    if (!this.session || !body?.data || !body.sig)
      return json({ error: 'Snapshot is incomplete.' }, 400)
    if (this.session.endedAt) return json({ error: 'This session has ended.' }, 410)
    if (body.data.length > MAX_SNAPSHOT) return json({ error: 'Snapshot is too large.' }, 413)
    const ok = await verifySignature(this.session.hostPublicKey, body.data, body.sig)
    if (!ok) return json({ error: 'Only the host can set the snapshot.' }, 403)
    const parsed = JSON.parse(body.data) as { seq?: number; content?: SceneContent }
    const content = this.cleanContent(parsed.content)
    if (!content) return json({ error: 'Invalid scene content.' }, 400)
    this.snapshot = content
    this.seq = Math.max(this.seq, Number(parsed.seq) || 0)
    return json({ ok: true, seq: this.seq })
  }

  private async end(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as
      | { nonce?: string; sig?: string; reason?: string }
      | null
    if (!this.session) return json({ error: 'No such session.' }, 404)
    if (!body?.nonce || !body.sig) return json({ error: 'A signed nonce is required.' }, 400)
    const ok = await verifySignature(this.session.hostPublicKey, body.nonce, body.sig)
    if (!ok) return json({ error: 'Only the host can end the session.' }, 403)
    this.finish(body.reason === 'expired' ? 'expired' : 'host')
    return json({ ok: true })
  }

  /**
   * A guest takes the host seat while the host is away. The guest proves its
   * key with a signature, and the object trusts that key from then on: it can
   * invite, set the snapshot and end the session.
   */
  private async handover(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as {
      peerId?: string
      pubkey?: string
      nonce?: string
      sig?: string
    } | null
    if (!this.session) return json({ error: 'No such session.' }, 404)
    if (!body?.peerId || !body.pubkey || !body.nonce || !body.sig)
      return json({ error: 'A signed request is required.' }, 400)
    const peer = this.peers.get(body.peerId)
    if (!peer || peer.pubkey !== body.pubkey)
      return json({ error: 'Join the session before you take it over.' }, 403)
    let key: JsonWebKey
    try {
      key = JSON.parse(body.pubkey) as JsonWebKey
    } catch {
      return json({ error: 'Invalid key.' }, 400)
    }
    if (!(await verifySignature(key, body.nonce, body.sig)))
      return json({ error: 'The signature does not match.' }, 403)
    const refusal = handoverRefusal({
      live: !this.session.endedAt,
      permission: this.session.permission,
      role: peer.role,
      hostPresent: Boolean(this.host()),
      awayMs: this.hostAwayAt ? Date.now() - this.hostAwayAt : null,
    })
    if (refusal) return json({ error: refusal }, 409)
    await this.promote(peer, key)
    return json({ ok: true, host: peer.peerId })
  }

  /** Make one peer the host and tell everyone who it is. */
  private async promote(peer: Peer, key: JsonWebKey): Promise<void> {
    const session = this.session!
    session.hostPublicKey = key
    session.hostKeyHash = await sha256Hex(peer.pubkey)
    session.epoch += 1
    peer.role = 'host'
    this.hostAwayAt = null
    this.broadcast({
      t: 'host-changed',
      host: peer.peerId,
      name: peer.name,
      seq: this.seq,
      epoch: session.epoch,
    })
    await this.retree()
  }

  /**
   * Upgrade a validated live-session socket. The join ticket is checked
   * here, then the socket joins the peer tree.
   */
  async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const ticket = url.searchParams.get('ticket') || ''
    const peerId = url.searchParams.get('peer') || ''
    const pubkey = url.searchParams.get('pubkey') || ''
    if (req.headers.upgrade?.toLowerCase() !== 'websocket')
      return rejectUpgrade(socket, 426, 'Expected a WebSocket upgrade.')
    const record = this.tickets.get(ticket)
    if (!record || record.exp < Date.now() || record.peerId !== peerId)
      return rejectUpgrade(socket, 401, 'The join ticket has expired.')
    if (this.session?.endedAt) return rejectUpgrade(socket, 410, 'This session has ended.')
    if (this.peers.size >= 40) return rejectUpgrade(socket, 429, 'This session is full.')
    this.tickets.delete(ticket)

    const keyHash = await sha256Hex(pubkey)
    const role: CollabRole = roleForJoiningKey({
      permission: this.session?.permission ?? 'view',
      keyHash,
      hostKeyHash: this.session?.hostKeyHash ?? '',
    })
    const isHost = role === 'host'
    const fallbackName = role === 'host' ? 'Host' : role === 'viewer' ? 'Viewer' : 'Guest'
    // The same tab can come back on a new socket. Close the old one; its
    // close handler ignores the event because the socket no longer matches.
    const previous = this.peers.get(peerId)
    if (previous) {
      try {
        previous.socket.close(1000, 'replaced')
      } catch {
        /* already closed */
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const peer: Peer = {
        peerId,
        name: (record.name || fallbackName).slice(0, 40),
        role,
        pubkey,
        seat: record.seat,
        joinedAt: Date.now(),
        lastSeen: Date.now(),
        rtt: 0,
        socket: ws,
      }
      this.peers.set(peerId, peer)
      if (isHost && this.hostAwayAt) {
        this.hostAwayAt = null
        this.broadcast({ t: 'host-back' }, peerId)
        this.armAlarm()
      }
      this.send(peer, {
        t: 'welcome',
        selfId: peerId,
        role: peer.role,
        epoch: this.session?.epoch ?? 1,
        permission: this.session?.permission ?? 'view',
        sceneId: this.session?.sceneId ?? '',
        expiresAt: this.session?.expiresAt ?? 0,
        seq: this.seq,
        snapshot: this.snapshot,
        peers: this.peerList(),
        // A guest that joins or reloads while the host is away must know it,
        // so it can offer to take the seat.
        hostAway: Boolean(this.hostAwayAt),
      })
      this.broadcast({ t: 'peer-join', peer: this.publicPeer(peer) }, peerId)
      void this.retree()

      ws.on('message', (data) => {
        try {
          this.onMessage(peer, data.toString())
        } catch {
          /* a broken message never takes the room down */
        }
      })
      ws.on('close', () => void this.drop(peerId, 'closed', ws))
      ws.on('error', () => void this.drop(peerId, 'error', ws))
    })
  }

  // ---- WebSocket messages ---------------------------------------------------

  private onMessage(peer: Peer, raw: string) {
    if (raw.length > MAX_MESSAGE) return void peer.socket.close(1009, 'Message too large')
    if (!this.allow(peer.peerId)) return void peer.socket.close(1008, 'Too many messages')
    peer.lastSeen = Date.now()
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return
    }
    switch (msg.t) {
      case 'heartbeat':
        this.send(peer, { t: 'heartbeat', at: Date.now() })
        return
      case 'rtt':
        peer.rtt = Math.max(0, Math.min(5000, Number(msg.ms) || 0))
        if (peer.role === 'hub' || peer.role === 'leaf') void this.retree()
        return
      case 'signal': {
        const target = this.peers.get(String(msg.to ?? ''))
        if (target) this.send(target, { t: 'signal', from: peer.peerId, data: msg.data })
        return
      }
      case 'relay': {
        const target = this.peers.get(String(msg.to ?? ''))
        if (target) this.send(target, { t: 'relay', from: peer.peerId, data: msg.data })
        return
      }
      case 'resync': {
        // A guest missed an op. The host answers with a full state.
        if (peer.role === 'viewer') return
        const host = this.host()
        if (host && host.peerId !== peer.peerId) this.send(host, { t: 'resync', from: peer.peerId })
        return
      }
      case 'intent': {
        if (peer.role === 'viewer') return
        const host = this.host()
        if (host && host.peerId !== peer.peerId)
          this.send(host, { t: 'intent', from: peer.peerId, ops: msg.ops })
        return
      }
      case 'op': {
        if (peer.role !== 'host' || this.session?.endedAt) return
        const ops = this.cleanOps(msg.ops)
        if (!ops.length) return
        this.seq += 1
        this.broadcast(
          {
            t: 'op',
            seq: this.seq,
            epoch: this.session?.epoch ?? 1,
            from: peer.peerId,
            ops,
          },
          peer.peerId,
        )
        return
      }
      case 'cur': {
        if (peer.role === 'viewer' && this.session?.permission !== 'view') return
        this.broadcast(
          {
            t: 'cur',
            from: peer.peerId,
            name: peer.name,
            x: Number(msg.x) || 0,
            y: Number(msg.y) || 0,
            tool: String(msg.tool ?? '').slice(0, 20),
          },
          peer.peerId,
        )
        return
      }
      case 'leave':
        void this.drop(peer.peerId, 'left')
        return
      default:
        return
    }
  }

  private async drop(peerId: string, reason: string, socket?: WebSocket) {
    const peer = this.peers.get(peerId)
    if (!peer) return
    // A tab that reconnects keeps its peerId. The close of its old socket
    // must not drop the new peer that took the same id.
    if (socket && peer.socket !== socket) return
    this.peers.delete(peerId)
    this.rates.delete(peerId)
    try {
      peer.socket.close(1000, reason)
    } catch {
      /* already closed */
    }
    // The host browser holds the data. A reload, a closed lid or a network
    // loss must not kill the room, so guests wait for the host to return.
    if (peer.role === 'host') {
      this.hostAwayAt = Date.now()
      this.broadcast({ t: 'host-away' })
      this.armAlarm()
      return
    }
    this.broadcast({ t: 'peer-leave', peer: peerId })
    await this.retree()
  }

  // ---- tree -----------------------------------------------------------------

  private async retree() {
    if (!this.session || this.session.endedAt) return
    const host = this.host()
    if (!host) return
    const others = [...this.peers.values()].filter((p) => p.role !== 'host')
    const editors = others.filter((p) => p.role !== 'viewer')
    const promote = this.peers.size > PROMOTE_AT ? HUB_TARGET : 0
    const hubs = editors
      .filter((p) => p.rtt < 200)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .slice(0, promote)
      .map((p) => p.peerId)
    const parents = new Map<string, string | null>()
    parents.set(host.peerId, null)
    for (const p of others) {
      if (hubs.includes(p.peerId)) parents.set(p.peerId, host.peerId)
      else if (p.role === 'viewer' || hubs.length === 0) parents.set(p.peerId, host.peerId)
      else {
        const index = others.indexOf(p) - 1
        parents.set(p.peerId, hubs[Math.abs(index) % hubs.length] ?? host.peerId)
      }
    }
    const signature = JSON.stringify([...parents.entries()].sort())
    if (signature === this.lastParents) return
    this.lastParents = signature
    this.session.epoch += 1

    const children = new Map<string, string[]>()
    for (const [child, parent] of parents) {
      if (!parent) continue
      children.set(parent, [...(children.get(parent) ?? []), child])
    }
    for (const [peerId, parent] of parents) {
      const peer = this.peers.get(peerId)
      if (!peer) continue
      peer.role =
        peerId === host.peerId ? 'host' : hubs.includes(peerId) ? 'hub' : peer.role === 'viewer' ? 'viewer' : 'leaf'
      this.send(peer, {
        t: 'tree',
        epoch: this.session.epoch,
        role: peer.role,
        selfId: peerId,
        parent,
        children: children.get(peerId) ?? [],
        peers: this.peerList(),
      })
    }
  }

  // ---- helpers --------------------------------------------------------------

  private host(): Peer | undefined {
    for (const peer of this.peers.values()) if (peer.role === 'host') return peer
    return undefined
  }

  private publicPeer(peer: Peer) {
    return { peerId: peer.peerId, name: peer.name, role: peer.role, pubkey: peer.pubkey }
  }

  private peerList() {
    return [...this.peers.values()].map((peer) => this.publicPeer(peer))
  }

  private send(peer: Peer, message: unknown) {
    try {
      peer.socket.send(JSON.stringify(message))
    } catch {
      /* the socket is gone; the close handler cleans up */
    }
  }

  private broadcast(message: unknown, except?: string) {
    const text = JSON.stringify(message)
    for (const peer of this.peers.values()) {
      if (peer.peerId === except) continue
      try {
        peer.socket.send(text)
      } catch {
        /* gone */
      }
    }
  }

  private allow(peerId: string): boolean {
    const now = Date.now()
    const rate = this.rates.get(peerId)
    if (!rate || now - rate.start > 1000) {
      this.rates.set(peerId, { start: now, count: 1 })
      return true
    }
    rate.count += 1
    return rate.count <= MAX_RATE
  }

  private refuse(tokenHash?: string): Response | null {
    if (!this.session || this.session.tokenHash !== tokenHash)
      return json({ error: 'This link is not a live session.' }, 404)
    if (this.session.endedAt) return json({ error: 'This session has ended.' }, 410)
    if (Date.now() > this.session.expiresAt) {
      this.finish('expired')
      return json({ error: 'This session has expired.' }, 410)
    }
    return null
  }

  private cleanContent(value: unknown): SceneContent | null {
    if (!value || typeof value !== 'object') return null
    const content = value as Partial<SceneContent>
    if (!Array.isArray(content.elements) || content.elements.length > 5000) return null
    const elements = content.elements.filter(
      (el): el is SceneElement => Boolean(el) && typeof el === 'object' && typeof el.id === 'string',
    )
    return {
      elements,
      appState: content.appState && typeof content.appState === 'object' ? content.appState : {},
    }
  }

  private cleanOps(value: unknown): Array<Record<string, unknown>> {
    if (!Array.isArray(value)) return []
    const out: Array<Record<string, unknown>> = []
    for (const op of value.slice(0, 200)) {
      if (!op || typeof op !== 'object') continue
      const entry = op as Record<string, unknown>
      if (entry.kind === 'delete' && Array.isArray(entry.ids))
        out.push({ kind: 'delete', ids: entry.ids.slice(0, 200).map(String) })
      else if (entry.kind === 'upsert' && Array.isArray(entry.elements))
        out.push({ kind: 'upsert', elements: entry.elements.slice(0, 200) })
      else if (entry.kind === 'replace' && Array.isArray(entry.elements))
        out.push({ kind: 'replace', elements: entry.elements.slice(0, 5000) })
    }
    return out
  }

  private finish(reason: string) {
    if (!this.session || this.session.endedAt) return
    if (this.alarmTimer) clearTimeout(this.alarmTimer)
    this.alarmTimer = null
    this.session.endedAt = Date.now()
    this.session.endReason = reason
    this.broadcast({ t: 'session-end', reason })
    for (const peer of this.peers.values()) {
      try {
        peer.socket.close(1000, 'Session ended')
      } catch {
        /* gone */
      }
    }
    this.peers.clear()
    this.snapshot = null
    this.seats = {}
    // Keep the ended row a while so late joins still get 410, then remove it.
    if (this.cleanupTimer) clearTimeout(this.cleanupTimer)
    this.cleanupTimer = setTimeout(() => {
      this.dispose()
      this.onDispose()
    }, ENDED_TTL)
    this.cleanupTimer.unref?.()
  }

  private armAlarm() {
    const times = [this.session?.expiresAt ?? Date.now() + 60_000, Date.now() + 60_000]
    const at = Math.min(...times) + 500
    if (this.alarmTimer) clearTimeout(this.alarmTimer)
    this.alarmTimer = setTimeout(() => this.alarm(), Math.max(0, at - Date.now()))
    this.alarmTimer.unref?.()
  }

  private alarm() {
    if (!this.session || this.session.endedAt) return
    // Drop join tickets that expired and were never claimed.
    const now = Date.now()
    for (const [ticket, record] of this.tickets) {
      if (record.exp < now) this.tickets.delete(ticket)
    }
    if (now >= this.session.expiresAt) {
      this.finish('expired')
      return
    }
    for (const peer of [...this.peers.values()]) {
      // A hidden tab sends its heartbeat about once a minute. A short idle
      // limit used to end a live session as soon as the host looked away.
      const limit = peer.role === 'host' ? HOST_IDLE : PEER_IDLE
      if (now - peer.lastSeen > limit) void this.drop(peer.peerId, 'idle')
    }
    this.armAlarm()
  }

  /** Stop timers and close every socket. Called on server shutdown. */
  dispose(): void {
    if (this.alarmTimer) clearTimeout(this.alarmTimer)
    if (this.cleanupTimer) clearTimeout(this.cleanupTimer)
    this.alarmTimer = null
    this.cleanupTimer = null
    for (const peer of this.peers.values()) {
      try {
        peer.socket.close(1001, 'Server shutting down')
      } catch {
        /* gone */
      }
    }
    this.peers.clear()
  }
}

// ---- crypto helpers ---------------------------------------------------------

function base64UrlToBytes(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function randomHex(bytes: number): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes))
  return [...data].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** SHA-256 of the key text, hex. The route stores the same value. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function verifySignature(
  key: JsonWebKey,
  data: string,
  signature: string,
): Promise<boolean> {
  try {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      key,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    )
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      cryptoKey,
      base64UrlToBytes(signature).buffer as ArrayBuffer,
      new TextEncoder().encode(data).buffer as ArrayBuffer,
    )
  } catch {
    return false
  }
}
