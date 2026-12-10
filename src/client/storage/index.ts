import { createContext, useContext } from 'react'
import type { StorageProvider } from './types'
import { IndexedDbStorage } from './indexedDb'
import { FileSystemStorage, getSavedHandle } from './fileSystem'

export async function createStorage(): Promise<StorageProvider> {
  const handle = await getSavedHandle()
  if (handle) {
    try {
      // verify permission
      const perm = await (handle as any).queryPermission({ mode: 'readwrite' })
      if (perm === 'granted') {
        const fs = new FileSystemStorage(handle)
        await fs.init()
        return fs
      }
    } catch {}
  }
  const idb = new IndexedDbStorage()
  await idb.init()
  return idb
}

export const StorageContext = createContext<StorageProvider | null>(null)
export function useStorage(): StorageProvider {
  const s = useContext(StorageContext)
  if (!s) throw new Error('StorageProvider not available')
  return s
}