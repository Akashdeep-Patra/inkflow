// Build the picker-test folders for a backup. Run: bun scripts/e2e-backup-fixtures.mjs
// Uses the app code (backupToZip) so the folders match a real backup exactly.
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { backupToZip } from '../src/client/lib/backup.ts'
import { readZip } from '../src/client/lib/zip.ts'

const ID = '3746bee3-3334-4f2a-acc8-0fd9efe1b661'
const now = Date.now()
const meta = {
  id: ID, workspaceId: 'local', collectionId: null, title: 'E2E Backup Test Scene',
  favorite: true, thumbnail: null, elementCount: 2, version: 1,
  createdAt: now, updatedAt: now, shared: false, isPublic: false,
}
const el = (id, type, x, y, text) => ({
  id, type, x, y, width: 200, height: 60, angle: 0, strokeColor: '#1e1e1e',
  backgroundColor: type === 'rectangle' ? '#a5d8ff' : 'transparent',
  fillStyle: type === 'rectangle' ? 'solid' : 'hachure', strokeWidth: 2,
  strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null,
  roundness: { type: 3 }, startBinding: null, endBinding: null, startArrowhead: null,
  endArrowhead: type === 'arrow' ? 'arrow' : null, text, fontSize: 20,
  fontFamily: 1, textAlign: 'left', verticalAlign: 'middle', baseline: 18,
  containerId: null, originalText: text, lineHeight: 1.25, seed: 12345, version: 1, versionNonce: 1, updated: now,
})
const content = {
  elements: [
    el('e2e-t1', 'text', 60, 60, 'E2E backup test'),
    el('e2e-r1', 'rectangle', 60, 140, 'Restore me'),
  ],
  appState: { gridSize: null, viewBackgroundColor: '#ffffff' },
  files: {},
}
const workspace = { id: 'local', name: 'My workspace', ownerSub: 'local', role: 'owner' }
const payload = {
  index: {
    workspace, workspaces: [workspace], collections: [], scenes: [meta],
    libraries: [], settings: { theme: 'light', gridSize: null }, lastSceneId: null,
  },
  scenes: [{ id: ID, content }],
  comments: [],
  // New single-store shape (lib/preferences): one typed object, no raw keys.
  prefs: {
    'inkflow.prefs.v1': {
      v: 1, theme: 'light', workspaceId: 'local', showProperties: true,
      lastMoreTool: null, welcomeTourSeen: true, guidedTourSeen: true,
    },
  },
}
const { blob } = await backupToZip(payload)
const zipBytes = new Uint8Array(await blob.arrayBuffer())
const files = await readZip(new Blob([zipBytes]))
const base = new URL('../e2e-backup-test/', import.meta.url)
await rm(new URL('.', base), { recursive: true, force: true })
const write = async (parts, data) => {
  const url = new URL(parts.join('/'), base)
  await mkdir(url.pathname.replace(/[^/]+$/, ''), { recursive: true })
  await writeFile(url, data)
}
for (const [name, bytes] of files) {
  await write(['unzipped', name], bytes)
}
await writeFile(new URL('inkflow-backup-test.zip', base), zipBytes)
// Tamper one file: change workspace name, keep old hashes => hash check must fail.
const tampered = new Map(files)
const idx = JSON.parse(new TextDecoder().decode(tampered.get('inkflow/index.json')))
idx.workspace.name = 'Tampered Name'
tampered.set('inkflow/index.json', new TextEncoder().encode(JSON.stringify(idx, null, 2)))
for (const [name, bytes] of tampered) await write(['tampered', name], bytes)
await mkdir(new URL('empty-pick/', base), { recursive: true })
await writeFile(new URL('empty-pick/README.txt', base), 'Empty folder for the cancel / wrong-folder test.\n')
console.log('fixtures ready:', ['unzipped/inkflow', 'tampered/inkflow', 'empty-pick'].join(', '))
console.log('zip bytes:', zipBytes.length)
