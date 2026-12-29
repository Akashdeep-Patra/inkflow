import type { SceneContent } from '../../shared/types'
import { hostKeyFor } from './hostKeyStore'
import { makeKeyPair, publicKeyText, randomId, signText, type KeyPairJwk } from './keys'

/** A refused or finished session. status 410 means it is over for good. */
export class SessionRefused extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export type LiveSession = {
  token: string
  permission: 'view' | 'edit'
  expiresAt: number
  keyPair: KeyPairJwk
  url: string
  shareBaseUrl: string
  tunnel: { status: string; provider: string | null; publicUrl: string | null } | null
}

export type LiveInvite = {
  name: string
  seat: string
  createdAt: number
}

export type JoinTicket = {
  ticket: string
  peerId: string
  exp: number
  permission: 'view' | 'edit'
  sceneId: string
  expiresAt: number
  epoch: number
  seq: number
  snapshot: SceneContent | null
  name: string
  keyPair: KeyPairJwk
}

/** The parts of a WebSocket the session state machine uses. */
export type SessionSocket = {
  readyState: number
  send: (data: string) => void
  close: (code?: number, reason?: string) => void
  onmessage: ((event: { data: string }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
}

const jsonHeaders = { 'content-type': 'application/json' }

async function readError(response: Response): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: string } | null
  return data?.error || `Request failed (${response.status}).`
}

export async function startLiveSession(input: {
  sceneId: string
  workspaceId: string
  permission: 'view' | 'edit'
  content: SceneContent
  ttlMinutes?: number
}): Promise<LiveSession> {
  const keyPair = await hostKeyFor(input.workspaceId)
  const response = await fetch('/api/sessions', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      sceneId: input.sceneId,
      permission: input.permission,
      hostPublicKey: keyPair.publicKey,
      content: input.content,
      ttlMinutes: input.ttlMinutes ?? 60,
    }),
  })
  if (!response.ok) throw new SessionRefused(await readError(response), response.status)
  const data = (await response.json()) as {
    token: string
    session: { permission: 'view' | 'edit'; expiresAt: number }
    shareBaseUrl?: string
    tunnel?: { status: string; provider: string | null; publicUrl: string | null } | null
  }
  const shareBaseUrl = (data.shareBaseUrl || location.origin).replace(/\/+$/, '')
  rememberShareBase(data.token, shareBaseUrl)
  return {
    token: data.token,
    permission: data.session.permission,
    expiresAt: data.session.expiresAt,
    keyPair,
    url: `${shareBaseUrl}/s/${data.token}`,
    shareBaseUrl,
    tunnel: data.tunnel ?? null,
  }
}

/** Guest join. The key is made in memory, so nothing survives the tab. */
export async function joinLiveSession(
  token: string,
  name: string,
  existing?: KeyPairJwk,
  extra?: { seat?: string; claimId?: string },
): Promise<JoinTicket> {
  // The host reuses its saved key so the session object knows it; a guest
  // makes a throwaway key that dies with the tab.
  const keyPair = existing ?? (await makeKeyPair())
  const peerId = peerIdFor(token)
  const response = await fetch(`/api/sessions/${encodeURIComponent(token)}/join`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      pubkey: publicKeyText(keyPair.publicKey),
      name,
      peerId,
      seatToken: extra?.seat,
      claimId: extra?.claimId,
    }),
  })
  if (!response.ok) throw new SessionRefused(await readError(response), response.status)
  const data = (await response.json()) as Omit<JoinTicket, 'keyPair'>
  sessionStorage.setItem(peerKey(token), data.peerId)
  return { ...data, keyPair }
}

/** The link a named guest opens. The seat token is the invite. */
export function inviteUrl(token: string, seat: string): string {
  return `${shareBaseFor(token)}/l/${token}?k=${encodeURIComponent(seat)}`
}

// The share base is the tunnel URL when the host machine is the server.
function shareBaseKey(token: string): string {
  return `inkflow.collab.base.${token}`
}

export function rememberShareBase(token: string, baseUrl: string): void {
  try {
    sessionStorage.setItem(shareBaseKey(token), baseUrl.replace(/\/+$/, ''))
  } catch {
    /* storage can be off */
  }
}

export function shareBaseFor(token: string): string {
  try {
    const saved = sessionStorage.getItem(shareBaseKey(token))
    if (saved) return saved.replace(/\/+$/, '')
  } catch {
    /* storage can be off */
  }
  return typeof location !== 'undefined' ? location.origin : ''
}

/**
 * One browser per invite. The claim id rests in localStorage, so the same
 * browser may reload or reopen the link, and another browser may not.
 */
export function claimFor(seat: string): string {
  const key = `inkflow.collab.claim.${seat}`
  try {
    const saved = localStorage.getItem(key)
    if (saved) return saved
    const fresh = randomId(16)
    localStorage.setItem(key, fresh)
    return fresh
  } catch {
    return randomId(16)
  }
}

/** Ask the session for a new named invite; only the host can. */
export async function createInvite(
  token: string,
  keyPair: KeyPairJwk,
  name: string,
): Promise<LiveInvite> {
  const data = JSON.stringify({ name: name.trim().slice(0, 40) || 'Guest', nonce: randomId(16) })
  const sig = await signText(keyPair, data)
  const response = await fetch(`/api/sessions/${encodeURIComponent(token)}/link-create`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ data, sig }),
  })
  if (!response.ok) throw new SessionRefused(await readError(response), response.status)
  const out = (await response.json()) as { seatToken: string; name: string }
  const invite: LiveInvite = { name: out.name, seat: out.seatToken, createdAt: Date.now() }
  saveInvites(token, [...invitesFor(token).filter((row) => row.seat !== invite.seat), invite])
  return invite
}

