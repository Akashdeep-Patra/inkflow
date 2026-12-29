import { expect, test, type Page } from '@playwright/test'
import { getVersion } from '../src/server/version'

const PORT = Number(process.env.INKFLOW_E2E_PORT ?? 47831)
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

async function callErr(name: string, args: Record<string, unknown> = {}) {
  const result = await mcpRaw(name, args)
  expect(result.isError).toBe(true)
  expect(result.structuredContent.ok).toBe(false)
  return result.structuredContent.error ?? result.content[0]?.text ?? ''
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

async function openApp(page: Page) {
  await page.goto('/')
  await dismissWelcome(page)
  await expect
    .poll(async () => (await callOk('app_status')).connected, { timeout: 15_000 })
    .toBe(true)
}

async function waitEditor(page: Page, sceneId: string) {
  await expect(page.getByRole('button', { name: 'Selection', exact: true })).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(
      async () => {
        const result = await mcpRaw('get_editor_state')
        return result.isError ? null : result.structuredContent.data?.sceneId
      },
      { timeout: 15_000 },
    )
    .toBe(sceneId)
}

async function waitSaved() {
  await expect
    .poll(async () => (await callOk('get_editor_state')).status, { timeout: 15_000 })
    .toBe('saved')
}

test('MCP initialize, tools list, and version tool', async () => {
  const init = await mcpPost({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e', version: '1.0' } },
  })
  expect(init.result.serverInfo.name).toBe('inkflow')
  expect(init.result.serverInfo.version).toBe(getVersion())

  const tools = await mcpPost({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  const names = tools.result.tools.map((tool: { name: string }) => tool.name)
  expect(names).toContain('version')
  expect(names).toContain('get_editor_state')
  expect(names).toContain('add_element')
  expect(names).toContain('align_elements')
  expect(names).toContain('export_scene')
  expect(names).toContain('start_live_session')
  expect(names).toContain('get_share_tunnel')
  expect(names).toContain('start_share_tunnel')
  expect(names).toContain('stop_share_tunnel')
  expect(names).not.toContain('create_node')

  const version = await callOk('version')
  expect(version.version).toBe(getVersion())
})

test('MCP drives elements, alignment, history, exports, and autosave in the real editor', async ({ page }) => {
  await openApp(page)
  const created = await callOk('create_scene', {
    name: 'MCP Editor Scene',
    open: true,
    content: {
      elements: [{ type: 'rectangle', x: 100, y: 100, width: 120, height: 80, text: 'One' }],
      appState: {},
    },
  })
  const sceneId = created.scene.id as string
  await page.waitForURL(new RegExp(`/scene/${sceneId}$`))
  await waitEditor(page, sceneId)

  let state = await callOk('get_editor_state')
  expect(state.title).toBe('MCP Editor Scene')
  expect(state.elements).toHaveLength(1)
  const id1 = state.elements[0].id as string

  const add2 = await callOk('add_element', { type: 'rect', x: 300, y: 150, width: 120, height: 80, text: 'Two' })
  const add3 = await callOk('add_element', { type: 'ellipse', x: 520, y: 200, width: 120, height: 80, text: 'Three' })
  const id2 = add2.id as string
  const id3 = add3.id as string
  expect(add2.element.type).toBe('rectangle')

  state = await callOk('get_editor_state')
  expect(state.elements).toHaveLength(3)

  await callOk('update_elements', {
    id: id2,
    patch: { text: 'Updated Two', backgroundColor: '#ffec99', fillStyle: 'solid' },
  })
  state = await callOk('get_editor_state')
  expect(state.elements.find((el: { id: string }) => el.id === id2).text).toBe('Updated Two')

  await callOk('align_elements', { ids: [id1, id2, id3], alignment: 'top' })
  state = await callOk('get_editor_state')
  for (const id of [id1, id2, id3]) {
    expect(state.elements.find((el: { id: string }) => el.id === id).y).toBe(100)
  }

  await callOk('distribute_elements', { ids: [id1, id2, id3], axis: 'horizontal' })
  state = await callOk('get_editor_state')
  const boxes = [id1, id2, id3]
    .map((id) => state.elements.find((el: { id: string; x: number; width: number }) => el.id === id))
    .sort((a, b) => a.x - b.x) as Array<{ x: number; width: number }>
  const gap1 = boxes[1]!.x - (boxes[0]!.x + boxes[0]!.width)
  const gap2 = boxes[2]!.x - (boxes[1]!.x + boxes[1]!.width)
  expect(gap1).toBeGreaterThan(0)
  expect(Math.abs(gap1 - gap2)).toBeLessThan(0.01)

  await callOk('select_elements', { ids: [id1] })
  await callOk('set_style', { patch: { currentItemStrokeColor: '#e03131', currentItemStrokeWidth: 4 } })
  state = await callOk('get_editor_state')
  expect(state.style.currentItemStrokeColor).toBe('#e03131')
  expect(state.style.currentItemStrokeWidth).toBe(4)
  expect(state.elements.find((el: { id: string }) => el.id === id1).strokeColor).toBe('#e03131')

  await callOk('lock_elements', { ids: [id2], locked: true })
  expect(await callErr('move_elements', { ids: [id2], dx: 10, dy: 0 })).toMatch(/locked/i)
  await callOk('lock_elements', { ids: [id2], locked: false })
  await callOk('move_elements', { ids: [id2], dx: 10, dy: 5 })

  await callOk('layer_order', { ids: [id1], order: 'front' })
  state = await callOk('get_editor_state')
  expect(state.elements.at(-1).id).toBe(id1)

  await callOk('duplicate_elements', { ids: [id1], offset: 15 })
  state = await callOk('get_editor_state')
  expect(state.elements).toHaveLength(4)
  const copyId = state.elements.find((el: { id: string }) => ![id1, id2, id3].includes(el.id)).id as string
  await callOk('undo')
  expect((await callOk('get_editor_state')).elements).toHaveLength(3)
  await callOk('redo')
  expect((await callOk('get_editor_state')).elements).toHaveLength(4)
  await callOk('delete_elements', { ids: [copyId] })
  expect((await callOk('get_editor_state')).elements).toHaveLength(3)

  const liveScene = await callOk('get_scene', { sceneId })
  expect(liveScene.scene.content.elements).toHaveLength(3)

  const json = await callOk('export_scene', { format: 'json' })
  expect(json.encoding).toBe('utf8')
  expect(JSON.parse(json.content).elements).toHaveLength(3)
  const svg = await callOk('export_scene', { format: 'svg', background: '#ffffff' })
  expect(svg.content).toContain('<svg')
  expect(svg.content).toContain('Updated Two')
  const png = await callOk('export_scene', { format: 'png', scale: 1 })
  expect(png.encoding).toBe('base64')
  expect(png.content.startsWith('iVBOR')).toBe(true)
  const jpeg = await callOk('export_scene', { format: 'jpeg', scale: 1 })
  expect(jpeg.content.startsWith('/9j/')).toBe(true)
  const pdf = await callOk('export_scene', { format: 'pdf' })
  expect(atob(pdf.content).startsWith('%PDF')).toBe(true)
  const html = await callOk('export_wireframe_html', { ids: [id1, id2] })
  expect(html.html).toContain('<!doctype html>')
  expect(html.html).toContain('Updated Two')

  await waitSaved()
  await callOk('open_view', { view: 'all' })
  await expect(page).toHaveURL(`${BASE}/`)
  await expect
    .poll(async () => (await callOk('get_scene', { sceneId })).scene.content.elements.length, { timeout: 10_000 })
    .toBe(3)
  const stored = await callOk('get_scene', { sceneId })
  expect(stored.scene.content.elements.find((el: { id: string }) => el.id === id2).text).toBe('Updated Two')

  const updated = await callOk('update_scene', { sceneId, title: 'MCP Renamed', favorite: true })
  expect(updated.scene.title).toBe('MCP Renamed')
  expect(updated.scene.favorite).toBe(true)
  const listing = await callOk('list_scenes', { query: 'renamed' })
  expect(listing.scenes.some((scene: { id: string }) => scene.id === sceneId)).toBe(true)
  await callOk('delete_scene', { sceneId })
  await expect
    .poll(async () => (await callOk('list_scenes')).scenes.some((scene: { id: string }) => scene.id === sceneId))
    .toBe(false)
})

test('MCP covers editor tools, view controls, templates, import, selection, library, and presentation', async ({ page }) => {
  await openApp(page)
  const created = await callOk('create_scene', {
    name: 'MCP Tools Scene',
    open: true,
    content: { elements: [], appState: {} },
  })
  const sceneId = created.scene.id as string
  await page.waitForURL(new RegExp(`/scene/${sceneId}$`))
  await waitEditor(page, sceneId)

  let state = await callOk('get_editor_state')
  const initialCount = state.elements.length as number

  await callOk('add_template', { template: 'flow' })
  state = await callOk('get_editor_state')
  expect(state.elements.length).toBeGreaterThan(initialCount)
  const afterTemplate = state.elements.length as number

  await callOk('import_mermaid', { source: 'graph TD\nA[Start] --> B[Finish]' })
  state = await callOk('get_editor_state')
  expect(state.elements.length).toBeGreaterThan(afterTemplate)

  const imported = await callOk('import_scene_data', {
    mode: 'append',
    data: { nodes: [{ type: 'rect', x: 1000, y: 1000, width: 80, height: 60, text: 'Legacy Node' }] },
  })
  expect(imported.imported).toBe(1)
  const legacyId = imported.ids[0] as string

  const generated = await callOk('generate_diagram', { prompt: 'Plan -> Build -> Ship' })
  expect(generated.imported).toBeGreaterThan(0)

  await callOk('set_tool', { tool: 'rectangle' })
  expect((await callOk('get_editor_state')).tool).toBe('rectangle')
  expect(await callErr('set_tool', { tool: 'nonsense' })).toMatch(/Unknown tool/)

  // Selection, resize, rotate, copy, paste, cut, and delete.
  await callOk('select_elements', { ids: [legacyId] })
  expect((await callOk('get_selection')).ids).toEqual([legacyId])
  await callOk('resize_elements', { width: 160, height: 90, x: 900, y: 900 })
  await callOk('rotate_elements', { angle: 0.5 })
  state = await callOk('get_editor_state')
  const legacy = state.elements.find((el: { id: string }) => el.id === legacyId)
  expect(legacy).toMatchObject({ x: 900, y: 900, width: 160, height: 90, angle: 0.5 })

  await callOk('copy_selection')
  const beforePaste = state.elements.length as number
  await callOk('paste_clipboard')
  await expect.poll(async () => (await callOk('get_editor_state')).elements.length).toBe(beforePaste + 1)
  await callOk('undo')
  await expect.poll(async () => (await callOk('get_editor_state')).elements.length).toBe(beforePaste)

  await callOk('select_elements', { ids: [legacyId] })
  await callOk('cut_selection')
  await expect.poll(async () => (await callOk('get_editor_state')).elements.length).toBe(beforePaste - 1)
  await callOk('paste_clipboard')
  await expect.poll(async () => (await callOk('get_editor_state')).elements.length).toBe(beforePaste)
  state = await callOk('get_editor_state')
  const restored = state.elements.find((el: { text?: string }) => el.text === 'Legacy Node') as { id: string }

  // Save selection to library and insert it back.
  await callOk('select_elements', { ids: [restored.id] })
  const saved = await callOk('save_selection_to_library', { name: 'E2E Pack' })
  expect(saved.item.name).toBe('E2E Pack')
  const library = await callOk('list_library')
  expect(library.items.some((item: { id: string }) => item.id === saved.item.id)).toBe(true)
  await callOk('insert_library_item', { libraryItemId: saved.item.id })
  await callOk('delete_library', { id: saved.item.id })
  expect((await callOk('list_library')).items.some((item: { id: string }) => item.id === saved.item.id)).toBe(false)

  // View, style, lock, and action controls.
  await callOk('set_view', { zoom: 1.5, scrollX: 20, scrollY: 30 })
  state = await callOk('get_editor_state')
  expect(state.view).toMatchObject({ zoom: 1.5, scrollX: 20, scrollY: 30 })
  await callOk('set_view', { fit: true })
  await callOk('set_grid_size', { gridSize: 20 })
  expect((await callOk('get_editor_state')).grid).toBe(20)
  await callOk('set_minimap', { visible: true })
  expect((await callOk('get_editor_state')).showMinimap).toBe(true)
  await callOk('set_zen', { enabled: true })
  expect((await callOk('get_editor_state')).zen).toBe(true)
  await callOk('set_zen', { enabled: false })
  await callOk('set_properties_panel', { visible: false })
  expect((await callOk('get_editor_state')).showProperties).toBe(false)
  await callOk('set_properties_panel', { visible: true })
  await callOk('set_theme', { theme: 'dark' })
  expect((await callOk('get_editor_state')).theme).toBe('dark')
  await callOk('set_theme', { theme: 'light' })
  expect((await callOk('get_editor_state')).theme).toBe('light')

  await callOk('run_editor_action', { action: 'grid' })
  state = await callOk('get_editor_state')
  expect(state.grid).toBeNull()
  expect(await callErr('run_editor_action', { action: 'doesNotExist' })).toMatch(/Unknown editor action/)

  await callOk('set_scene_lock', { locked: true })
  expect(await callErr('add_element', { type: 'rectangle' })).toMatch(/locked/i)
  await callOk('set_scene_lock', { locked: false })
  const added = await callOk('add_element', { type: 'rectangle', x: 50, y: 50, width: 100, height: 60 })
  await callOk('select_elements', { ids: [added.id] })
  await callOk('delete_selection')
  await callOk('clear_selection')
  expect((await callOk('get_editor_state')).selected).toEqual([])

  // Presentation controls.
  const presentation = await callOk('start_presentation')
  expect(presentation.slides).toBeGreaterThanOrEqual(1)
  expect((await callOk('get_editor_state')).presenting).toMatchObject({ index: 0 })
  await callOk('set_presentation_slide', { index: 0 })
  expect(await callErr('set_presentation_slide', { index: 99 })).toMatch(/between 0/)
  await callOk('end_presentation')
  expect((await callOk('get_editor_state')).presenting).toBeNull()

  await waitSaved()
})

test('MCP covers workspace, collections, library, comments, settings, and backups', async ({ page }) => {
  await openApp(page)

  const workspace = await callOk('get_workspace')
  expect(workspace.workspace.name).toBeTruthy()

  const collection = await callOk('create_collection', { name: 'Work' })
  const collectionId = collection.collection.id as string
  await callOk('rename_collection', { id: collectionId, name: 'Work 2' })
  expect((await callOk('list_collections')).collections.some((c: { id: string; name: string }) => c.id === collectionId && c.name === 'Work 2')).toBe(true)

  const sceneA = await callOk('create_scene', {
    name: 'Alpha',
    collectionId,
    content: { elements: [{ type: 'rectangle', x: 10, y: 10, width: 100, height: 80, text: 'A' }], appState: {} },
  })
  const sceneB = await callOk('create_scene', { name: 'Beta' })
  const idA = sceneA.scene.id as string
  const idB = sceneB.scene.id as string
  expect(sceneA.scene.collectionId).toBe(collectionId)

  await callOk('move_scene', { sceneId: idA, collectionId: null })
  expect((await callOk('list_scenes')).scenes.find((s: { id: string }) => s.id === idA).collectionId).toBeNull()

  const duplicate = await callOk('duplicate_scene', { sceneId: idB })
  const dupId = duplicate.scene.id as string
  expect(duplicate.scene.title).toContain('Beta')
  await callOk('delete_scene', { sceneId: dupId })
  await callOk('delete_collection', { id: collectionId })
  expect((await callOk('list_collections')).collections.some((c: { id: string }) => c.id === collectionId)).toBe(false)

  const comment = await callOk('add_comment', { sceneId: idA, body: 'Check this', x: 12, y: 24 })
  expect(comment.comment.resolved).toBe(false)
  expect((await callOk('list_comments', { sceneId: idA })).comments).toHaveLength(1)
  const resolved = await callOk('update_comment', { commentId: comment.comment.id, resolved: true, body: 'Done' })
  expect(resolved.comment).toMatchObject({ resolved: true, body: 'Done' })
  await callOk('delete_comment', { commentId: comment.comment.id })
  expect((await callOk('list_comments', { sceneId: idA })).comments).toHaveLength(0)

  const pack = await callOk('save_to_library', {
    name: 'Workspace Pack',
    elements: [{ type: 'rectangle', x: 0, y: 0, width: 60, height: 60, text: 'Pack' }],
  })
  expect((await callOk('list_library')).items.some((item: { id: string }) => item.id === pack.item.id)).toBe(true)
  await callOk('delete_library', { id: pack.item.id })
  expect((await callOk('list_library')).items).toHaveLength(0)

  const settings = await callOk('get_settings')
  expect(settings.settings.workspaceName).toBeTruthy()
  const changed = await callOk('set_settings', { theme: 'dark', gridSize: 25, workspaceName: 'E2E Workspace' })
  expect(changed.settings).toMatchObject({ theme: 'dark', gridSize: 25, workspaceName: 'E2E Workspace' })
  expect((await callOk('get_settings')).preferences.theme).toBe('dark')

  const backup = await callOk('create_backup')
  expect(backup.backup.scenes.length).toBeGreaterThanOrEqual(2)
  expect(backup.backup.scenes.some((scene: { id: string }) => scene.id === idA)).toBe(true)
  const zip = await callOk('export_backup_zip')
  expect(zip.filename).toMatch(/^inkflow-backup-.*\.zip$/)
  expect(atob(zip.base64).slice(0, 2)).toBe('PK')

  await callOk('delete_scene', { sceneId: idA })
  const extra = await callOk('create_scene', { name: 'Temporary' })
  const extraId = extra.scene.id as string
  const restored = await callOk('restore_backup', { backup: backup.backup })
  expect(restored.scenes).toBeGreaterThanOrEqual(2)
  let scenesNow = (await callOk('list_scenes')).scenes
  expect(scenesNow.some((scene: { id: string }) => scene.id === idA)).toBe(true)
  expect(scenesNow.some((scene: { id: string }) => scene.id === extraId)).toBe(false)

  await callOk('delete_scene', { sceneId: idA })
  const extra2 = await callOk('create_scene', { name: 'Temporary 2' })
  const extra2Id = extra2.scene.id as string
  await callOk('restore_backup_zip', { base64: zip.base64 })
  scenesNow = (await callOk('list_scenes')).scenes
  expect(scenesNow.some((scene: { id: string }) => scene.id === idA)).toBe(true)
  expect(scenesNow.some((scene: { id: string }) => scene.id === extra2Id)).toBe(false)
  expect(scenesNow.some((scene: { id: string }) => scene.id === idB)).toBe(true)

  await callOk('open_scene', { sceneId: idB })
  await page.waitForURL(new RegExp(`/scene/${idB}$`))
  await waitEditor(page, idB)
  await callOk('open_view', { view: 'settings' })
  await expect(page).toHaveURL(`${BASE}/settings`)
})

test('MCP controls live sessions, invites, and guest access', async ({ page, context }) => {
  await openApp(page)
  const created = await callOk('create_scene', {
    name: 'MCP Live Scene',
    open: true,
    content: { elements: [{ type: 'rectangle', x: 80, y: 80, width: 120, height: 80, text: 'Live' }], appState: {} },
  })
  const sceneId = created.scene.id as string
  await page.waitForURL(new RegExp(`/scene/${sceneId}$`))
  await waitEditor(page, sceneId)

  expect((await callOk('get_live_session')).live).toBeNull()
  const started = await callOk('start_live_session', { permission: 'edit', ttlMinutes: 30 })
  expect(started.token).toBeTruthy()
  expect(started.url).toBe(`${BASE}/s/${started.token}`)
  expect(started.shareBaseUrl).toBe(BASE)
  expect(started.tunnel).toMatchObject({ status: 'running', provider: 'local', publicUrl: BASE })
  expect(started.permission).toBe('edit')
  expect(typeof started.expiresAt).toBe('number')
  await expect
    .poll(async () => {
      const info = await callOk('get_live_session')
      return { role: info.live?.role, permission: info.live?.permission, status: info.live?.status }
    }, { timeout: 15_000 })
    .toMatchObject({ role: 'host', permission: 'edit' })

  const invite = await callOk('create_live_invite', { name: 'Guest Sam' })
  expect(invite.name).toBe('Guest Sam')
  expect(invite.seat).toBeTruthy()
  expect(invite.url).toBe(`${BASE}/l/${started.token}?k=${encodeURIComponent(invite.seat)}`)
  const listed = await callOk('list_live_invites')
  expect(listed.invites.some((row: { seat: string }) => row.seat === invite.seat)).toBe(true)

  // Open the invite in a second tab. It joins the live session as a guest.
  const guest = await context.newPage()
  await guest.goto(invite.url)
  await expect(guest.getByRole('button', { name: 'Selection', exact: true })).toBeVisible({ timeout: 15_000 })
  // Guest pages never connect to the local MCP browser bridge.
  await new Promise((resolve) => setTimeout(resolve, 500))
  expect((await callOk('app_status')).clientCount).toBe(1)
  await expect
    .poll(async () => {
      const result = await mcpRaw('get_live_session')
      const live = result.structuredContent.data?.live
      return live?.token === started.token && live?.status === 'live'
    }, { timeout: 15_000 })
    .toBe(true)
  await guest.close()
  expect((await callOk('app_status')).clientCount).toBe(1)

  await callOk('revoke_live_invite', { seat: invite.seat })
  expect((await callOk('list_live_invites')).invites.some((row: { seat: string }) => row.seat === invite.seat)).toBe(false)
  expect(await callErr('revoke_live_invite', { seat: invite.seat })).toMatch(/Invite not found/)
  const tunnel = await callOk('get_share_tunnel')
  expect(tunnel.status).toBe('running')
  expect(tunnel.provider).toBe('local')
  expect(tunnel.publicUrl).toBe(BASE)
  const stoppedTunnel = await callOk('stop_share_tunnel')
  expect(stoppedTunnel.status).toBe('stopped')
  const restartedTunnel = await callOk('start_share_tunnel', { provider: 'local' })
  expect(restartedTunnel).toMatchObject({ status: 'running', provider: 'local', publicUrl: BASE })
  await callOk('stop_share_tunnel')

  await callOk('end_live_session')
  expect((await callOk('get_live_session')).live).toBeNull()
  expect(await callErr('end_live_session', {})).toMatch(/No live session/)
  await waitSaved()
})
