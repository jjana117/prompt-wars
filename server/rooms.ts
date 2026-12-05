// Room/lobby state. Pure logic with no networking, so it can be unit-tested.

import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  DEFAULT_MAX_PLAYERS,
  DEFAULT_MIN_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  normalizeRoomCode,
  sanitizeNickname,
  type RoomPhase,
  type RoomState,
} from '../shared/protocol.ts'
import { isRobotLook, type RobotLook } from '../shared/robots.ts'

/** An error whose message is safe to show to the player. */
export class RoomError extends Error {}

export interface Player {
  id: string
  token: string
  nickname: string
  look: RobotLook
  ready: boolean
  connected: boolean
  socketId: string | null
}

export interface Room {
  code: string
  phase: RoomPhase
  hostId: string
  /** Insertion order = join order. */
  players: Map<string, Player>
  createdAt: number
}

export interface RoomManagerOptions {
  maxRooms?: number
  minPlayers?: number
  maxPlayers?: number
}

export interface Seat {
  room: Room
  player: Player
}

export class RoomManager {
  readonly rooms = new Map<string, Room>()
  readonly maxRooms: number
  readonly minPlayers: number
  readonly maxPlayers: number

  constructor(options: RoomManagerOptions = {}) {
    this.maxRooms = options.maxRooms ?? 100
    this.minPlayers = options.minPlayers ?? DEFAULT_MIN_PLAYERS
    this.maxPlayers = options.maxPlayers ?? DEFAULT_MAX_PLAYERS
  }

  createRoom(nickname: unknown, look: unknown, socketId: string | null = null): Seat {
    if (this.rooms.size >= this.maxRooms) {
      throw new RoomError('The server is full right now. Please try again in a few minutes.')
    }
    const player = this.newPlayer(nickname, look, socketId)
    const room: Room = {
      code: this.generateCode(),
      phase: 'lobby',
      hostId: player.id,
      players: new Map([[player.id, player]]),
      createdAt: Date.now(),
    }
    this.rooms.set(room.code, room)
    return { room, player }
  }

  joinRoom(roomCode: unknown, nickname: unknown, look: unknown, socketId: string | null = null): Seat {
    const room = this.requireRoom(roomCode)
    if (room.phase !== 'lobby') throw new RoomError('That game has already started.')
    if (room.players.size >= this.maxPlayers) throw new RoomError('That room is full.')
    const player = this.newPlayer(nickname, look, socketId)
    this.assertNicknameFree(room, player.nickname)
    room.players.set(player.id, player)
    return { room, player }
  }

  /** Verifies a stored session (used for reconnecting). */
  authenticate(roomCode: unknown, playerId: unknown, token: unknown): Seat {
    const room = this.requireRoom(roomCode)
    const player = typeof playerId === 'string' ? room.players.get(playerId) : undefined
    if (!player || typeof token !== 'string' || !safeEqual(player.token, token)) {
      throw new RoomError('Your seat in that room is no longer available.')
    }
    return { room, player }
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(code)
  }

  /** Removes a player. Returns the room, or null if the room was deleted because it became empty. */
  removePlayer(room: Room, playerId: string): Room | null {
    room.players.delete(playerId)
    if (room.players.size === 0) {
      this.rooms.delete(room.code)
      return null
    }
    if (room.hostId === playerId) {
      const players = [...room.players.values()]
      room.hostId = (players.find((p) => p.connected) ?? players[0]).id
    }
    return room
  }

  deleteRoom(room: Room): void {
    this.rooms.delete(room.code)
  }

  updatePlayer(room: Room, player: Player, patch: { nickname?: unknown; look?: unknown }): void {
    if (patch.look !== undefined) {
      if (room.phase !== 'lobby') throw new RoomError('You can only change your robot in the lobby.')
      if (!isRobotLook(patch.look)) throw new RoomError('Invalid robot design.')
    }
    let nickname: string | undefined
    if (patch.nickname !== undefined) {
      nickname = this.validNickname(patch.nickname)
      this.assertNicknameFree(room, nickname, player.id)
    }
    if (patch.look !== undefined) player.look = { ...(patch.look as RobotLook) }
    if (nickname !== undefined) player.nickname = nickname
  }

  setReady(room: Room, player: Player, ready: boolean): void {
    if (room.phase !== 'lobby') return
    player.ready = ready
  }

  /** Why the host can't start yet, or null if they can. */
  startBlocker(room: Room): string | null {
    if (room.phase !== 'lobby') return 'The game has already started.'
    const players = [...room.players.values()]
    if (players.length < this.minPlayers) return `Need at least ${this.minPlayers} players.`
    const offline = players.filter((p) => !p.connected)
    if (offline.length > 0) return `Waiting for ${offline.map((p) => p.nickname).join(', ')} to reconnect.`
    const notReady = players.filter((p) => p.id !== room.hostId && !p.ready)
    if (notReady.length > 0) return `Waiting for ${notReady.map((p) => p.nickname).join(', ')} to be ready.`
    return null
  }

  startGame(room: Room, requesterId: string): void {
    if (room.hostId !== requesterId) throw new RoomError('Only the host can start the game.')
    const blocker = this.startBlocker(room)
    if (blocker) throw new RoomError(blocker)
    room.phase = 'in-game'
    for (const player of room.players.values()) player.ready = true
  }

  kick(room: Room, requesterId: string, targetId: string): Player {
    if (room.hostId !== requesterId) throw new RoomError('Only the host can remove players.')
    if (room.phase !== 'lobby') throw new RoomError('Players can only be removed in the lobby.')
    if (requesterId === targetId) throw new RoomError("You can't remove yourself.")
    const target = room.players.get(targetId)
    if (!target) throw new RoomError('That player is not in the room.')
    this.removePlayer(room, targetId)
    return target
  }

  toPublic(room: Room): RoomState {
    return {
      code: room.code,
      phase: room.phase,
      hostId: room.hostId,
      minPlayers: this.minPlayers,
      maxPlayers: this.maxPlayers,
      players: [...room.players.values()].map((p) => ({
        id: p.id,
        nickname: p.nickname,
        look: { ...p.look },
        ready: p.ready,
        connected: p.connected,
      })),
    }
  }

  private requireRoom(roomCode: unknown): Room {
    const code = normalizeRoomCode(roomCode)
    const room = code ? this.rooms.get(code) : undefined
    if (!room) throw new RoomError("Couldn't find a room with that code.")
    return room
  }

  private newPlayer(nickname: unknown, look: unknown, socketId: string | null): Player {
    if (!isRobotLook(look)) throw new RoomError('Invalid robot design.')
    return {
      id: randomUUID(),
      token: randomBytes(24).toString('base64url'),
      nickname: this.validNickname(nickname),
      look: { ...look },
      ready: false,
      connected: true,
      socketId,
    }
  }

  private validNickname(input: unknown): string {
    const nickname = sanitizeNickname(input)
    if (!nickname) throw new RoomError('Pick a nickname (1–16 characters).')
    return nickname
  }

  private assertNicknameFree(room: Room, nickname: string, exceptId?: string): void {
    const lower = nickname.toLowerCase()
    for (const p of room.players.values()) {
      if (p.id !== exceptId && p.nickname.toLowerCase() === lower) {
        throw new RoomError('Someone in this room already uses that nickname.')
      }
    }
  }

  private generateCode(): string {
    for (;;) {
      let code = ''
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]
      if (!this.rooms.has(code)) return code
    }
  }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}
