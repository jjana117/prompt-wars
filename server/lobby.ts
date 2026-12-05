// Socket.IO wiring for the lobby: create/join/rejoin rooms, ready-up, customize robots, start the match.

import type { Server, Socket } from 'socket.io'
import type { ClientToServerEvents, JoinedPayload, Result, RoomState, ServerToClientEvents } from '../shared/protocol.ts'
import { RoomError, type Player, type Room, type RoomManager, type Seat } from './rooms.ts'

export interface SocketData {
  roomCode?: string
  playerId?: string
}

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>

export interface LobbyOptions {
  /** How long a disconnected player keeps their lobby seat. */
  lobbyGraceMs?: number
  /** How long a room survives mid-game with nobody connected. */
  gameGraceMs?: number
  /** Hook for the game logic: called once when the host starts a match. */
  onGameStart?: (room: RoomState) => void
  /** Called when the room is deleted so room-scoped match state can be cleaned up. */
  onRoomEmpty?: (roomCode: string) => void
}

const channel = (code: string) => `room:${code}`

export function registerLobby(io: GameServer, rooms: RoomManager, options: LobbyOptions = {}): void {
  const lobbyGraceMs = options.lobbyGraceMs ?? 30_000
  const gameGraceMs = options.gameGraceMs ?? 120_000
  const removalTimers = new Map<string, NodeJS.Timeout>()

  const broadcast = (room: Room) => io.to(channel(room.code)).emit('room:state', rooms.toPublic(room))

  const cancelRemoval = (playerId: string) => {
    clearTimeout(removalTimers.get(playerId))
    removalTimers.delete(playerId)
  }

  /** The seat this socket currently occupies, if any. */
  const seatOf = (socket: GameSocket): Seat | null => {
    const { roomCode, playerId } = socket.data
    if (!roomCode || !playerId) return null
    const room = rooms.getRoom(roomCode)
    const player = room?.players.get(playerId)
    if (!room || !player || player.socketId !== socket.id) return null
    return { room, player }
  }

  const attach = (socket: GameSocket, room: Room, player: Player) => {
    cancelRemoval(player.id)
    player.socketId = socket.id
    player.connected = true
    socket.data.roomCode = room.code
    socket.data.playerId = player.id
    void socket.join(channel(room.code))
  }

  const detach = (socket: GameSocket) => {
    if (socket.data.roomCode) void socket.leave(channel(socket.data.roomCode))
    socket.data.roomCode = undefined
    socket.data.playerId = undefined
  }

  const leave = (socket: GameSocket) => {
    const seat = seatOf(socket)
    detach(socket)
    if (!seat) return
    cancelRemoval(seat.player.id)
    const room = rooms.removePlayer(seat.room, seat.player.id)
    if (room) broadcast(room)
    else options.onRoomEmpty?.(seat.room.code)
  }

  const joined = (socket: GameSocket, { room, player }: Seat): Result<JoinedPayload> => {
    attach(socket, room, player)
    broadcast(room)
    return {
      ok: true,
      data: { session: { roomCode: room.code, playerId: player.id, token: player.token }, room: rooms.toPublic(room) },
    }
  }

  io.on('connection', (socket) => {
    /** Runs a handler, turning RoomErrors into `{ ok: false }` acks. */
    const handle = <T>(ack: unknown, fn: () => Result<T>) => {
      let result: Result<T>
      try {
        result = fn()
      } catch (err) {
        if (!(err instanceof RoomError)) console.error('[lobby]', err)
        result = { ok: false, error: err instanceof RoomError ? err.message : 'Something went wrong.' }
      }
      if (typeof ack === 'function') ack(result)
    }

    socket.on('room:create', (payload, ack) =>
      handle(ack, () => {
        leave(socket)
        return joined(socket, rooms.createRoom(payload?.nickname, payload?.look, socket.id))
      }),
    )

    socket.on('room:join', (payload, ack) =>
      handle(ack, () => {
        leave(socket)
        return joined(socket, rooms.joinRoom(payload?.roomCode, payload?.nickname, payload?.look, socket.id))
      }),
    )

    socket.on('room:rejoin', (payload, ack) =>
      handle(ack, () => {
        const seat = rooms.authenticate(payload?.roomCode, payload?.playerId, payload?.token)
        const current = seatOf(socket)
        if (current && current.player.id !== seat.player.id) leave(socket)
        // Same player open in another tab/device: that one loses the seat.
        const previous = seat.player.socketId && seat.player.socketId !== socket.id ? io.sockets.sockets.get(seat.player.socketId) : undefined
        if (previous) {
          detach(previous)
          previous.emit('session:ended', 'You joined from another tab or device.')
        }
        return joined(socket, seat)
      }),
    )

    socket.on('room:leave', () => leave(socket))

    socket.on('room:kick', (targetId) => {
      const seat = seatOf(socket)
      if (!seat || typeof targetId !== 'string') return
      try {
        const target = rooms.kick(seat.room, seat.player.id, targetId)
        cancelRemoval(target.id)
        const targetSocket = target.socketId ? io.sockets.sockets.get(target.socketId) : undefined
        if (targetSocket) {
          detach(targetSocket)
          targetSocket.emit('session:ended', 'The host removed you from the room.')
        }
        broadcast(seat.room)
      } catch (err) {
        if (!(err instanceof RoomError)) console.error('[lobby]', err)
      }
    })

    socket.on('player:update', (payload, ack) =>
      handle(ack, () => {
        const seat = seatOf(socket)
        if (!seat) throw new RoomError("You're not in a room.")
        rooms.updatePlayer(seat.room, seat.player, { nickname: payload?.nickname, look: payload?.look })
        broadcast(seat.room)
        return { ok: true, data: null }
      }),
    )

    socket.on('player:ready', (ready) => {
      const seat = seatOf(socket)
      if (!seat) return
      rooms.setReady(seat.room, seat.player, ready === true)
      broadcast(seat.room)
    })

    socket.on('game:start', (ack) =>
      handle(ack, () => {
        const seat = seatOf(socket)
        if (!seat) throw new RoomError("You're not in a room.")
        rooms.startGame(seat.room, seat.player.id)
        const state = rooms.toPublic(seat.room)
        io.to(channel(seat.room.code)).emit('game:started', state)
        broadcast(seat.room)
        options.onGameStart?.(state)
        return { ok: true, data: null }
      }),
    )

    socket.on('disconnect', () => {
      const seat = seatOf(socket)
      if (!seat) return
      const { room, player } = seat
      player.connected = false
      player.socketId = null
      broadcast(room)

      const grace = room.phase === 'lobby' ? lobbyGraceMs : gameGraceMs
      removalTimers.set(
        player.id,
        setTimeout(() => {
          removalTimers.delete(player.id)
          if (player.connected || rooms.getRoom(room.code) !== room) return
          if (room.phase === 'lobby') {
            const remaining = rooms.removePlayer(room, player.id)
            if (remaining) broadcast(remaining)
            else options.onRoomEmpty?.(room.code)
          } else if ([...room.players.values()].every((p) => !p.connected)) {
            // Mid-game players keep their robot; the room is dropped once everybody is gone.
            rooms.deleteRoom(room)
            options.onRoomEmpty?.(room.code)
          }
        }, grace),
      )
    })
  })
}
