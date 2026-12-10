type Task = 'hash' | 'stringify' | 'parse'

self.onmessage = async (e: MessageEvent) => {
  const { id, task, payload } = e.data as { id: number; task: Task; payload: any }
  try {
    let result: any
    if (task === 'hash') {
      const data = new TextEncoder().encode(payload as string)
      const buf = await crypto.subtle.digest('SHA-256', data)
      result = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
    } else if (task === 'stringify') {
      result = JSON.stringify(payload)
    } else if (task === 'parse') {
      result = JSON.parse(payload as string)
    } else {
      throw new Error('Unknown task: ' + task)
    }
    ;(self as any).postMessage({ id, result })
  } catch (err) {
    ;(self as any).postMessage({ id, error: (err as Error).message })
  }
}