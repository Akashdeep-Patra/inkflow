import type { JoinTicket, SessionSocket } from './session'

/**
 * The hosted site (Freebuff Sites) has no WebSocket route of its own, so a
 * live session runs over its managed realtime room. This adapter gives that
 * connection the same shape as the local socket, so the session state
 * machine in `collab.ts` does not need a second copy.
 */

type Wire = Record<string, unknown>
type PeerView = { peerId: string; name: string; role: string }

const HOST_GRACE = 10 * 60 * 1000
const HEARTBEAT_MS = 60_000

type RealtimeMessage = {
  type?: string
  members?: Array<{ connectionId: string; userId: string; data?: Record<string, unknown> }>
  member?: { connectionId: string; userId: string; data?: Record<string, unknown> }
  event?: string
  data?: unknown
  userId?: string
  expiresInMs?: number
}

type Connection = {
  broadcast: (event: string, data: unknown) => boolean
  presence: (data: unknown) => boolean
  close: () => void
}

/** A trimmed copy of the Sites realtime client, with our own ticket body. */
function connectRealtime(input: {
  ticketUrl: string
  ticketBody: () => Record<string, unknown>
  onMessage: (message: RealtimeMessage) => void
  onStatus: (status: 'connecting' | 'connected' | 'disconnected' | 'unauthorized' | 'closed') => void
}): Connection {
  let socket: WebSocket | undefined
  let timer: number | undefined
  let renewal: number | undefined
  let stopped = false
  let retry = 0
  let pending: AbortController | undefined
  const members = new Map<string, { connectionId: string; userId: string; data?: Record<string, unknown> }>()

  function send(message: Record<string, unknown>): boolean {
    if (socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > 128 * 1024) return false
    try {
      const payload = JSON.stringify(message)
      if (payload.length > 16 * 1024) return false
      socket.send(payload)
      return true
    } catch {
      return false
    }
  }

  function retire(connection?: WebSocket) {
    window.clearTimeout(renewal)
    renewal = undefined
    if (!connection) return
    connection.onmessage = connection.onclose = connection.onerror = null
    if (socket === connection) socket = undefined
    try {
      connection.close(1000, 'renewal')
    } catch {
      /* already closed */
    }
  }

  function schedule() {
    window.clearTimeout(timer)
    if (stopped) return
    const delay = Math.min(20_000, 500 * 2 ** Math.min(retry++, 6)) * (0.5 + Math.random())
    timer = window.setTimeout(() => {
      timer = undefined
      void open()
    }, delay)
  }

  async function open() {
    if (stopped || pending) return
    input.onStatus('connecting')
    const controller = new AbortController()
    pending = controller
    const timeout = window.setTimeout(() => controller.abort(), 20_000)
    try {
      const response = await fetch(input.ticketUrl, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input.ticketBody()),
        signal: controller.signal,
      })
      if (stopped) return
      if (response.status === 401 || response.status === 403 || response.status === 410) {
        stopped = true
        input.onStatus('unauthorized')
        return
      }
      if (!response.ok) throw new Error('Ticket request failed.')
      const ticket = (await response.json()) as { websocketUrl?: string }
      if (stopped) return
      if (!ticket.websocketUrl) throw new Error('The ticket has no socket address.')
      const connection = new WebSocket(ticket.websocketUrl)
      socket = connection
      connection.onmessage = ({ data }) => {
        if (stopped || socket !== connection) return
        let message: RealtimeMessage
        try {
          message = JSON.parse(String(data)) as RealtimeMessage
        } catch {
          return
        }
        if (message.type === 'ready') {
          retry = 0
          members.clear()
          window.clearTimeout(renewal)
          const expiresInMs = Number.isFinite(message.expiresInMs)
            ? Math.max(1_000, Math.min(300_000, Number(message.expiresInMs)))
            : 300_000
          renewal = window.setTimeout(
            () => {
              if (stopped || socket !== connection) return
              retire(connection)
              void open()
            },
            Math.max(500, expiresInMs - 1_000 - Math.random() * 500),
          )
          input.onStatus('connected')
        }
        if (message.type === 'presence') {
          members.clear()
          for (const member of message.members ?? []) members.set(member.connectionId, member)
        }
        if (message.type === 'presence_update' && message.member) {
          members.set(message.member.connectionId, message.member)
          input.onMessage({ type: 'presence', members: [...members.values()] })
          return
        }
        input.onMessage(message)
      }
      connection.onclose = () => {
        if (stopped || socket !== connection) return
        retire(connection)
        input.onStatus('disconnected')
        schedule()
      }
      connection.onerror = () => {
        if (stopped || socket !== connection) return
        retire(connection)
        input.onStatus('disconnected')
        schedule()
      }
    } catch {
      if (!stopped) {
        input.onStatus('disconnected')
        schedule()
      }
    } finally {
      window.clearTimeout(timeout)
      if (pending === controller) pending = undefined
    }
  }

  void open()
  return {
    broadcast(event, data) {
      return send({ type: 'broadcast', event, data })
    },
    presence(data) {
      return send({ type: 'presence', data })
    },
    close() {
      stopped = true
      window.clearTimeout(timer)
      pending?.abort()
      retire(socket)
      input.onStatus('closed')
    },
  }
}

