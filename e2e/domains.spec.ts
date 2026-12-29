import { expect, test, type Page } from '@playwright/test'

const PORT = Number(process.env.INKFLOW_E2E_PORT ?? 47831)
const DOMAIN_PORT = Number(process.env.INKFLOW_E2E_DOMAIN_PORT ?? PORT + 1)
const BASE = `http://127.0.0.1:${PORT}`
const TOKEN = 'e2e-token'

let nextId = 0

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

async function mcpRaw(name: string, args: Record<string, unknown> = {}) {
  const response = await mcpPost({
    jsonrpc: '2.0',
    id: ++nextId,
    method: 'tools/call',
    params: { name, arguments: args },
  })
  return response.result as {
    isError?: boolean
    content: Array<{ text: string }>
    structuredContent: { ok: boolean; data?: any; error?: string }
  }
}

async function callOk(name: string, args: Record<string, unknown> = {}) {
  const result = await mcpRaw(name, args)
  expect(result.isError, result.structuredContent?.error ?? result.content?.[0]?.text).toBeFalsy()
  return result.structuredContent.data
}

async function dismissWelcome(page: Page) {
  const dialog = page.getByText('Welcome to Inkflow')
  try {
    await dialog.waitFor({ state: 'visible', timeout: 1500 })
    await page.getByRole('button', { name: 'Close' }).click()
    await page.waitForTimeout(200)
  } catch {
    // dialog not shown
  }
}

test('serves the app and MCP bridge through local Inkflow domains', async ({ page }) => {
  await page.goto(`http://app.inkflow.com:${DOMAIN_PORT}/`)
  await expect(page).toHaveTitle(/Inkflow/)
  await dismissWelcome(page)

  await expect
    .poll(async () => (await callOk('app_status')).clientCount, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(1)

  const created = await callOk('create_scene', {
    name: 'Domain Scene',
    open: true,
    content: {
      elements: [{ type: 'rectangle', x: 100, y: 100, width: 120, height: 80, text: 'Via domain' }],
      appState: {},
    },
  })
  const sceneId = created.scene.id as string
  await page.waitForURL(new RegExp(`/scene/${sceneId}$`), { timeout: 15_000 })
  expect(page.url()).toContain(`http://app.inkflow.com:${DOMAIN_PORT}/scene/${sceneId}`)
  await expect(page.getByRole('button', { name: 'Selection', exact: true })).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(async () => (await callOk('get_editor_state')).sceneId, { timeout: 15_000 })
    .toBe(sceneId)

  const added = await callOk('add_element', {
    type: 'ellipse',
    x: 320,
    y: 100,
    width: 120,
    height: 80,
    text: 'Domain works',
  })
  const state = await callOk('get_editor_state')
  expect(state.elements.map((element: { id: string }) => element.id)).toContain(added.id)

  // Any subdomain of any configured domain reaches the same local server and bridge.
  const second = await page.context().newPage()
  await second.goto(`http://docs.inflow.com:${DOMAIN_PORT}/`)
  await expect(second).toHaveTitle(/Inkflow/)
  await dismissWelcome(second)
  await expect
    .poll(async () => (await callOk('app_status')).clientCount, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(2)
  await second.close()

  await callOk('delete_scene', { sceneId })
})
