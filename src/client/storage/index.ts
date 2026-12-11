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