export function openRealtimeSocket(token: string, ticket: JoinTicket): SessionSocket {
  const selfId = ticket.peerId
  const role = ticket.role ?? (ticket.permission === 'view' ? 'viewer' : 'leaf')
  const peers = new Map<string, PeerView>()
  let epoch = ticket.epoch ?? 1
  let welcomeSent = false
  let closed = false
  let hostPresent = false
  let hostGrace: number | undefined
  let expiry: number | undefined
  let heartbeat: number | undefined

  const socket: SessionSocket = {
    readyState: 0,
    onmessage: null,
    onclose: null,
    onerror: null,
    send() {},
    close() {},
  }

  function emit(message: Wire) {
    socket.onmessage?.({ data: JSON.stringify(message) })
  }

  function presenceOn() {
    connection?.presence({ peerId: selfId, name: ticket.name ?? (role === 'host' ? 'Host' : 'Guest') })
  }

  function tree() {
    const others = [...peers.values()]
    const host = others.find((peer) => peer.role === 'host')
    emit({
      t: 'tree',
      epoch,
      role,
      selfId,
      parent: role === 'host' ? null : host?.peerId ?? null,
      children: role === 'host' ? others.map((peer) => peer.peerId) : [],
      peers: others,
    })
  }

  function setPeers(members: NonNullable<RealtimeMessage['members']>) {
    const next = new Map<string, PeerView>()
    for (const member of members) {
      const [peerRole, peerId] = String(member.userId ?? '').split(':')
      if (!peerId || peerId === selfId) continue
      const data = member.data ?? {}
      next.set(peerId, {
        peerId,
        name: String(data.name ?? peers.get(peerId)?.name ?? (peerRole === 'host' ? 'Host' : 'Guest')),
        role: peerRole || 'leaf',
      })
    }
    for (const peerId of peers.keys()) {
      if (!next.has(peerId)) emit({ t: 'peer-leave', peer: peerId })
    }
    for (const peer of next.values()) {
      if (!peers.has(peer.peerId)) emit({ t: 'peer-join', peer })
    }
    peers.clear()
    for (const [peerId, peer] of next) peers.set(peerId, peer)
    const host = [...next.values()].some((peer) => peer.role === 'host')
    if (role !== 'host') {
      if (host && !hostPresent) {
        hostPresent = true
        window.clearTimeout(hostGrace)
        hostGrace = undefined
        emit({ t: 'host-back' })
      }
      if (!host && hostPresent) {
        hostPresent = false
        emit({ t: 'host-away', graceMs: HOST_GRACE })
        // No host, no data: the room ends when the grace runs out.
        hostGrace = window.setTimeout(
          () => emit({ t: 'session-end', reason: 'host-left' }),
          HOST_GRACE,
        )
      }
    }
    tree()
  }

  function onBroadcast(message: RealtimeMessage) {
    // Server events carry no peer id; peer events use `role:peerId`.
    const raw = String(message.userId ?? 'server')
    const split = raw.indexOf(':')
    const senderRole = split < 0 ? 'server' : raw.slice(0, split)
    const senderId = split < 0 ? 'server' : raw.slice(split + 1)
    if (senderId === selfId) return
    const data = (message.data ?? {}) as Wire
    if (data.to && data.to !== selfId) return
    switch (message.event) {
      case 'session-end':
        emit({ t: 'session-end', reason: String(data.reason ?? 'host') })
        return
      case 'signal':
        emit({ t: 'signal', from: senderId, data: data.data })
        return
      case 'relay':
        emit({ t: 'relay', from: senderId, data: data.data })
        return
      case 'op':
        // Only the host seat may change the scene. The ticket route issues
        // the `host:` prefix, so a guest cannot forge it.
        if (senderRole !== 'host') return
        emit({ t: 'op', ...data, from: senderId })
        return
      case 'intent':
        if (role !== 'host') return
        emit({ t: 'intent', from: senderId, ops: data.ops })
        return
      case 'resync':
        if (role !== 'host') return
        emit({ t: 'resync', from: senderId })
        return
      case 'cur':
        emit({
          t: 'cur',
          from: senderId,
          name: peers.get(senderId)?.name ?? 'Guest',
          x: data.x,
          y: data.y,
          tool: data.tool,
        })
        return
      default:
        return
    }
  }

  let connection: Connection | null = null
  connection = connectRealtime({
    ticketUrl: `/api/sessions/${encodeURIComponent(token)}/ticket`,
    ticketBody: () => ({ peerId: selfId, peerToken: ticket.ticket }),
    onStatus(status) {
      if (closed) return
      if (status === 'connected') {
        socket.readyState = WebSocket.OPEN
        presenceOn()
        if (!welcomeSent) {
          welcomeSent = true
          emit({
            t: 'welcome',
            selfId,
            role,
            epoch,
            permission: ticket.permission,
            sceneId: ticket.sceneId,
            expiresAt: ticket.expiresAt,
            seq: ticket.seq,
            snapshot: ticket.snapshot,
            peers: [],
          })
          if (ticket.expiresAt) {
            expiry = window.setTimeout(
              () => emit({ t: 'session-end', reason: 'expired' }),
              Math.max(0, ticket.expiresAt - Date.now()),
            )
          }
        }
        tree()
      }
      if (status === 'unauthorized') {
        socket.readyState = WebSocket.CLOSED
        socket.onclose?.()
      }
      if (status === 'closed') socket.readyState = WebSocket.CLOSED
    },
    onMessage(message) {
      if (closed) return
      if (message.type === 'presence') {
        setPeers(message.members ?? [])
        return
      }
      if (message.type === 'broadcast') onBroadcast(message)
    },
  })

  heartbeat = window.setInterval(() => {
    void fetch(`/api/sessions/${encodeURIComponent(token)}/heartbeat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ peerId: selfId, peerToken: ticket.ticket }),
      keepalive: true,
    })
      .then((response) => {
        if (response.status === 410) emit({ t: 'session-end', reason: 'expired' })
      })
      .catch(() => undefined)
  }, HEARTBEAT_MS)

  socket.send = (data: string) => {
    if (closed || socket.readyState !== WebSocket.OPEN || !connection) return
    let message: Wire
    try {
      message = JSON.parse(data) as Wire
    } catch {
      return
    }
    switch (message.t) {
      case 'relay':
        connection.broadcast('relay', { to: message.to, data: message.data })
        return
      case 'signal':
        connection.broadcast('signal', { to: message.to, data: message.data })
        return
      case 'op':
        connection.broadcast('op', {
          seq: message.seq,
          epoch: message.epoch,
          opId: message.opId,
          full: message.full,
          ops: message.ops,
        })
        return
      case 'intent':
        connection.broadcast('intent', { ops: message.ops })
        return
      case 'resync':
        connection.broadcast('resync', {})
        return
      case 'cur':
        connection.broadcast('cur', { x: message.x, y: message.y, tool: message.tool })
        return
      case 'leave':
        socket.close?.(1000, 'left')
        return
      default:
        return
    }
  }

  socket.close = (code?: number, reason?: string) => {
    void code
    void reason
    if (closed) return
    closed = true
    socket.readyState = WebSocket.CLOSED
    window.clearTimeout(hostGrace)
    window.clearTimeout(expiry)
    window.clearInterval(heartbeat)
    connection?.close()
    socket.onclose = null
  }

  return socket
}
