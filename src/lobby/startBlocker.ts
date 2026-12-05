import type { RoomState } from '../../shared/protocol.ts'

/** Why the match can't start yet, or null. Mirrors RoomManager.startBlocker on the server (which has the final say). */
export function startBlocker(room: RoomState): string | null {
  if (!room.hostConnected) return 'Waiting for the host screen to reconnect.'
  if (room.players.length < room.minPlayers) return `Need at least ${room.minPlayers} players.`
  const offline = room.players.filter((p) => !p.connected)
  if (offline.length) return `Waiting for ${offline.map((p) => p.nickname).join(', ')} to reconnect.`
  const notReady = room.players.filter((p) => !p.ready)
  if (notReady.length) return `Waiting for ${notReady.map((p) => p.nickname).join(', ')} to be ready.`
  return null
}
