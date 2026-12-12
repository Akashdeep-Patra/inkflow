import { makeKeyPair, type KeyPairJwk } from './keys'

/**
 * The host key lives in the browser's IndexedDB, one per workspace. It is
 * what makes the browser the host of its own sessions, with no account.
 */

const DB_NAME = 'inkflow'
const DB_VERSION = 2
const STORE = 'collab'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('index')) db.createObjectStore('index')
      if (!db.objectStoreNames.contains('scenes')) db.createObjectStore('scenes', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('comments')) db.createObjectStore('comments', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('library')) db.createObjectStore('library', { keyPath: 'id' })
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function read<T>(key: string): Promise<T | null> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
    request.onsuccess = () => resolve((request.result as T) ?? null)
    request.onerror = () => reject(request.error)
  })
}

async function write(key: string, value: unknown): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readwrite').objectStore(STORE).put(value, key)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
}

export async function hostKeyFor(workspaceId: string): Promise<KeyPairJwk> {
  const key = `host:${workspaceId}`
  const load = async () => {
    const existing = await read<KeyPairJwk>(key)
    if (existing?.publicKey && existing.privateKey) return existing
    const pair = await makeKeyPair()
    await write(key, pair)
    // Two tabs can reach this line together. The first write wins: read it
    // back so both tabs end up with the same key.
    return (await read<KeyPairJwk>(key)) ?? pair
  }
  // Web Locks serialise the read-check-write across tabs where it exists.
  const locks = (navigator as Navigator & { locks?: LockManager }).locks
  return locks?.request ? locks.request(`inkflow.host-key.${workspaceId}`, load) : load()
}
