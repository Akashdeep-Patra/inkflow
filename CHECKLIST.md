# Inkflow — Local-first + PWA Checklist

## Local-first storage
- [x] StorageProvider interface (IndexedDB + FileSystem)
- [x] IndexedDbStorage provider
- [x] FileSystemStorage provider (File System Access API)
- [x] Persist directory handle in IndexedDB
- [x] api.ts shim backed by storage (no server)
- [x] main.tsx loads from storage, no session/login
- [x] Dashboard uses storage
- [x] Editor uses storage
- [x] Comments via storage
- [x] Storage folder picker in Settings
- [ ] Migrate existing cloud data (export/import)
- [ ] Conflict handling for two tabs

## PWA
- [x] manifest.webmanifest
- [x] App icons (192, 512, 180, 32, 16)
- [x] theme-color and apple-touch-icon in index.html
- [x] Service worker (offline cache)
- [x] Service worker registration in main.tsx
- [x] Brand logo icon generated

## Cleanup
- [ ] Remove worker/backend code
- [ ] Remove auth env vars
- [ ] Update docs

## Removed (server-only)
- Multi-user members, invites, API keys, logs, presence, share links (no backend)