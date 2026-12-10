import { createContext, useContext } from 'react'
import type { StorageProvider } from './types'
import { IndexedDbStorage } from './indexedDb'
import { FileSystemStorage, getSavedHandle } from './fileSystem'

export async function createStorage(): Promise<StorageProvider> {
  // Level 1: saved directory handle (user previously picked a folder).
  const handle = await getSavedHandle()
  if (handle) {
    try {
      let perm = await (handle as any).queryPermission({ mode: 'readwrite' })
      if (perm !== 'granted') perm = await (handle as any).requestPermission({ mode: 'readwrite' })
      if (perm === 'granted') {
        const fs = new FileSystemStorage(handle)
        await fs.init()
        try { await fs.loadIndex() } catch { throw new Error('bad folder') }
        return fs
      }
    } catch {}
  }
  // Level 2: IndexedDB (always available in modern browsers).
  try {
    const idb = new IndexedDbStorage()
    await idb.init()
    return idb
  } catch {}
  // Level 3: in-memory fallback (session only).
  const mem = new IndexedDbStorage()
  try { await mem.init() } catch {}
  return mem
}

export const StorageContext = createContext<StorageProvider | null>(null)
export function useStorage(): StorageProvider {
  const s = useContext(StorageContext)
  if (!s) throw new Error('StorageProvider not available')
  return s
}