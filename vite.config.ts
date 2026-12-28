import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * TanStack Start app. The framework owns routing (src/routes file routes),
 * code-splitting and SSR; Tailwind v4 styles everything. The build makes a
 * client bundle and one self-contained server bundle that the local Bun
 * server imports.
 */
export default defineConfig(({ command }) => ({
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    // Two dev servers on one machine leave a browser tab talking to a
    // half-dead server whose hot-reload websocket fails. Fail with a clear
    // "port in use" message instead of moving to an unknown port.
    strictPort: true,
  },
  ssr: {
    // A compiled binary has no node_modules. Inline every server dependency
    // into the one page bundle so it runs from dist/server/server.js alone.
    noExternal: true,
    external: [],
  },
  build: {
    // The local server loads the server bundle as one file, so it must not
    // import ./assets/* chunks.
    rollupOptions: {
      output: {
        manualChunks: undefined,
        inlineDynamicImports: true,
      },
    },
  },
  plugins: [
    tailwindcss(),
    tanstackStart({
      router: {
        // Route components load as `?tsr-split=component` modules in dev.
        // This Vite version does not serve that virtual module, so the
        // page never finishes loading. Keep the split in the build and
        // load route components normally while developing.
        codeSplittingOptions: {
          defaultBehavior: command === 'build' ? [['component'], ['errorComponent'], ['notFoundComponent']] : [],
        },
      },
    }),
    // React Compiler: it memoizes components and hooks for us, so no one has
    // to hand-write useMemo/useCallback/memo for performance. It runs on the
    // client and the server build through the same transform.
    react({ compiler: true }),
  ],
}))