export async function revokeInvite(
  token: string,
  keyPair: KeyPairJwk,
  seat: string,
): Promise<void> {
  const data = JSON.stringify({ seatToken: seat, nonce: randomId(16) })
  const sig = await signText(keyPair, data)
  const response = await fetch(`/api/sessions/${encodeURIComponent(token)}/link-revoke`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ data, sig }),
  })
  if (!response.ok) throw new SessionRefused(await readError(response), response.status)
  saveInvites(token, invitesFor(token).filter((row) => row.seat !== seat))
}

// The host keeps its invite list in this browser: the tokens are only here.
function invitesKey(token: string): string {
  return `inkflow.collab.invites.${token}`
}

export function invitesFor(token: string): LiveInvite[] {
  try {
    const raw = localStorage.getItem(invitesKey(token))
    const list = raw ? (JSON.parse(raw) as LiveInvite[]) : []
    return Array.isArray(list)
      ? list.filter((row) => typeof row?.seat === 'string' && typeof row?.name === 'string')
      : []
  } catch {
    return []
  }
}

export function saveInvites(token: string, list: LiveInvite[]): void {
  try {
    localStorage.setItem(invitesKey(token), JSON.stringify(list))
  } catch {
    /* storage can be off */
  }
}

/**
 * A guest asks for the host seat. The object checks the signature and that
 * the host is away, then trusts this key for the rest of the session.
 */
export async function requestHandover(
  token: string,
  peerId: string,
  keyPair: KeyPairJwk,
): Promise<void> {
  const nonce = randomId(24)
  const sig = await signText(keyPair, nonce)
  const response = await fetch(`/api/sessions/${encodeURIComponent(token)}/handover`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ peerId, pubkey: publicKeyText(keyPair.publicKey), nonce, sig }),
  })
  if (!response.ok) throw new SessionRefused(await readError(response), response.status)
}

/** A guest that took the host seat keeps its key across a reload. */
function sessionKeyName(token: string): string {
  return `inkflow.collab.key.${token}`
}

export function saveSessionKey(token: string, keyPair: KeyPairJwk): void {
  try {
    sessionStorage.setItem(sessionKeyName(token), JSON.stringify(keyPair))
  } catch {
    /* storage can be off */
  }
}

export function savedSessionKey(token: string): KeyPairJwk | null {
  try {
    const raw = sessionStorage.getItem(sessionKeyName(token))
    if (!raw) return null
    const key = JSON.parse(raw) as KeyPairJwk
    return key?.publicKey && key?.privateKey ? key : null
  } catch {
    return null
  }
}

export async function endLiveSession(token: string, keyPair: KeyPairJwk, reason = 'host'): Promise<void> {
  const nonce = randomId(24)
  const sig = await signText(keyPair, nonce)
  await fetch(`/api/sessions/${encodeURIComponent(token)}/end`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ nonce, sig, reason }),
  }).catch(() => undefined)
}

export async function pushSnapshot(
  token: string,
  seq: number,
  content: SceneContent,
  keyPair: KeyPairJwk,
): Promise<boolean> {
  const data = JSON.stringify({ seq, content })
  if (data.length > 3.8 * 1024 * 1024) return false
  const sig = await signText(keyPair, data)
  const response = await fetch(`/api/sessions/${encodeURIComponent(token)}/snapshot`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ data, sig }),
  })
  return response.ok
}

export type SessionInfo = {
  live: boolean
  permission: 'view' | 'edit'
  sceneId: string
  expiresAt: number
  peers: number
}

/** Whether a link still has a live session, without joining it. */
export async function sessionInfo(token: string): Promise<SessionInfo> {
  const response = await fetch(`/api/sessions/${encodeURIComponent(token)}`)
  if (!response.ok) throw new SessionRefused(await readError(response), response.status)
  return (await response.json()) as SessionInfo
}

// sessionStorage is per tab, so only the tab that started a session resumes it.
function hostKeyName(sceneId: string): string {
  return `inkflow.collab.host.${sceneId}`
}

export function rememberHostSession(sceneId: string, token: string): void {
  try {
    sessionStorage.setItem(hostKeyName(sceneId), token)
  } catch {
    /* storage can be off */
  }
}

export function hostSessionFor(sceneId: string): string | null {
  try {
    return sessionStorage.getItem(hostKeyName(sceneId))
  } catch {
    return null
  }
}

export function forgetHostSession(sceneId: string): void {
  try {
    sessionStorage.removeItem(hostKeyName(sceneId))
  } catch {
    /* storage can be off */
  }
}

export function openSessionSocket(
  token: string,
  ticket: JoinTicket,
  publicKeyTextValue: string,
): SessionSocket {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  const query = new URLSearchParams({
    ticket: ticket.ticket,
    peer: ticket.peerId,
    pubkey: publicKeyTextValue,
  })
  const ws = new WebSocket(
    `${scheme}://${location.host}/api/sessions/${encodeURIComponent(token)}/socket?${query}`,
  )
  const socket: SessionSocket = {
    get readyState() {
      return ws.readyState
    },
    send: (data) => ws.send(data),
    close: (code, reason) => ws.close(code, reason),
    onmessage: null,
    onclose: null,
    onerror: null,
  }
  ws.onmessage = (event) => socket.onmessage?.({ data: String(event.data) })
  ws.onclose = () => socket.onclose?.()
  ws.onerror = () => socket.onerror?.()
  return socket
}

function peerKey(token: string): string {
  return `inkflow.collab.peer.${token}`
}

function peerIdFor(token: string): string | undefined {
  return sessionStorage.getItem(peerKey(token)) ?? undefined
}
