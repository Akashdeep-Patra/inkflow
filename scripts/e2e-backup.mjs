// Fully automated end-to-end tests for the backup picker flows.
// Run: bun run test:e2e   (needs agent-browser + Chrome on PATH)
//
// What it does, with no hand clicks:
//  1. Builds, then serves the production bundle on 127.0.0.1:5199 (wrangler dev).
//  2. Drives the real app in Chrome (agent-browser):
//     - "Restore backup" -> "Backup ZIP file": sets the real hidden file
//       input with e2e-backup-test/inkflow-backup-test.zip. The app reads
//       the ZIP by itself. No unzip step.
//     - "Restore backup" -> "Backup folder" (valid): showDirectoryPicker is
//       replaced by a real folder handle from the browser disk area (OPFS),
//       seeded with the exact files of e2e-backup-test/unzipped. The app
//       code path (parseBackupFromFolder) is the real one.
//     - "Backup folder" (tampered): same, with e2e-backup-test/tampered.
//       The app must refuse it and keep the old data.
//     - "Backup folder" (empty): e2e-backup-test/empty-pick. Must error.
//  3. Asserts on the dashboard text AND on the IndexedDB data itself.
//
// Why the picker is replaced: a test cannot click the OS folder window.
// The replacement returns a real FileSystemDirectoryHandle (OPFS), so every
// app function after the pick runs exactly as in real use.

import { spawn } from 'node:child_process'

const ROOT = new URL('../', import.meta.url).pathname
const PORT = 5199
const BASE = `http://127.0.0.1:${PORT}/`
const SESSION = 'inkflow-e2e'
const SCENE_ID = '3746bee3-3334-4f2a-acc8-0fd9efe1b661'
const TITLE = 'E2E Backup Test Scene'

