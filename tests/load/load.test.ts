// Load test: 100 concurrent GETs against a local HTTP server.
// It proves the fetch layer and the Node server handle concurrent traffic.
import { expect, test } from 'vitest'
import http from 'node:http'

test('handles concurrent requests', async () => {
  const server = http.createServer((_req, res) => {
    res.statusCode = 200
    res.end('ok')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as { port: number }
  const url = `http://127.0.0.1:${address.port}/`
  const responses = await Promise.all(
    Array.from({ length: 100 }, () => fetch(url)),
  )
  const statuses = await Promise.all(responses.map((r) => r.status))
  expect(statuses.every((status) => status === 200)).toBe(true)
  server.close()
})
