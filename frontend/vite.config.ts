/// <reference types="vitest" />
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

/** Port and allowed hosts are needed only to serve the app; vitest and `vite build` run without them. */
function serverOptions(mode: string) {
  // Process env (docker) takes priority over frontend/.env (local runs).
  const env = loadEnv(mode, process.cwd(), '')
  const port = env.FRONTEND_PORT
  const allowedHosts = env.ALLOWED_HOSTS
  if (!port || !/^\d+$/.test(port)) {
    throw new Error(`FRONTEND_PORT must be a port number, got "${port}"`)
  }
  if (!allowedHosts) {
    throw new Error('ALLOWED_HOSTS is required')
  }
  return {
    host: true,
    port: Number(port),
    allowedHosts: allowedHosts.split(','),
  }
}

// https://vite.dev/config/
export default defineConfig(({ command, mode, isPreview }) => {
  const serves = (command === 'serve' && mode !== 'test') || isPreview === true
  const server = serves ? serverOptions(mode) : undefined
  return {
    plugins: [
      react(),
    ],
    server: server && {
      ...server,
      watch: {
        usePolling: true,
      },
    },
    preview: server,
    test: {
      globals: true,
      testTimeout: 30000,
      environment: 'jsdom',
      setupFiles: './src/app/setupTests.ts',
      include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    },
  }
})
