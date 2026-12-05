import { io, type Socket } from 'socket.io-client'
import type { ClientToServerEvents, Result, ServerToClientEvents } from '../../shared/protocol.ts'

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>

// Same origin: in dev Vite proxies /socket.io to the game server, in production the server serves the page.
export const socket: GameSocket = io()

export const REQUEST_TIMEOUT_MS = 8000

export class NetworkError extends Error {
  constructor() {
    super("Couldn't reach the game server. Check your connection and try again.")
  }
}

/** Awaits a server ack; throws NetworkError if the server doesn't answer in time. */
export async function request<T>(send: (s: GameSocket) => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await send(socket.timeout(REQUEST_TIMEOUT_MS) as GameSocket)
  } catch {
    throw new NetworkError()
  }
}
