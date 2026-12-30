import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import svgr from 'vite-plugin-svgr'
import path from 'path'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const webrtcBackend = env.VITE_API_BASE ?? 'http://localhost:7860'
  const javaBackend = env.VITE_JAVA_BACKEND ?? env.VITE_API_BASE ?? 'http://localhost:9090'
  const outboundBackend = env.VITE_OUTBOUND_API_BASE ?? 'http://localhost:7861'

  return {
    plugins: [react(), tailwindcss(), svgr()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      // In dev, proxy WebRTC routes so the browser uses relative URLs (no CORS preflight).
      // Vite forwards server-side to the actual backend, bypassing browser CORS restrictions.
      proxy: {
        '/start': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/sessions': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/api/offer': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/in/start': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/in/sessions': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/in/api/offer': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/auth': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/verify-otp': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/api/crypto': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/api/balance': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/api/feedback': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/api/transactions': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/api/loan_transaction': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/voiceprint': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/enrollment': { target: webrtcBackend, changeOrigin: true, secure: false },
        '/api/v1': { target: javaBackend, changeOrigin: true, secure: false },
        '/outbound': { target: outboundBackend, changeOrigin: true, secure: false },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      globals: false,
      environmentOptions: {
        jsdom: {
          url: 'http://localhost/',
        },
      },
    },
  }
})
