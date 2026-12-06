// Room/lobby state. Pure logic with no networking, so it can be unit-tested.
// A room is owned by a host screen (e.g. a laptop showing the QR code and the arena); players join from phones.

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
import { getPalette, isRobotLook, type RobotLook } from '../shared/robots.ts'
import { RoomError } from './errors.ts'
import {
  createMatch,
  DEFAULT_MATCH_RULES,
  disposeBrains,
  removeFighter,
  toPublicMatch,
  type FighterLook,
  type Match,
  type MatchRules,
} from './match.ts'
import { MAX_MAP_PLAYERS, MIN_MAP_PLAYERS } from './fight/maps.ts'

export { RoomError }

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
  hostToken: string
  hostSocketId: string | null
  hostConnected: boolean
  /** Insertion order = join order. */
  players: Map<string, Player>
  match: Match | null
  createdAt: number
}

export interface RoomManagerOptions {
  maxRooms?: number
  minPlayers?: number
  maxPlayers?: number
  matchRules?: Partial<MatchRules>
  now?: () => number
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
  readonly matchRules: MatchRules
  readonly now: () => number

  constructor(options: RoomManagerOptions = {}) {
    this.maxRooms = options.maxRooms ?? 100
    // Every arena is built for 2-6 players, so the limits stay within that range.
    this.minPlayers = Math.max(options.minPlayers ?? DEFAULT_MIN_PLAYERS, MIN_MAP_PLAYERS)
    this.maxPlayers = Math.min(options.maxPlayers ?? DEFAULT_MAX_PLAYERS, MAX_MAP_PLAYERS)
    this.matchRules = { ...DEFAULT_MATCH_RULES, ...options.matchRules }
    this.now = options.now ?? Date.now
  }

  /** Creates a room owned by a host screen. The host is not a player. */
  createRoom(hostSocketId: string | null = null): Room {
    if (this.rooms.size >= this.maxRooms) {
      throw new RoomError('The server is full right now. Please try again in a few minutes.')
    }
    const room: Room = {
      code: this.generateCode(),
      phase: 'lobby',
      hostToken: newToken(),
      hostSocketId,
      hostConnected: true,
      players: new Map(),
      match: null,
      createdAt: this.now(),
    }
    this.rooms.set(room.code, room)
    return room
  }

  joinRoom(roomCode: unknown, nickname: unknown, look: unknown, socketId: string | null = null): Seat {
    const room = this.requireRoom(roomCode)
    if (room.phase !== 'lobby') throw new RoomError('That game has already started.')
    if (room.players.size >= this.maxPlayers) throw new RoomError('That room is full.')
    if (!isRobotLook(look)) throw new RoomError('Invalid character design.')
    const player: Player = {
      id: randomUUID(),
      token: newToken(),
      nickname: this.validNickname(nickname),
      look: { ...look },
      ready: false,
      connected: true,
      socketId,
    }
    this.assertNicknameFree(room, player.nickname)
    room.players.set(player.id, player)
    return { room, player }
  }

  /** Verifies a stored player session (used for reconnecting). */
  authenticate(roomCode: unknown, playerId: unknown, token: unknown): Seat {
    const room = this.requireRoom(roomCode)
    const player = typeof playerId === 'string' ? room.players.get(playerId) : undefined
    if (!player || !safeEqual(player.token, token)) {
      throw new RoomError('Your seat in that room is no longer available.')
    }
    return { room, player }
  }

  /** Verifies a stored host session (used for reconnecting the host screen). */
  authenticateHost(roomCode: unknown, token: unknown): Room {
    const room = this.requireRoom(roomCode)
    if (!safeEqual(room.hostToken, token)) throw new RoomError('That room is no longer available.')
    return room
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(code)
  }

  /** Removes a player. The room stays open as long as the host does. */
  removePlayer(room: Room, playerId: string): void {
    room.players.delete(playerId)
    if (room.match) removeFighter(room.match, playerId)
  }

  closeRoom(room: Room): void {
    if (room.match) disposeBrains(room.match)
    this.rooms.delete(room.code)
  }

  updatePlayer(room: Room, player: Player, patch: { nickname?: unknown; look?: unknown }): void {
    if (patch.look !== undefined) {
      if (room.phase !== 'lobby') throw new RoomError('You can only change your character in the lobby.')
      if (!isRobotLook(patch.look)) throw new RoomError('Invalid character design.')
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

  /** Why the match can't start yet, or null if it can. */
  startBlocker(room: Room): string | null {
    if (room.phase !== 'lobby') return 'The game has already started.'
    if (!room.hostConnected) return 'Waiting for the host screen to reconnect.'
    const players = [...room.players.values()]
    if (players.length < this.minPlayers) return `Need at least ${this.minPlayers} players.`
    const offline = players.filter((p) => !p.connected)
    if (offline.length > 0) return `Waiting for ${offline.map((p) => p.nickname).join(', ')} to reconnect.`
    const notReady = players.filter((p) => !p.ready)
    if (notReady.length > 0) return `Waiting for ${notReady.map((p) => p.nickname).join(', ')} to be ready.`
    return null
  }

  /** Any player in the room can start the match once everyone is ready. */
  startGame(room: Room, requesterId: string): void {
    if (!room.players.has(requesterId)) throw new RoomError("You're not in this room.")
    const blocker = this.startBlocker(room)
    if (blocker) throw new RoomError(blocker)
    room.phase = 'in-game'
    room.match = createMatch([...room.players.keys()], this.now(), this.matchRules)
  }

  /** Ends the match and returns everyone to the lobby. */
  endMatch(room: Room): void {
    if (room.match) disposeBrains(room.match)
    room.phase = 'lobby'
    room.match = null
    for (const player of room.players.values()) player.ready = false
  }

  kick(room: Room, targetId: string): Player {
    if (room.phase !== 'lobby') throw new RoomError('Players can only be removed in the lobby.')
    const target = room.players.get(targetId)
    if (!target) throw new RoomError('That player is not in the room.')
    this.removePlayer(room, targetId)
    return target
  }

  nicknameOf(room: Room, playerId: string): string | undefined {
    return room.players.get(playerId)?.nickname
  }

  toPublic(room: Room): RoomState {
    return {
      code: room.code,
      phase: room.phase,
      hostConnected: room.hostConnected,
      minPlayers: this.minPlayers,
      maxPlayers: this.maxPlayers,
      match: room.match ? toPublicMatch(room.match, this.now(), this.fighterLook(room)) : null,
      players: [...room.players.values()].map((p) => ({
        id: p.id,
        nickname: p.nickname,
        look: { ...p.look },
        ready: p.ready,
        connected: p.connected,
      })),
    }
  }

  /** How each player's robot looks in the battle: their nickname and mascot color. */
  fighterLook(room: Room): FighterLook {
    return {
      name: (id) => room.players.get(id)?.nickname ?? 'Robot',
      color: (id) => {
        const look = room.players.get(id)?.look
        return parseInt(getPalette(look?.palette ?? 'purple').from.slice(1), 16)
      },
    }
  }

  private requireRoom(roomCode: unknown): Room {
    const code = normalizeRoomCode(roomCode)
    const room = code ? this.rooms.get(code) : undefined
    if (!room) throw new RoomError("Couldn't find a room with that code.")
    return room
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

function newToken(): string {
  return randomBytes(24).toString('base64url')
}

function safeEqual(expected: string, actual: unknown): boolean {
  if (typeof actual !== 'string') return false
  const a = Buffer.from(expected)
  const b = Buffer.from(actual)
  return a.length === b.length && timingSafeEqual(a, b)
}
