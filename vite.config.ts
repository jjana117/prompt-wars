import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const gameServer = `http://localhost:${env.PORT || 3001}`
  const publicHost = env.PUBLIC_URL ? new URL(env.PUBLIC_URL).hostname : undefined

  return {
    plugins: [react()],
    server: {
      // Listen on the local network so phones on the same Wi-Fi can open the dev server.
      host: true,
      // Allow common tunnel domains (and PUBLIC_URL's host) so players on other networks can join.
      allowedHosts: [...(publicHost ? [publicHost] : []), '.ngrok-free.app', '.ngrok.app', '.trycloudflare.com'],
      // Phones talk to one address; Vite forwards API and WebSocket traffic to the game server.
      proxy: {
        '/api': gameServer,
        '/socket.io': { target: gameServer, ws: true },
      },
    },
  }
})
