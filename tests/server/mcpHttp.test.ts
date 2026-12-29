import http from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { bootstrapServer } from '../../src/server/index'
import { closeServer } from '../../src/server/httpServer'
import { getVersion } from '../../src/server/version'

const originalHome = process.env.HOME
const originalNoInstance = process.env.INKFLOW_NO_INSTANCE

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

function callTool(port: number, name: string, args: Record<string, unknown> = {}) {
  return mcpPost(port, {
    jsonrpc: '2.0',
    id: Math.floor(Math.random() * 1_000_000),
    method: 'tools/call',
    params: { name, arguments: args },
  })
}

describe('MCP HTTP endpoint', () => {
  let handle: ReturnType<typeof bootstrapServer>
  let port: number
  let ws: WebSocket | null = null

  afterAll(async () => {
    ws?.close()
    await closeServer(handle.httpServer)
    if (originalHome !== undefined) process.env.HOME = originalHome
    else delete process.env.HOME
    if (originalNoInstance !== undefined) process.env.INKFLOW_NO_INSTANCE = originalNoInstance
    else delete process.env.INKFLOW_NO_INSTANCE
  })

  it('serves initialize, tools list, and reports no browser before the app connects', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'inkflow-mcp-home-'))
    process.env.HOME = home
    process.env.INKFLOW_NO_INSTANCE = '1'
    handle = bootstrapServer({
      port: 0,
      token: 'test-token',
      onIdle: () => {},
    })
    await waitForListening(handle.httpServer)
    const address = handle.httpServer.address()
    port = typeof address === 'object' && address ? address.port : 0
    expect(port).toBeGreaterThan(0)

    const init = await mcpPost(port, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e', version: '1.0' } },
    })
    expect(init.result.serverInfo.name).toBe('inkflow')
    expect(init.result.serverInfo.version).toBe(getVersion())

    const tools = await mcpPost(port, { jsonrpc: '2.0', id: 2, method: 'tools/list' })
    const toolNames = tools.result.tools.map((t: { name: string }) => t.name)
    expect(toolNames).toContain('version')
    expect(toolNames).toContain('get_editor_state')
    expect(toolNames).toContain('align_elements')
    expect(toolNames).toContain('start_live_session')
    expect(toolNames).toContain('get_share_tunnel')
    expect(toolNames).toContain('start_share_tunnel')
    expect(toolNames).toContain('stop_share_tunnel')
    expect(toolNames).toContain('export_scene')
    expect(toolNames).not.toContain('create_node')

    const version = await callTool(port, 'version')
    expect(version.result.structuredContent.data.version).toBe(getVersion())

    const status = await callTool(port, 'app_status')
    expect(status.result.structuredContent.data.connected).toBe(false)

    const noBrowser = await callTool(port, 'create_scene', { name: 'MCP HTTP Scene' })
    expect(noBrowser.result.isError).toBe(true)
    expect(noBrowser.result.content[0].text).toMatch(/Open Inkflow in a browser tab first/)
  })

  it('forwards MCP tool calls to a connected browser tab and switches to editor routing', async () => {
    const received: Array<{ command: string; args: Record<string, unknown> }> = []
    ws = new WebSocket(`ws://127.0.0.1:${port}/api/agent`, { origin: `http://127.0.0.1:${port}` })
    await new Promise<void>((resolve, reject) => {
      ws!.once('open', () => resolve())
      ws!.once('error', reject)
    })
    ws.send(JSON.stringify({ type: 'hello', view: 'dashboard', sceneId: null }))
    ws.on('message', (raw) => {
      const message = JSON.parse(raw.toString()) as { type?: string; id?: string; command?: string; args?: Record<string, unknown> }
      if (message.type !== 'request' || !message.id || !message.command) return
      const args = message.args ?? {}
      received.push({ command: message.command, args })
      let data: unknown = { ok: true }
      if (message.command === 'create_scene') {
        data = { scene: { id: 'browser-scene-1', title: args.name ?? args.title, content: { elements: [], appState: {} } } }
      } else if (message.command === 'get_scene') {
        data = { scene: { id: args.sceneId, title: 'MCP HTTP Scene', content: { elements: [], appState: {} } } }
      } else if (message.command === 'delete_scene') {
        data = { ok: true, sceneId: args.sceneId }
      } else if (message.command === 'get_editor_state') {
        data = { sceneId: 'browser-scene-1', elements: [], selected: [] }
      } else if (message.command === 'add_element') {
        data = { id: 'el-1', element: { id: 'el-1', type: args.type, x: args.x, y: args.y } }
      }
      ws!.send(JSON.stringify({ type: 'response', id: message.id, ok: true, data }))
    })

    const create = await callTool(port, 'create_scene', { name: 'MCP HTTP Scene' })
    expect(create.result.isError).toBeFalsy()
    expect(create.result.structuredContent.data.scene.id).toBe('browser-scene-1')
    expect(received.at(-1)).toEqual({ command: 'create_scene', args: { name: 'MCP HTTP Scene' } })

    const get = await callTool(port, 'get_scene', { sceneId: 'browser-scene-1' })
    expect(get.result.structuredContent.ok).toBe(true)
    expect(get.result.structuredContent.data.scene.id).toBe('browser-scene-1')

    // Open the scene in the editor tab; editor-only tools must route there.
    ws.send(JSON.stringify({ type: 'view', view: 'editor', sceneId: 'browser-scene-1' }))
    await new Promise((resolve) => setTimeout(resolve, 30))
    const status = await callTool(port, 'app_status')
    expect(status.result.structuredContent.data.editorOpen).toBe(true)

    const state = await callTool(port, 'get_editor_state')
    expect(state.result.structuredContent.data.sceneId).toBe('browser-scene-1')

    const added = await callTool(port, 'add_element', { type: 'rectangle', x: 12, y: 34, width: 100, height: 60 })
    expect(added.result.structuredContent.data.id).toBe('el-1')
    expect(received.at(-1)).toEqual({
      command: 'add_element',
      args: { type: 'rectangle', x: 12, y: 34, width: 100, height: 60 },
    })

    const removed = await callTool(port, 'delete_scene', { sceneId: 'browser-scene-1' })
    expect(removed.result.structuredContent.ok).toBe(true)
    ws.close()
  })
})
