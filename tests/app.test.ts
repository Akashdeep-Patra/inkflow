import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Miniflare } from 'miniflare'
import { createApp } from '../src/worker/app'
import { currentUser, type Env } from '../src/worker/auth'

const runtime = new Miniflare({
  workers: [
    {
      config: {
        name: 'test-db',
        compatibilityDate: '2026-11-11',
        manifest: {
          mainModule: 'index.js',
          modules: {
            'index.js': {
              type: 'esm',
              contents:
                'export default { fetch() { return new Response("test") } }',
            },
          },
        },
        env: { DB: { type: 'd1', name: 'whiteboard-test' } },
      },
    },
  ],
  port: 0,
})
let env: Env
beforeAll(async () => {
  const db = await runtime.getD1Database('DB')
  env = {
    DB: db as unknown as D1Database,
    APP_ORIGIN: 'https://app.example.test',
    ASSETS: {
      fetch: async () => new Response('public page'),
    } as unknown as Fetcher,
  }
}, 25_000)
afterAll(() => runtime.dispose())

const app = createApp(async (request) => {
  const sub = request.headers.get('test-user')
  return sub ? { sub, name: sub === 'alice' ? 'Alice' : 'Bob', email: `${sub}@example.test` } : null
})
const call = (
  path: string,
  user?: string,
  method = 'GET',
  body?: unknown,
  origin = env.APP_ORIGIN!,
) =>
  app.request(
    `https://app.example.test${path}`,
    {
      method,
      headers: {
        ...(user ? { 'test-user': user } : {}),
        ...(origin ? { Origin: origin } : {}),
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env,
  )

const sceneElement = {
  id: 'el-1',
  type: 'rectangle',
  x: 10,
  y: 20,
  width: 120,
  height: 80,
  strokeColor: '#1e1e1e',
  backgroundColor: '#a5d8ff',
  fillStyle: 'solid',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 1,
  opacity: 100,
  seed: 1,
  version: 1,
  updatedAt: 1,
}

test('unauthenticated routes refuse access and public assets stay public', async () => {
  for (const [path, method] of [
    ['/api/workspace', 'GET'],
    ['/api/scenes', 'GET'],
    ['/api/scenes', 'POST'],
    ['/api/collections', 'POST'],
    ['/api/api-keys', 'GET'],
  ]) {
    const response = await call(path!, undefined, method)
    expect(response.status).toBe(401)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  }
  expect(await (await call('/')).text()).toBe('public page')
  expect((await call('/api/health')).status).toBe(200)
})

test('workspace bootstraps with an owner and scenes stay private per workspace', async () => {
  const workspace = (await (await call('/api/workspace', 'alice')).json()) as {
    workspace: { id: string; role: string }
    members: Array<{ role: string }>
  }
  expect(workspace.workspace.role).toBe('owner')
  expect(workspace.members[0]?.role).toBe('owner')

  const created = await call('/api/scenes', 'alice', 'POST', {
    title: '  Architecture   sketch ',
    content: { elements: [sceneElement], appState: {} },
  })
  expect(created.status).toBe(201)
  const { scene } = (await created.json()) as {
    scene: { id: string; title: string; version: number; content: { elements: unknown[] } }
  }
  expect(scene.title).toBe('Architecture sketch')
  expect(scene.content.elements).toHaveLength(1)

  expect(((await (await call('/api/scenes', 'alice')).json()) as { scenes: unknown[] }).scenes).toHaveLength(1)
  expect(((await (await call('/api/scenes', 'bob')).json()) as { scenes: unknown[] }).scenes).toHaveLength(0)
  expect((await call(`/api/scenes/${scene.id}`, 'bob')).status).toBe(404)
  expect((await call(`/api/scenes/${scene.id}`, 'bob', 'PATCH', { title: 'Stolen' })).status).toBe(404)

  const updated = await call(`/api/scenes/${scene.id}`, 'alice', 'PATCH', {
    content: { elements: [sceneElement, { ...sceneElement, id: 'el-2' }], appState: { theme: 'dark' } },
    title: 'Renamed',
  })
  const updatedBody = (await updated.json()) as { scene: { version: number; title: string; content: { elements: unknown[] } } }
  expect(updatedBody.scene.title).toBe('Renamed')
  expect(updatedBody.scene.content.elements).toHaveLength(2)
  expect(updatedBody.scene.version).toBe(2)

  const conflict = await call(`/api/scenes/${scene.id}`, 'alice', 'PATCH', {
    title: 'Stale',
    version: 1,
  })
  expect(conflict.status).toBe(409)

  const copy = await call(`/api/scenes/${scene.id}/duplicate`, 'alice', 'POST')
  expect(copy.status).toBe(201)
  const copyBody = (await copy.json()) as { scene: { title: string } }
  expect(copyBody.scene.title).toBe('Renamed copy')

  expect((await call(`/api/scenes/${scene.id}`, 'alice', 'DELETE')).status).toBe(200)
  expect((await call(`/api/scenes/${scene.id}`, 'alice')).status).toBe(404)
})

test('share links work without an account and honour the permission', async () => {
  const created = (await (
    await call('/api/scenes', 'alice', 'POST', {
      title: 'Shared',
      content: { elements: [sceneElement], appState: {} },
    })
  ).json()) as { scene: { id: string } }
  const sceneId = created.scene.id

  const viewLink = await call(`/api/scenes/${sceneId}/share`, 'alice', 'POST', { permission: 'view' })
  const viewBody = (await viewLink.json()) as { link: { id: string } }
  const editLink = await call(`/api/scenes/${sceneId}/share`, 'alice', 'POST', { permission: 'edit' })
  const editBody = (await editLink.json()) as { link: { id: string } }

  const publicView = await app.request(`https://app.example.test/api/public/scenes/${viewBody.link.id}`, {}, env)
  expect(publicView.status).toBe(200)
  const publicBody = (await publicView.json()) as { permission: string; scene: { title: string } }
  expect(publicBody.permission).toBe('view')
  expect(publicBody.scene.title).toBe('Shared')

  const denied = await app.request(
    `https://app.example.test/api/public/scenes/${viewBody.link.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: { elements: [], appState: {} } }),
    },
    env,
  )
  expect(denied.status).toBe(403)

  const allowed = await app.request(
    `https://app.example.test/api/public/scenes/${editBody.link.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: { elements: [sceneElement], appState: {} } }),
    },
    env,
  )
  expect(allowed.status).toBe(200)

  const missing = await app.request('https://app.example.test/api/public/scenes/nope', {}, env)
  expect(missing.status).toBe(404)
})

test('comments, collections, libraries and favorites work for members', async () => {
  const created = (await (
    await call('/api/scenes', 'alice', 'POST', { title: 'Planning' })
  ).json()) as { scene: { id: string } }
  const sceneId = created.scene.id

  const comment = await call(`/api/scenes/${sceneId}/comments`, 'alice', 'POST', {
    body: 'Move this box left',
    x: 120,
    y: 80,
  })
  expect(comment.status).toBe(201)
  const commentBody = (await comment.json()) as { comment: { id: string; body: string } }
  expect(commentBody.comment.body).toBe('Move this box left')

  const list = (await (await call(`/api/scenes/${sceneId}/comments`, 'alice')).json()) as {
    comments: Array<{ id: string }>
  }
  expect(list.comments).toHaveLength(1)

  const resolved = await call(`/api/comments/${commentBody.comment.id}`, 'alice', 'PATCH', { resolved: true })
  expect(((await resolved.json()) as { comment: { resolved: boolean } }).comment.resolved).toBe(true)
  expect((await call(`/api/comments/${commentBody.comment.id}`, 'bob', 'PATCH', { resolved: false })).status).toBe(404)

  const collection = (await (
    await call('/api/collections', 'alice', 'POST', { name: 'Design docs' })
  ).json()) as { collection: { id: string } }
  const moved = (await (
    await call(`/api/scenes/${sceneId}`, 'alice', 'PATCH', { collectionId: collection.collection.id })
  ).json()) as { scene: { collectionId: string } }
  expect(moved.scene.collectionId).toBe(collection.collection.id)
  const collections = (await (await call('/api/collections', 'alice')).json()) as {
    collections: Array<{ sceneCount: number }>
  }
  expect(collections.collections[0]?.sceneCount).toBe(1)
  await call(`/api/collections/${collection.collection.id}`, 'alice', 'DELETE')
  expect(
    ((await (await call(`/api/scenes/${sceneId}`, 'alice')).json()) as { scene: { collectionId: string | null } })
      .scene.collectionId,
  ).toBeNull()

  const library = await call('/api/library', 'alice', 'POST', { name: 'Box', elements: [sceneElement] })
  expect(library.status).toBe(201)
  const libraryBody = (await library.json()) as { library: { id: string; elements: unknown[] } }
  expect(libraryBody.library.elements).toHaveLength(1)
  expect((await call(`/api/library/${libraryBody.library.id}`, 'alice', 'DELETE')).status).toBe(200)

  const favorite = await call(`/api/scenes/${sceneId}`, 'alice', 'PATCH', { favorite: true })
  expect(((await favorite.json()) as { scene: { favorite: boolean } }).scene.favorite).toBe(true)

  expect((await call(`/api/comments/unknown`, 'alice', 'PATCH', {})).status).toBe(404)
})

test('team invites add members who can see the workspace scenes', async () => {
  const invite = await call('/api/invites', 'alice', 'POST', {
    email: 'bob@example.test',
    role: 'member',
  })
  const inviteBody = (await invite.json()) as { invite: { code: string } }
  const accepted = await call('/api/invites/accept', 'bob', 'POST', {
    code: inviteBody.invite.code,
  })
  expect(accepted.status).toBe(200)
  const workspaceId = ((await accepted.json()) as { workspaceId: string }).workspaceId

  const bobScenes = await app.request(
    'https://app.example.test/api/scenes',
    {
      headers: { 'test-user': 'bob', 'x-workspace': workspaceId },
    },
    env,
  )
  expect(bobScenes.status).toBe(200)
  const aliceScenes = await app.request(
    'https://app.example.test/api/scenes',
    { headers: { 'test-user': 'alice' } },
    env,
  )
  const aliceCount = ((await aliceScenes.json()) as { scenes: unknown[] }).scenes.length
  expect(((await bobScenes.json()) as { scenes: unknown[] }).scenes).toHaveLength(aliceCount)

  const badInvite = await call('/api/invites/accept', 'bob', 'POST', { code: 'nope' })
  expect(badInvite.status).toBe(404)

  const members = (await (await call('/api/members', 'alice')).json()) as { members: unknown[] }
  expect(members.members.length).toBe(2)
})

test('API keys authorise the public REST API with bearer tokens', async () => {
  const created = await call('/api/api-keys', 'alice', 'POST', { name: 'CI key' })
  expect(created.status).toBe(201)
  const { key } = (await created.json()) as { key: { id: string; secret: string } }

  const list = await app.request(
    'https://app.example.test/api/v1/scenes',
    { headers: { Authorization: `Bearer ${key.secret}` } },
    env,
  )
  expect(list.status).toBe(200)

  const create = await app.request(
    'https://app.example.test/api/v1/scenes',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key.secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'From API', content: { elements: [sceneElement], appState: {} } }),
    },
    env,
  )
  expect(create.status).toBe(201)
  const sceneBody = (await create.json()) as { scene: { id: string } }
  const content = await app.request(
    `https://app.example.test/api/v1/scenes/${sceneBody.scene.id}/content`,
    { headers: { Authorization: `Bearer ${key.secret}` } },
    env,
  )
  expect(content.status).toBe(200)
  expect(((await content.json()) as { content: { elements: unknown[] } }).content.elements).toHaveLength(1)

  expect((await app.request('https://app.example.test/api/v1/scenes', {}, env)).status).toBe(401)
  expect(
    (
      await app.request(
        'https://app.example.test/api/v1/scenes',
        { headers: { Authorization: 'Bearer wrong' } },
        env,
      )
    ).status,
  ).toBe(401)

  expect((await call(`/api/api-keys/${key.id}`, 'alice', 'DELETE')).status).toBe(200)
})

