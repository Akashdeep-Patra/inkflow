let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>()

function getWorker(): Worker | null {
  if (worker) return worker
  try {
    worker = new Worker(new URL('./heavy.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent) => {
      const { id, result, error } = e.data
      const p = pending.get(id)
      if (!p) return
      pending.delete(id)
      if (error) p.reject(new Error(error))
      else p.resolve(result)
    }
    worker.onerror = () => {
      for (const p of pending.values()) p.reject(new Error('Worker failed'))
      pending.clear()
      worker = null
    }
    return worker
  } catch {
    return null
  }
}

export async function runWorker<T = any>(task: 'hash' | 'stringify' | 'parse', payload: any): Promise<T> {
  const w = getWorker()
  if (!w) {
    // Fallback to main thread.
    if (task === 'hash') {
      const data = new TextEncoder().encode(payload as string)
      const buf = await crypto.subtle.digest('SHA-256', data)
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('') as any
    }
    if (task === 'stringify') return JSON.stringify(payload) as any
    if (task === 'parse') return JSON.parse(payload) as any
    throw new Error('Unknown task')
  }
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    w.postMessage({ id, task, payload })
  })
}