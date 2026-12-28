# Backup, restore and `.inkflow` files

## Backup ZIP

Sidebar button **Create backup** makes one ZIP with all local data:

- `inkflow/manifest.json` - app name, date, file hashes, checksum, counts
- `inkflow/index.json` - workspaces, collections, scene list, settings
- `inkflow/scenes/<id>.json` - every scene with its elements
- `inkflow/comments/<sceneId>.json` - comments per scene
- `inkflow/library.json` - saved shape packs
- `inkflow/prefs.json` - local preferences (theme, tour flags, workspace)

The layout matches the app's on-disk folder, so the user can unzip the file
and select that folder as the backup folder. Then the app reads it directly.

Each file gets a SHA-256 hash in the manifest. The manifest also has a
checksum over all file hashes. On restore the app recomputes both. If one
differs, the restore stops. This finds damage and edits, but it is not a
secret-key signature.

## Restore

- **Restore backup** in the sidebar opens a ZIP. The app checks the hashes,
  then replaces all local scenes, comments, shape packs, settings and
  preferences, and reloads.
- **Restore from folder** in the dashboard restore menu does the same from a selected folder.

Code: `src/client/lib/backup.ts` (payload, hashes), `src/client/lib/zip.ts`
(ZIP reader and writer), `api.exportBackup` and `api.restoreBackup`.

## Scene files

Scenes save as `.inkflow` files. The file is JSON with `type: "inkflow"`,
`app: "Inkflow"` and `format: 1`, plus the elements and app state. The import
dialog also accepts `.excalidraw` and `.json` files.
