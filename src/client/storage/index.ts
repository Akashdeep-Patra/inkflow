import { createContext, useContext } from 'react'
import type { StorageProvider } from './types'
import { IndexedDbStorage } from './indexedDb'

/**
 * Data lives in IndexedDB. To move data, use Create backup (one ZIP file)
 * and Restore backup. There is no live folder mode.
 */
export async function createStorage(): Promise<StorageProvider> {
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