test('rejects foreign origins, malformed input and keeps AI usage counted', async () => {
  expect(
    (await call('/api/scenes', 'alice', 'POST', { title: 'x' }, 'https://foreign.example')).status,
  ).toBe(403)
  expect(
    (
      await app.request(
        'https://app.example.test/api/scenes',
        { method: 'POST', headers: { 'test-user': 'alice' } },
        env,
      )
    ).status,
  ).toBe(403)
  for (const body of [{ content: { elements: 'no' } }, { content: { elements: [{}, 'x'] } }]) {
    const response = await call('/api/scenes', 'alice', 'POST', body)
    expect([200, 201, 400]).toContain(response.status)
  }
  expect((await call('/api/collections', 'alice', 'POST', { name: '  ' })).status).toBe(400)
  expect((await call('/api/invites', 'alice', 'POST', { email: 'bad' })).status).toBe(400)

  const first = await call('/api/ai/use', 'alice', 'POST')
  expect(first.status).toBe(200)
  expect(((await first.json()) as { ai: { used: number } }).ai.used).toBe(1)
})

test('local preview identity only applies to loopback origins', async () => {
  expect(await currentUser(new Request('https://app.example.test/'), {} as Env)).toBeNull()
  expect(
    await currentUser(new Request('http://localhost:5000/'), {
      APP_ORIGIN: 'https://app.example.test',
    } as Env),
  ).toBeNull()
  expect(await currentUser(new Request('http://localhost:5000/'), {} as Env)).toMatchObject({
    sub: 'local-preview',
  })
})
