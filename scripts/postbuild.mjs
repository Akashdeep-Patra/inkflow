import { readdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The uploader accepts dedicated public output, without metadata/source maps.
function clean(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.name.startsWith('.') || entry.name.endsWith('.map'))
      rmSync(path, { recursive: true, force: true })
    else if (entry.isDirectory()) clean(path)
  }
}
clean(new URL('../dist', import.meta.url).pathname)
// Strip dangling sourceMappingURL comments left after .map cleanup.
function stripMaps(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) stripMaps(path)
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs') || entry.name.endsWith('.cjs')) {
      const src = readFileSync(path, 'utf8')
      const out = src.replace(/\/\/# sourceMappingURL=.*$/gm, '')
      if (out !== src) writeFileSync(path, out)
    }
  }
}
stripMaps(new URL('../dist', import.meta.url).pathname)
