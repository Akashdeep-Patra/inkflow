/**
 * Keys for a live session. The host keeps one ECDSA key per workspace in
 * IndexedDB; a guest makes a throwaway key in memory. The key is how the
 * session object tells the host apart from a guest, with no account.
 */

export type KeyPairJwk = { publicKey: JsonWebKey; privateKey: JsonWebKey }

const ALG = { name: 'ECDSA', namedCurve: 'P-256' } as const

export async function makeKeyPair(): Promise<KeyPairJwk> {
  const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify'])
  return {
    publicKey: await crypto.subtle.exportKey('jwk', pair.publicKey),
    privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey),
  }
}

/** Stable text for a public key, so both sides hash the same bytes. */
export function publicKeyText(key: JsonWebKey): string {
  return JSON.stringify({ crv: key.crv, kty: key.kty, x: key.x, y: key.y })
}

export async function signText(keyPair: KeyPairJwk, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'jwk',
    keyPair.privateKey,
    ALG,
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(text),
  )
  return bytesToBase64Url(new Uint8Array(signature))
}

export async function verifyText(
  publicKey: JsonWebKey,
  text: string,
  signature: string,
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('jwk', publicKey, ALG, false, ['verify'])
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      base64UrlToBytes(signature),
      new TextEncoder().encode(text),
    )
  } catch {
    return false
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function randomId(bytes = 16): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes))
  return [...data].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}
