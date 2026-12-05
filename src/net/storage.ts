import { sanitizeNickname, type SessionInfo } from '../../shared/protocol.ts'
import { DEFAULT_LOOK, isRobotLook, type RobotLook } from '../../shared/robots.ts'
import { isStrategy, type Strategy } from '../../shared/strategy.ts'

// Per-tab, so several tabs on one computer can play as different players while testing.
const SESSION_KEY = 'promptWars.session'
// Remembered across visits so returning players keep their name and robot.
const PROFILE_KEY = 'promptWars.profile'

function read(storage: Storage, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

function write(storage: Storage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be unavailable (private mode, quota). The game still works without it.
  }
}

export function loadSession(): SessionInfo | null {
  const s = read(sessionStorage, SESSION_KEY) as Record<string, unknown> | null
  if (!s || typeof s.roomCode !== 'string' || typeof s.token !== 'string') return null
  if (s.role === 'host') return { role: 'host', roomCode: s.roomCode, token: s.token }
  if (s.role === 'player' && typeof s.playerId === 'string') {
    return { role: 'player', roomCode: s.roomCode, playerId: s.playerId, token: s.token }
  }
  return null
}

// The player's last strategy, so they only tweak it between rounds instead of rebuilding it.
const STRATEGY_KEY = 'promptWars.strategy'

export function loadStrategy(): Strategy | null {
  const s = read(sessionStorage, STRATEGY_KEY) as Strategy | null
  // The "specific player" target is checked against the current opponents by the prompt builder.
  return s && isStrategy({ ...s, target: 'closest', targetPlayerId: null }, []) ? s : null
}

export function saveStrategy(strategy: Strategy): void {
  write(sessionStorage, STRATEGY_KEY, strategy)
}

export function saveSession(session: SessionInfo): void {
  write(sessionStorage, SESSION_KEY, session)
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // ignore
  }
}

export interface Profile {
  nickname: string
  look: RobotLook
}

export function loadProfile(): Profile {
  const p = read(localStorage, PROFILE_KEY) as Partial<Profile> | null
  // Older robot profiles can keep their palette and accessory when switching to the mascot.
  const { palette, accessory, hair = DEFAULT_LOOK.hair } = p?.look ?? DEFAULT_LOOK
  const look = { palette, hair, accessory }
  const profile = {
    nickname: sanitizeNickname(p?.nickname) ?? '',
    look: isRobotLook(look) ? look : { ...DEFAULT_LOOK },
  }
  if (!p) saveProfile(profile)
  return profile
}

export function saveProfile(patch: Partial<Profile>): void {
  const current = read(localStorage, PROFILE_KEY) as Partial<Profile> | null
  write(localStorage, PROFILE_KEY, { ...current, ...patch })
}