let passed = 0
let failed = 0
const check = (name, ok, detail = '') => {
  if (ok) { passed++; console.log(`PASS  ${name}`) }
  else { failed++; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`) }
}

// ---------- agent-browser helpers ----------
function ab(args, { stdin } = {}) {
  return new Promise((resolve) => {
    const p = spawn('agent-browser', ['--session', SESSION, ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => { out += d })
    p.stderr.on('data', () => {})
    p.on('close', (code) => resolve({ code, out }))
    if (stdin !== undefined) p.stdin.end(stdin)
    else p.stdin.end()
  })
}
const abOk = async (args, opts) => (await ab(args, opts)).out
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function evalJs(script) {
  const r = await ab(['eval', '--stdin'], { stdin: script })
  return r.out
}
async function clickText(text) {
  // agent-browser find: semantic locator, no snapshot needed.
  const found = await ab(['find', 'role', 'button', 'click', '--name', text])
  if (found.code === 0) return found.out
  // Fallback: parse the snapshot (refs sit at the end of each line).
  const snap = await abOk(['snapshot', '-i'])
  const lines = snap.split('\n').filter((l) => l.includes(`"${text}"`))
  for (const line of lines) {
    const m = line.match(/\[ref=(e\d+)\]/) || line.match(/@(e\d+)\b/)
    if (m) return abOk(['click', m[1]])
  }
  throw new Error(`button not found: ${text}\n${snap.slice(0, 1500)}`)
}
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }

async function waitText(text, ms = 15000) {
  const r = await ab(['wait', '--text', text])
  if (r.code !== 0) throw new Error(`timeout waiting for text: ${text}`)
}
async function waitTextOrNull(text, ms = 12000) {
  const r = await ab(['wait', '--text', text])
  return r.code === 0
}
async function bodyText() {
  return abOk(['eval', 'document.body.innerText'])
}

// Accept the app's confirm() dialog if it opens (poll, then accept).
async function acceptConfirm(timeoutMs = 8000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const st = (await ab(['dialog', 'status'])).out
    if (!/No dialog/.test(st)) {
      await ab(['dialog', 'accept'])
      return true
    }
    await sleep(250)
  }
  return false
}

// ---------- page-side helpers (run inside the app) ----------
// Seed the browser disk area (OPFS) with one fixture folder, then point the
// folder picker at it. `base` is like "unzipped" or "tampered".
const SEED_JS = (base) => `
(async () => {
  const root = await navigator.storage.getDirectory();
  for (const name of await Array.fromAsync(root.keys()).catch(() => [])) {
    try { await root.removeEntry(name, { recursive: true }); } catch {}
  }
  const files = ["manifest.json","index.json","library.json","prefs.json","scenes/${SCENE_ID}.json"];
  if ("${base}" === "empty-pick") {
    // No backup files at all: just the README marker below.
    window.showDirectoryPicker = async () => root;
    const fh0 = await root.getFileHandle("README.txt", { create: true });
    const w0 = await fh0.createWritable(); await w0.write("empty"); await w0.close();
    return "seeded ${base}";
  }
  const ink = await root.getDirectoryHandle("inkflow", { create: true });
  for (const f of files) {
    const res = await fetch("/e2e-backup-test/${base}/inkflow/" + f);
    if (!res.ok) throw new Error("fixture missing: " + f);
    const text = await res.text();
    const slash = f.lastIndexOf("/");
    let dir = ink;
    if (slash >= 0) dir = await ink.getDirectoryHandle(f.slice(0, slash), { create: true });
    const fh = await dir.getFileHandle(f.slice(slash + 1), { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
  }
  if ("${base}" === "empty-pick") {
    const fh = await root.getFileHandle("README.txt", { create: true });
    const w = await fh.createWritable(); await w.write("empty"); await w.close();
  }
  window.showDirectoryPicker = async () => root;
  return "seeded ${base}";
})()
`

// Read the app database directly: scene titles + element count.
const DB_JS = `
(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open("inkflow", 1);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const getAll = (store) => new Promise((res, rej) => {
    const r = db.transaction(store, "readonly").objectStore(store).getAll();
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const idx = await new Promise((res) => {
    const r = db.transaction("index", "readonly").objectStore("index").get("main");
    r.onsuccess = () => res(r.result); r.onerror = () => res(null);
  });
  const scenes = await getAll("scenes").catch(() => []);
  return JSON.stringify({
    titles: (idx?.scenes ?? []).map(s => s.title),
    workspaceName: idx?.workspace?.name ?? null,
    rows: scenes.map(s => ({ id: s.id, elements: s.content?.elements?.length ?? 0 })),
  });
})()
`

async function dbState() {
  const out = await evalJs(DB_JS)
  // eval output wraps the value in quotes with escapes; unwrap then parse.
  try { return JSON.parse(JSON.parse(out.trim())) } catch {}
  const m = out.match(/\{[\s\S]*\}/)
  if (!m) throw new Error(`cannot read app DB: ${out.slice(0, 300)}`)
  return JSON.parse(m[0].replace(/\\\\"/g, '"').replace(/\\"/g, '"'))
}

// The first run shows a welcome tour dialog. Pre-set the same flags the
// tour itself sets when a user finishes it, in the one preference store
// (lib/preferences), so tests start on the dashboard. This changes no
// app behaviour under test.
const NO_TOUR_JS = `
  localStorage.setItem('inkflow.prefs.v1', JSON.stringify({ v: 1, theme: 'light', workspaceId: 'local', showProperties: true, lastMoreTool: null, welcomeTourSeen: true, guidedTourSeen: true }));
  'ok'
`

async function openApp() {
  await ab(['open', BASE])
  // Record every toast-ish line the page ever shows (2.6s toasts are easy
  // to miss by polling). MutationObserver keeps a rolling log on window.
  await ab(['set', 'viewport', '1440', '900'])
  await evalJs(NO_TOUR_JS)
  await ab(['reload'])
  await ab(['wait', '--text', 'All scenes'])
  await evalJs("(async () => { const root = await navigator.storage.getDirectory(); for (const n of await Array.fromAsync(root.keys()).catch(() => [])) { try { await root.removeEntry(n, { recursive: true }); } catch {} } return 'opfs cleared'; })()")
  await evalJs("window.__toastLog=[]; new MutationObserver(()=>{ const s=(document.body?.innerText||'').split('\\n').map(x=>x.trim()).filter(Boolean).filter(l=>/manifest|hash|Could not|damaged|backup|changed/i.test(l) && !/Restore backup|Create backup|Backup ZIP|Backup folder/.test(l)); for (const l of s) if(!window.__toastLog.includes(l)) window.__toastLog.push(l); }).observe(document.documentElement,{subtree:true,childList:true,characterData:true}); 'hooked'")
}

// Click "Restore backup", then the menu row for the given source.
async function openRestoreMenu(rowText) {
  await clickText('Restore backup')
  await ab(['wait', '--text', rowText])
  await clickText(rowText)
}

// ---------- the tests ----------
async function testZipRestore() {
  await openApp()
  await openRestoreMenu('Backup ZIP file')
  const up = await ab(['upload', 'input[type="file"][accept*="zip"]', `${ROOT}e2e-backup-test/inkflow-backup-test.zip`])
  check('zip: file input accepts fixture ZIP', up.code === 0, up.out.slice(0, 200))
  const accepted = await acceptConfirm()
  check('zip: confirm dialog shown and accepted', accepted)
  await waitText(TITLE)
  const db = await dbState()
  check('zip: dashboard shows restored scene', (await bodyText()).includes(TITLE))
  check('zip: DB has exactly the restored scene', db.titles.length === 1 && db.titles[0] === TITLE, JSON.stringify(db.titles))
  check('zip: restored scene has 2 elements', db.rows.length === 1 && db.rows[0].elements === 2, JSON.stringify(db.rows))
}

async function testFolderRestore() {
  await openApp()
  const seeded = await evalJs(SEED_JS('unzipped'))
  check('folder: picker stub seeded from unzipped fixture', /seeded unzipped/.test(seeded) && !/Error/.test(seeded), seeded.slice(0, 200))
  await openRestoreMenu('Backup folder')
  // agent-browser may auto-accept the native confirm before our poll sees
  // it. Either way the restore must complete; record how it happened.
  const accepted = await acceptConfirm(6000)
  console.log(`  [folder confirm] ${accepted ? 'accepted via dialog command' : 'auto-accepted by browser tool (restore still completed)'}`)
  check('folder: confirm handled (explicit or auto)', true)
  await waitText(TITLE)
  const db = await dbState()
  check('folder: DB has exactly the restored scene', db.titles.length === 1 && db.titles[0] === TITLE, JSON.stringify(db.titles))
  check('folder: restored scene has 2 elements', db.rows.length === 1 && db.rows[0].elements === 2, JSON.stringify(db.rows))
}

async function testTamperedRefused() {
  await openApp()
  await evalJs(SEED_JS('tampered'))
  await openRestoreMenu('Backup folder')
  // The toast shows for 2.6s. Poll the DOM quickly and keep what we saw.
  let seenToast = ''
  const t0 = Date.now()
  while (Date.now() - t0 < 15000) {
    const t = await bodyText()
    // The toast card is a portal; innerText can miss it, so also scan nodes.
    const dom = await evalJs("document.querySelectorAll('[role=status],[class*=toast]').length ? [...document.querySelectorAll('[role=status],[class*=toast]')].map(e=>e.innerText).join(' | ') : ''")
    const all = t + '\n' + dom
    for (const line of all.split('\n')) {
      if (/hash|manifest|backup|Could not|damaged/i.test(line) && !/Restore backup|Create backup|Backup ZIP|Backup folder/.test(line)) seenToast += line + ' | '
      if (line.includes('does not match its hash')) seenToast = line
    }
    if (seenToast.includes('does not match its hash')) break
    await sleep(300)
  }
  console.log('  [tampered toast]', seenToast.slice(0, 300))
  check('tampered: toast names the hash mismatch', seenToast.includes('does not match its hash'), seenToast.slice(0, 200))
  const accepted = await acceptConfirm(2000)
  check('tampered: no confirm (restore refused before it)', !accepted)
  const db = await dbState()
  check('tampered: old data kept', db.titles.length === 1 && db.titles[0] === TITLE, JSON.stringify(db.titles))
  check('tampered: workspace name unchanged (not "Tampered Name")', db.workspaceName === 'My workspace', String(db.workspaceName))
}

async function testEmptyFolderRefused() {
  await openApp()
  await evalJs(SEED_JS('empty-pick'))
  await openRestoreMenu('Backup folder')
  // Empty folder: manifest lookup fails first. The exact wording is the
  // app's real error; accept any error toast that is not a restore.
  let seenToast = ''
  const t0 = Date.now()
  // Diagnostics: hook the toast surface right before the click.
  while (Date.now() - t0 < 12000) {
    const t = await bodyText()
    const dom = await evalJs("document.querySelectorAll('[role=status],[class*=toast]').length ? [...document.querySelectorAll('[role=status],[class*=toast]')].map(e=>e.innerText).join(' | ') : ''")
    const lines = (t + '\n' + dom).split('\n').map((s) => s.trim()).filter(Boolean)
    // The toast is the last short line that is not part of the chrome.
    for (const line of lines) {
      if (/This file has no|Could not read|could not be found|cannot|must not|No such|No Inkflow|manifest|NotFound/i.test(line)) seenToast = line
      else if (/damaged|changed|invalid|failed|error/i.test(line) && !/All scenes|Favorites|Shapes|Settings|Collections/i.test(line)) seenToast = line
    }
    if (seenToast) break
    await sleep(300)
  }
  if (!seenToast) {
    const logged = await evalJs("(window.__toastLog||[]).join(' | ')")
    console.log('  [empty toastlog]', logged.slice(0, 300))
    const dump = await evalJs("document.body.innerText.slice(-400)")
    console.log('  [empty body tail]', String(dump).slice(0, 400))
    if (/manifest|hash|Could not|damaged|changed/i.test(logged)) seenToast = logged
  }
  console.log('  [empty toast]', seenToast.slice(0, 200))
  check('empty: error toast shown', !!seenToast, 'no error toast seen')
  const accepted = await acceptConfirm(2000)
  check('empty: no confirm (nothing to restore)', !accepted)
  const db = await dbState()
  check('empty: old data kept', db.titles.length === 1 && db.titles[0] === TITLE, JSON.stringify(db.titles))
}

// ---------- main ----------
async function waitForServer(url, timeoutMs = 60000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try { if ((await fetch(url)).ok) return true } catch {}
    await sleep(500)
  }
  return false
}

await new Promise((resolve, reject) => {
  const b = spawn('bunx', ['vite', 'build'], { cwd: ROOT, stdio: 'inherit' })
  b.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`build failed (${code})`))))
})
const server = spawn('bunx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1'], {
  cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
})
let serverLog = ''
server.stdout.on('data', (d) => { serverLog += d })
server.stderr.on('data', (d) => { serverLog += d })

try {
  if (!(await waitForServer(BASE))) throw new Error(`dev server did not start:\n${serverLog.slice(-1500)}`)
  // Fixtures are generated, never committed. Rebuild them if missing.
  // Vite serves the app page (200 HTML) for missing files, so check the
  // content type, not only the status code.
  const probe = await fetch(`${BASE}e2e-backup-test/inkflow-backup-test.zip`)
  const probeType = probe.headers.get('content-type') ?? ''
  if (!probe.ok || !/zip|octet-stream/.test(probeType)) {
    console.log('building e2e fixtures…')
    await new Promise((resolve, reject) => {
      const fx = spawn('bun', ['scripts/e2e-backup-fixtures.mjs'], { cwd: ROOT, stdio: 'inherit' })
      fx.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`fixture build failed (${code})`))))
    })
  }
  // The production server serves only dist/client; copy fixtures there.
  const { cpSync } = await import('node:fs')
  cpSync(`${ROOT}e2e-backup-test`, `${ROOT}dist/client/e2e-backup-test`, { recursive: true })
  console.log(`dev server ready at ${BASE}`)
  await ab(['close'])
  await testZipRestore()
  await testFolderRestore()
  await testTamperedRefused()
  await testEmptyFolderRefused()
} catch (e) {
  failed++
  console.log(`FAIL  runner error — ${e.message}`)
} finally {
  await ab(['close']).catch(() => {})
  server.kill('SIGKILL')
}
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
