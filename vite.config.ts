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
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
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
    tanstackStart(),
    react(),
  ],
})
