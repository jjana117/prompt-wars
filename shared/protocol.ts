// Socket.IO protocol shared by server and client.
// Anything received from a client is untrusted: the server validates every payload.

import type { RobotLook } from './robots.ts'
import type { PublicQuizRoundState } from './quiz.ts'
import type { BattleFrame } from './battle.ts'
import type { Strategy } from './strategy.ts'

export const ROOM_CODE_LENGTH = 4
// No 0/O, 1/I to avoid confusion when reading the code aloud.
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const NICKNAME_MAX_LENGTH = 16
export const DEFAULT_MIN_PLAYERS = 2
export const DEFAULT_MAX_PLAYERS = 6

export type RoomPhase = 'lobby' | 'in-game'

/** Who a connection is: the shared big screen (laptop) or a player's phone. */
export type Role = 'host' | 'player'

export interface PublicPlayer {
  id: string
  nickname: string
  look: RobotLook
  ready: boolean
  connected: boolean
}

/**
 * Strategy phase (players prompt on their phones) alternates with the battle phase (shown on the host)
 * until one robot is left or the beat limit is reached ('finished').
 */
export type MatchPhase = 'strategy' | 'battle' | 'finished'

export interface PublicFighter {
  playerId: string
  hp: number
  maxHp: number
  /** Has locked in a strategy. The strategy itself stays private. */
  strategyLocked: boolean
  /** Who plans this robot: Junie (from the player's prompt), the local rules, or Junie is still thinking. */
  planner: 'local' | 'junie-pending' | 'junie' | 'rejected'
  /** Junie's short explanation of its plan (shared once the battle starts). */
  planReason: string | null
  /** The names of the states of Junie's brain for this robot (shared once the battle starts). */
  planRules: string[]
  /** Index into planRules of the brain's current state, or null. */
  activeRule: number | null
  /** The brain (state machine as readable JSON) Junie designed for this robot (shared once the battle starts). */
  planBrain: string | null
  /** Why Junie rejected the player's orders; the robot's code then follows the blocks alone. */
  ordersRejected: string | null
  /** What the robot's code said it was doing in the last beat, e.g. "Hiding behind the wall". */
  codeNote: string | null
}

export interface PublicMatchState {
  round: number
  phase: MatchPhase
  /** Server timestamp when the current phase ends. */
  phaseEndsAt: number
  /** Server clock when this snapshot was made, so clients can correct for clock differences. */
  serverTime: number
  fighters: PublicFighter[]
  /** The battle is paused while the Brain Boost quiz runs. */
  pausedForQuiz: boolean
  /** The prompting window is over, but the battle waits a little longer for Junie's plans. */
  waitingForJunie: boolean
  /** Most recent quiz reward, so screens can celebrate it. */
  lastReward: { roundId: string; playerId: string; hp: number } | null
  /** Set when the match is finished. winnerId is null for a draw. */
  result: { winnerId: string | null; reason: 'knockout' | 'beat-limit' } | null
  /** Name of the arena picked for this match. */
  arenaName: string
  /** Arena layout: '.' floor, '#' wall, '~' gap. */
  arenaRows: readonly string[]
  /** Latest battle beat, drawn by the host screen. */
  frame: BattleFrame
}

export interface RoomState {
  code: string
  phase: RoomPhase
  /** Whether the host screen is currently connected. */
  hostConnected: boolean
  players: PublicPlayer[]
  minPlayers: number
  maxPlayers: number
  match: PublicMatchState | null
}

/** Stored by the client so it can reclaim its place after a reload or dropped connection. */
export type SessionInfo =
  | { role: 'host'; roomCode: string; token: string }
  | { role: 'player'; roomCode: string; playerId: string; token: string }

export interface JoinedPayload {
  session: SessionInfo
  room: RoomState
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string }
export type Ack<T> = (result: Result<T>) => void

export interface ClientToServerEvents {
  // Host screen
  'host:create': (ack: Ack<JoinedPayload>) => void
  'host:end-match': (ack: Ack<null>) => void
  'room:kick': (playerId: string) => void
  // Players
  'room:join': (payload: { roomCode: string; nickname: string; look: RobotLook }, ack: Ack<JoinedPayload>) => void
  'player:update': (payload: { nickname?: string; look?: RobotLook }, ack: Ack<null>) => void
  'player:ready': (ready: boolean) => void
  'game:start': (ack: Ack<null>) => void
  'strategy:submit': (strategy: Strategy, ack: Ack<null>) => void
  /** The player's current (not yet locked) selection; locked in automatically when time runs out. */
  'strategy:draft': (strategy: Strategy) => void
  'quiz:answer': (payload: { roundId: string; choiceId: string }, ack: Ack<null>) => void
  // Both
  'room:rejoin': (payload: SessionInfo, ack: Ack<JoinedPayload>) => void
  'room:leave': () => void
  'quiz:sync': (ack: Ack<PublicQuizRoundState | null>) => void
}

export interface ServerToClientEvents {
  /** Full room snapshot, sent to everyone in the room after every change. */
  'room:state': (room: RoomState) => void
  /** This client no longer has a place in the room (kicked, room closed, or opened in another tab). */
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
