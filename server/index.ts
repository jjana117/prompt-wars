import express from 'express'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { Server } from 'socket.io'
import type { ServerConfig } from '../shared/protocol.ts'
import { channel, registerLobby, type GameServer } from './lobby.ts'
import { initSandbox } from './fight/adapters/CodeSandbox.ts'
import { findJunie, JuniePlanner } from './fight/adapters/JuniePlanner.ts'
import { getLanAddress, getPublicUrl, setTunnelUrl } from './network.ts'
import { QuizCoordinator } from './quiz/QuizCoordinator.ts'
import { registerQuizHandlers } from './quiz/registerQuizHandlers.ts'
import { RoomManager } from './rooms.ts'
import { openTunnel } from './tunnel.ts'

const PORT = Number(process.env.PORT ?? 3001)
// `npm start` passes --production: the server then also serves the built client from dist/.
const SERVE_CLIENT = process.argv.includes('--production')
// --tunnel opens a Cloudflare tunnel so phones on other networks can join (no PUBLIC_URL needed).
// --open opens the host screen in the browser and creates a room. `npm run host` uses both.
const TUNNEL = process.argv.includes('--tunnel')
const OPEN_BROWSER = process.argv.includes('--open')
// Where the game page is served: this server in production, the Vite dev server otherwise.
const CLIENT_PORT = SERVE_CLIENT ? PORT : Number(process.env.CLIENT_PORT ?? 5173)
const envInt = (name: string) => (process.env[name] ? Number(process.env[name]) : undefined)

const rooms = new RoomManager({
  maxRooms: envInt('MAX_ROOMS'),
  minPlayers: envInt('MIN_PLAYERS'),
  maxPlayers: envInt('MAX_PLAYERS'),
  matchRules: {
    ...(envInt('STRATEGY_SECONDS') && { strategyMs: envInt('STRATEGY_SECONDS')! * 1000 }),
    ...(envInt('QUIZ_EVERY_BEATS') !== undefined && { quizEveryBeats: envInt('QUIZ_EVERY_BEATS')! }),
    ...(envInt('BEAT_MS') && { beatMs: envInt('BEAT_MS')! }),
  },
})

const app = express()

app.get('/api/config', (_req, res) => {
  const config: ServerConfig = { publicUrl: getPublicUrl(), lanAddress: getLanAddress() }
  res.json(config)
})

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.rooms.size })
})

if (SERVE_CLIENT) {
  const dist = fileURLToPath(new URL('../dist', import.meta.url))
  if (!existsSync(dist)) {
    console.error('[server] dist/ not found. Run `npm run build` first.')
    process.exit(1)
  }
  app.use(express.static(dist))
  // Client-side routes (e.g. /?room=ABCD) fall back to the SPA.
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next()
    res.sendFile('index.html', { root: dist })
  })
}

const httpServer = createServer(app)
const io: GameServer = new Server(httpServer)
const quizzes = new QuizCoordinator({
  publish: (roomCode, state) => {
    io.to(channel(roomCode)).emit('quiz:state', state)
    // Brain Boost reward: the first correct player gets bonus HP.
    if (state?.status === 'completed' && state.result.firstCorrectPlayerId) {
      lobby.awardQuizReward(roomCode, state.roundId, state.result.firstCorrectPlayerId)
    }
  },
})

// Junie turns each player's prompt into their robot's plan. Set JUNIE_ENABLED=false to always use the local rules.
const junieCommand = process.env.JUNIE_ENABLED === 'false' ? null : findJunie()
// The WebAssembly sandbox that runs the robot code Junie writes.
if (junieCommand) await initSandbox()
const junie = junieCommand ? new JuniePlanner({ command: junieCommand, timeoutMs: envInt('JUNIE_TIMEOUT_MS') }) : null
console.log(
  junie
    ? `[junie] Junie writes robot code from players' orders (${junieCommand})`
    : '[junie] Junie CLI not found (or disabled): robots use the local planner. Set JUNIE_PATH to enable Junie.',
)

registerQuizHandlers(io, rooms, quizzes)
const lobby = registerLobby(io, rooms, {
  onGameStart: (room) => {
    console.log(`[lobby] Room ${room.code} started a match with ${room.players.length} players`)
  },
  // Every few beats the battle pauses for a Brain Boost quiz on the phones of players still standing, then resumes.
  onQuizBreak: (roomCode, playerIds, resume) => quizzes.runRound(roomCode, playerIds, resume),
  onBattleEnd: (roomCode) => quizzes.stopRoom(roomCode),
  onRoomClosed: (roomCode) => quizzes.stopRoom(roomCode),
  planWithJunie: junie ? (request) => junie.plan(request) : undefined,
})

httpServer.listen(PORT, async () => {
  console.log(`[server] Game server listening on port ${PORT}`)
  if (TUNNEL && !process.env.PUBLIC_URL) {
    try {
      const tunnel = await openTunnel(CLIENT_PORT)
      setTunnelUrl(tunnel.url)
    } catch (error) {
      console.warn(`[tunnel] Could not open the tunnel (${(error as Error).message}). Players on the same Wi-Fi can still join.`)
    }
  }

  const lan = getLanAddress()
  const publicUrl = getPublicUrl()
  const hostScreen = `http://localhost:${CLIENT_PORT}`
  if (publicUrl) console.log(`[server] Game address (works from anywhere): ${publicUrl}`)
  if (lan) console.log(`[server] Same Wi-Fi only: http://${lan}:${CLIENT_PORT}`)
  console.log(`[server] On this computer: ${hostScreen}`)
  // Open the host screen on the public address, so the link in the address bar works for everyone.
  if (OPEN_BROWSER) {
    const url = `${publicUrl ?? hostScreen}/?host`
    console.log(`[server] Opening the host screen: ${url}`)
    openInBrowser(url)
  }
})

httpServer.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.error(`[server] Port ${PORT} is already in use. Is Prompt Wars already running? Close it or set PORT to another number.`)
  process.exit(1)
})

function openInBrowser(url: string) {
  const [command, args] =
    process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]]
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {
    console.log(`[server] Open ${url} in your browser to host the game.`)
  }).unref()
}
