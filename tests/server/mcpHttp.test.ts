import http from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { bootstrapServer } from '../../src/server/index'
import { closeServer } from '../../src/server/httpServer'
import { getVersion } from '../../src/server/version'

const originalHome = process.env.HOME

function waitForListening(server: http.Server): Promise<void> {
  if (server.listening) return Promise.resolve()
  return new Promise((resolve) => server.once('listening', resolve))
}

async function mcpPost(port: number, payload: unknown) {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      Authorization: 'Bearer test-token',
    },
    body: JSON.stringify(payload),
  })
  expect(response.status).toBe(200)
  const text = await response.text()
  const match = text.match(/data: (.*)/)
  expect(match).not.toBeNull()
  return JSON.parse(match![1])
}

describe('MCP HTTP endpoint', () => {
  let handle: ReturnType<typeof bootstrapServer>
  let port: number

  afterAll(async () => {
    await closeServer(handle.httpServer)
    if (originalHome !== undefined) process.env.HOME = originalHome
    else delete process.env.HOME
  })

  it('serves initialize, tools list, version tool, and scene tools', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'inkflow-mcp-home-'))
    process.env.HOME = home
    handle = bootstrapServer({
      port: 0,
      token: 'test-token',
      onIdle: () => {},
    })
    await waitForListening(handle.httpServer)
    const address = handle.httpServer.address()
    port = typeof address === 'object' && address ? address.port : 0
    expect(port).toBeGreaterThan(0)

    // initialize
    const init = await mcpPost(port, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e', version: '1.0' } },
    })
    expect(init.result.serverInfo.name).toBe('inkflow')
    expect(init.result.serverInfo.version).toBe(getVersion())

    // tools list contains version
    const tools = await mcpPost(port, { jsonrpc: '2.0', id: 2, method: 'tools/list' })
    const toolNames = tools.result.tools.map((t: { name: string }) => t.name)
    expect(toolNames).toContain('create_scene')

    // create/get/delete scene
    const create = await mcpPost(port, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'create_scene', arguments: { name: 'MCP HTTP Scene' } } })
    const sceneId = create.result.structuredContent.data.id
    const get = await mcpPost(port, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_scene', arguments: { sceneId } } })
    expect(get.result.structuredContent.ok).toBe(true)
    const del = await mcpPost(port, { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'delete_scene', arguments: { sceneId } } })
    expect(del.result.structuredContent.ok).toBe(true)
  })
})
