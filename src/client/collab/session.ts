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
  }
  return {
    token: data.token,
    permission: data.session.permission,
    expiresAt: data.session.expiresAt,
    keyPair,
    url: `${location.origin}/s/${data.token}`,
  }
}

/** Guest join. The key is made in memory, so nothing survives the tab. */
export async function joinLiveSession(
  token: string,
  name: string,
  existing?: KeyPairJwk,
): Promise<JoinTicket> {
  // The host reuses its saved key so the session object knows it; a guest
  // makes a throwaway key that dies with the tab.
  const keyPair = existing ?? (await makeKeyPair())
  const peerId = peerIdFor(token)
  const response = await fetch(`/api/sessions/${encodeURIComponent(token)}/join`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ pubkey: publicKeyText(keyPair.publicKey), name, peerId }),
  })
  if (!response.ok) throw new SessionRefused(await readError(response), response.status)
  const data = (await response.json()) as Omit<JoinTicket, 'keyPair'>
  sessionStorage.setItem(peerKey(token), data.peerId)
  return { ...data, keyPair }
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
  ticket: string,
  peerId: string,
  publicKeyTextValue: string,
): WebSocket {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  const query = new URLSearchParams({ ticket, peer: peerId, pubkey: publicKeyTextValue })
  return new WebSocket(`${scheme}://${location.host}/api/sessions/${encodeURIComponent(token)}/socket?${query}`)
}

function peerKey(token: string): string {
  return `inkflow.collab.peer.${token}`
}

function peerIdFor(token: string): string | undefined {
  return sessionStorage.getItem(peerKey(token)) ?? undefined
}
