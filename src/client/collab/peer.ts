/**
 * One WebRTC link between two browsers. The parent always makes the offer;
 * the child answers. Signalling goes through the session object.
 */

type Signal =
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'candidate'; candidate: RTCIceCandidateInit }

export type PeerLink = {
  peerId: string
  send: (data: unknown) => boolean
  handleSignal: (data: unknown) => Promise<void>
  close: () => void
  isOpen: () => boolean
}

const ICE: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
}

export function createPeerLink(opts: {
  peerId: string
  initiator: boolean
  sendSignal: (to: string, data: unknown) => void
  onMessage: (data: unknown) => void
  onOpen?: () => void
  onClose?: () => void
}): PeerLink {
  const pc = new RTCPeerConnection(ICE)
  let channel: RTCDataChannel | null = null
  let closed = false
  let remoteSet = false
  const pending: RTCIceCandidateInit[] = []

  function attach(next: RTCDataChannel) {
    channel = next
    next.onopen = () => opts.onOpen?.()
    next.onclose = () => opts.onClose?.()
    next.onmessage = (event) => {
      try {
        opts.onMessage(JSON.parse(String(event.data)))
      } catch {
        /* ignore a malformed frame */
      }
    }
  }

  pc.onicecandidate = (event) => {
    if (event.candidate) opts.sendSignal(opts.peerId, { type: 'candidate', candidate: event.candidate.toJSON() })
  }
  pc.ondatachannel = (event) => attach(event.channel)
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
      opts.onClose?.()
    }
  }

  async function offer() {
    const data = pc.createDataChannel('inkflow', { ordered: true })
    attach(data)
    const local = await pc.createOffer()
    await pc.setLocalDescription(local)
    opts.sendSignal(opts.peerId, { type: 'offer', sdp: pc.localDescription?.sdp ?? '' })
  }

  if (opts.initiator) void offer()

  return {
    peerId: opts.peerId,
    send(data) {
      if (channel?.readyState !== 'open') return false
      channel.send(JSON.stringify(data))
      return true
    },
    async handleSignal(data) {
      if (closed) return
      const signal = data as Signal
      if (signal.type === 'offer') {
        await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp })
        remoteSet = true
        for (const candidate of pending.splice(0)) await pc.addIceCandidate(candidate).catch(() => undefined)
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        opts.sendSignal(opts.peerId, { type: 'answer', sdp: pc.localDescription?.sdp ?? '' })
        return
      }
      if (signal.type === 'answer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp })
        remoteSet = true
        for (const candidate of pending.splice(0)) await pc.addIceCandidate(candidate).catch(() => undefined)
        return
      }
      if (signal.type === 'candidate') {
        if (!remoteSet) pending.push(signal.candidate)
        else await pc.addIceCandidate(signal.candidate).catch(() => undefined)
      }
    },
    close() {
      closed = true
      try {
        channel?.close()
      } catch {
        /* already closed */
      }
      pc.close()
    },
    isOpen() {
      return channel?.readyState === 'open'
    },
  }
}
