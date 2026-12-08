/// <reference types="vitest/config" />
import adapter from '@sveltejs/adapter-vercel'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
import { sveltekit } from '@sveltejs/kit/vite'
import tailwindcss from '@tailwindcss/vite'
import dotenv from 'dotenv'
import { defineConfig } from 'vite'
import { cspDirectives } from './src/lib/shared/securityHeaders.ts'

dotenv.config()

export default defineConfig(({ command, isPreview }) => ({
  plugins: [
    sveltekit({
      // The Content-Security-Policy: see src/lib/shared/securityHeaders.ts.
      csp: {
        mode: 'nonce',
        directives: cspDirectives(command === 'serve' && !isPreview),
      },
      // Consult https://kit.svelte.dev/docs/integrations#preprocessors
      // for more information about preprocessors
      preprocess: vitePreprocess(),
      compilerOptions: { runes: true },
      // adapter-auto only supports some environments, see https://kit.svelte.dev/docs/adapter-auto for a list.
      // If your environment is not supported or you settled on a specific environment, switch out the adapter.
      // See https://kit.svelte.dev/docs/adapters for more information about adapters.
      adapter: adapter(),

      version: {
        // Lets a tab notice it is running older code than the server: SvelteKit
        // polls _app/version.json this often and flips `updated.current`, which
        // StaleClientBanner.svelte turns into a reload prompt. `version.name`
        // defaults to a build timestamp, so it changes on every deploy.
        pollInterval: 300000,
      },
    }),
    tailwindcss(),
  ],
  server: { watch: { ignored: ['**/__tests__/**', '**/cypress/**'] } },
  // Vitest reads its settings from here, so tests compile Svelte, TypeScript
  // and `#lib/*` imports exactly the way the app does. See "Writing unit
  // tests" in README.md.
  test: {
    // Set for novices over speed: every test file imports what it uses
    // (`import { describe, it, expect, vi } from 'vitest'`) rather than relying
    // on magic globals, and every test starts from clean mocks, so a
    // `mockReturnValue` in one test can never leak into the next.
    globals: false,
    mockReset: true, // vi.fn(impl) goes back to impl; vi.fn() returns undefined
    restoreMocks: true, // vi.spyOn(obj, 'method') goes back to the real method
    unstubGlobals: true, // undoes vi.stubGlobal
    unstubEnvs: true, // undoes vi.stubEnv
    // A project, like admin's, so the browser condition below applies only to
    // tests and never to the app's own dev server or build.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          // Component tests mount Svelte in a simulated browser (jsdom), which
          // needs Svelte's browser build, not the server one Node would pick.
          environment: 'jsdom',
          include: ['__tests__/**/*.test.ts'],
          setupFiles: ['__tests__/setup.ts'],
        },
        resolve: { conditions: ['browser'] },
      },
    ],
  },
}))
