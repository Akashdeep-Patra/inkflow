import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * TanStack Start + Cloudflare Workers. The framework owns routing
 * (src/routes file routes), code-splitting and SSR; Tailwind v4 styles
 * everything; the Cloudflare plugin runs the dev server in workerd.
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
  build: {
    // The Sites uploader takes one module file, so the worker bundle must
    // be a single self-contained file (no ./assets/* chunk imports,
    // which Cloudflare rejects as missing modules on upload).
    rollupOptions: {
      output: {
        manualChunks: undefined,
        inlineDynamicImports: true,
      },
    },
  },
  plugins: [
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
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
