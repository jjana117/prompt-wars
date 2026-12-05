// Socket.IO protocol shared by server and client.
// Anything received from a client is untrusted: the server validates every payload.

import type { RobotLook } from './robots.ts'
import type { PublicQuizRoundState } from './quiz.ts'

export const ROOM_CODE_LENGTH = 4
// No 0/O, 1/I to avoid confusion when reading the code aloud.
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const NICKNAME_MAX_LENGTH = 16
export const DEFAULT_MIN_PLAYERS = 2
export const DEFAULT_MAX_PLAYERS = 4

export type RoomPhase = 'lobby' | 'in-game'

export interface PublicPlayer {
  id: string
  nickname: string
  look: RobotLook
  ready: boolean
  connected: boolean
}

export interface RoomState {
  code: string
  phase: RoomPhase
  hostId: string
  players: PublicPlayer[]
  minPlayers: number
  maxPlayers: number
}

/** Stored by the client so it can reclaim its seat after a reload or dropped connection. */
export interface SessionInfo {
  roomCode: string
  playerId: string
  token: string
}

export interface JoinedPayload {
  session: SessionInfo
  room: RoomState
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string }
export type Ack<T> = (result: Result<T>) => void

export interface ClientToServerEvents {
  'room:create': (payload: { nickname: string; look: RobotLook }, ack: Ack<JoinedPayload>) => void
  'room:join': (payload: { roomCode: string; nickname: string; look: RobotLook }, ack: Ack<JoinedPayload>) => void
  'room:rejoin': (payload: SessionInfo, ack: Ack<JoinedPayload>) => void
  'room:leave': () => void
  'room:kick': (playerId: string) => void
  'player:update': (payload: { nickname?: string; look?: RobotLook }, ack: Ack<null>) => void
  'player:ready': (ready: boolean) => void
  'game:start': (ack: Ack<null>) => void
  'quiz:sync': (ack: Ack<PublicQuizRoundState | null>) => void
  'quiz:answer': (payload: { roundId: string; choiceId: string }, ack: Ack<null>) => void
}

export interface ServerToClientEvents {
  /** Full room snapshot, sent to everyone in the room after every change. */
  'room:state': (room: RoomState) => void
  /** This client no longer has a seat (kicked, or the same player opened another tab). */
  'session:ended': (reason: string) => void
  'game:started': (room: RoomState) => void
  /** Current room-wide quiz state; null means the match is not paused for a quiz. */
  'quiz:state': (state: PublicQuizRoundState | null) => void
}

export interface ServerConfig {
  /** Public base URL (tunnel or deployment), if configured. */
  publicUrl: string | null
  /** Server's local-network IPv4 address, used to build QR links when opened via localhost. */
  lanAddress: string | null
}

export function normalizeRoomCode(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const code = input.trim().toUpperCase()
  if (code.length !== ROOM_CODE_LENGTH) return null
  return [...code].every((c) => ROOM_CODE_ALPHABET.includes(c)) ? code : null
}

/** Returns a cleaned nickname, or null if it is empty/too long/not a string. */
export function sanitizeNickname(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const cleaned = input
    .replace(/[\p{C}]/gu, '') // control, format (zero-width) and unassigned chars
    .replace(/\s+/g, ' ')
    .trim()
  const length = [...cleaned].length
  if (length === 0 || length > NICKNAME_MAX_LENGTH) return null
  return cleaned
}
