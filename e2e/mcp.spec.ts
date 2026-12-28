import { expect, test } from '@playwright/test'
import { getVersion } from '../src/server/version'

const BASE = 'http://127.0.0.1:47821'
const TOKEN = 'e2e-token'

async function mcpPost(payload: unknown) {
  const response = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify(payload),
  })
  expect(response.status).toBe(200)
  const text = await response.text()
  const match = text.match(/data: (.*)/)
  expect(match).not.toBeNull()
  return JSON.parse(match![1])
}

test('MCP initialize returns server info', async () => {
  const result = await mcpPost({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e', version: '1.0' } },
  })
  expect(result.id).toBe(1)
  expect(result.result.serverInfo.name).toBe('inkflow')
  expect(result.result.serverInfo.version).toBe(getVersion())
})

test('MCP tools list includes version', async () => {
  const result = await mcpPost({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  const tools = result.result.tools.map((t: { name: string }) => t.name)
  expect(tools).toContain('version')
})

test('MCP version tool returns the package version', async () => {
  const result = await mcpPost({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'version', arguments: {} } })
  expect(result.result.structuredContent.data.version).toBe(getVersion())
})

test('MCP create/get/delete scene roundtrip', async () => {
  const create = await mcpPost({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'create_scene', arguments: { name: 'E2E Scene' } } })
  const sceneId = create.result.structuredContent.data.id
  expect(sceneId).toBeTruthy()

  const get = await mcpPost({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_scene', arguments: { sceneId } } })
  expect(get.result.structuredContent.ok).toBe(true)

  const del = await mcpPost({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'delete_scene', arguments: { sceneId } } })
  expect(del.result.structuredContent.ok).toBe(true)
})

test('MCP get_settings returns settings', async () => {
  const result = await mcpPost({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_settings', arguments: {} } })
  expect(result.result.structuredContent.ok).toBe(true)
})

test('MCP create_node adds a shape to a scene', async () => {
  // create a scene
  const create = await mcpPost({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'create_scene', arguments: { name: 'Node Scene' } } })
  const sceneId = create.result.structuredContent.data.id
  // add a rect node
  const nodeCreate = await mcpPost({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'create_node', arguments: { sceneId, node: { type: 'rect', x: 0, y: 0, width: 10, height: 10 } } } })
  expect(nodeCreate.result.isError).toBeFalsy()
  // get the scene and check nodes length is 1
  const get = await mcpPost({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'get_scene', arguments: { sceneId } } })
  expect(get.result.structuredContent.data.nodes).toHaveLength(1)
  // delete the scene to clean up
  const del = await mcpPost({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'delete_scene', arguments: { sceneId } } })
  expect(del.result.structuredContent.ok).toBe(true)
})
