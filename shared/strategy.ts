// Prompt Builder blocks. Each block maps directly onto the battle engine's StrategySelection
// (server/fight/application/strategy.ts), so what players pick is exactly what their robot plans with.

import {
  DEFAULT_STRATEGY as ENGINE_DEFAULT_STRATEGY,
  type LowHealthBehavior,
  type Playstyle,
  type Positioning,
  type StrategySelection,
} from '../server/fight/application/strategy.ts'
import { WEAPON_STATS, type WeaponId } from '../server/fight/domain/combatRules.ts'

export type Strategy = StrategySelection
export type TargetKind = 'closest' | 'weakest' | 'strongest' | 'specific'

export const DEFAULT_STRATEGY: Strategy = ENGINE_DEFAULT_STRATEGY

interface Block<Id extends string> {
  readonly id: Id
  readonly name: string
  readonly phrase: string
  readonly detail?: string
}

export const PLAYSTYLES: readonly Block<Playstyle>[] = [
  { id: 'aggressive', name: 'Aggressive', phrase: 'Play aggressively' },
  { id: 'defensive', name: 'Defensive', phrase: 'Play defensively' },
  { id: 'balanced', name: 'Balanced', phrase: 'Play a balanced game' },
  { id: 'unpredictable', name: 'Unpredictable', phrase: 'Play unpredictably' },
]

export const TARGETS: readonly Block<TargetKind>[] = [
  { id: 'closest', name: 'Closest enemy', phrase: 'prioritize the closest enemy' },
  { id: 'weakest', name: 'Weakest enemy', phrase: 'prioritize the weakest enemy' },
  { id: 'strongest', name: 'Strongest enemy', phrase: 'prioritize the strongest enemy' },
  { id: 'specific', name: 'Specific player', phrase: 'prioritize {player}' },
]

const weaponNotes: Record<WeaponId, { name: string; note: string }> = {
  bomb: { name: 'Bomb', note: 'splash hits nearby' },
  laser: { name: 'Laser', note: 'pierces a clear lane' },
  sniper: { name: 'Sniper', note: 'aims one beat first' },
}

export const WEAPONS: readonly Block<WeaponId>[] = (Object.keys(WEAPON_STATS) as WeaponId[]).map((id) => ({
  id,
  name: weaponNotes[id].name,
  phrase: `prefer ${weaponNotes[id].name.toLowerCase()} attacks`,
  detail: `${WEAPON_STATS[id].damage} dmg · range ${WEAPON_STATS[id].range} · ${weaponNotes[id].note}`,
}))

export const LOW_HEALTH: readonly Block<LowHealthBehavior>[] = [
  { id: 'seek-cover', name: 'Retreat to cover', phrase: 'retreat to cover when your health is low' },
  { id: 'hold-position', name: 'Hold position', phrase: 'hold your position when your health is low' },
  { id: 'keep-pressing', name: 'Never retreat', phrase: 'never retreat, even at low health' },
]

export const POSITIONING: readonly Block<Positioning>[] = [
  { id: 'keep-distance', name: 'Keep distance', phrase: 'keep your distance' },
  { id: 'use-cover', name: 'Hide behind walls', phrase: 'hide behind walls' },
  { id: 'dodge', name: 'Dodge attacks', phrase: 'dodge incoming sniper shots' },
  { id: 'take-center', name: 'Stay in the center', phrase: 'stay in the center' },
]

export const MAX_POSITIONING = 2
/** Free-text orders the player can add; Junie turns them into rules. */
export const MAX_CUSTOM_ORDERS = 140

const has = (list: readonly { id: string }[], id: unknown) => list.some((item) => item.id === id)

/** Validates an untrusted strategy. `opponentIds` are the players this player may target. */
export function isStrategy(value: unknown, opponentIds: readonly string[]): value is Strategy {
  if (typeof value !== 'object' || value === null) return false
  const s = value as Record<string, unknown>
  if (!has(PLAYSTYLES, s.playstyle) || !has(WEAPONS, s.preferredWeapon) || !has(LOW_HEALTH, s.lowHealth)) return false

  const target = s.target as Record<string, unknown> | null
  if (typeof target !== 'object' || target === null || !has(TARGETS, target.kind)) return false
  if (target.kind === 'specific') {
    if (typeof target.robotId !== 'string' || !opponentIds.includes(target.robotId)) return false
  } else if ('robotId' in target) {
    return false
  }

  if (!Array.isArray(s.positioning) || s.positioning.length > MAX_POSITIONING) return false
  if (!s.positioning.every((p) => has(POSITIONING, p)) || new Set(s.positioning).size !== s.positioning.length) return false
  return typeof s.customInstruction === 'string' && [...s.customInstruction].length <= MAX_CUSTOM_ORDERS
}

/** A clean copy containing only known fields (safe to store and hand to the engine). */
export function copyStrategy(s: Strategy): Strategy {
  return {
    playstyle: s.playstyle,
    target: s.target.kind === 'specific' ? { kind: 'specific', robotId: s.target.robotId } : { kind: s.target.kind },
    preferredWeapon: s.preferredWeapon,
    lowHealth: s.lowHealth,
    positioning: [...s.positioning],
    customInstruction: cleanOrders(s.customInstruction),
  }
}

/** Free-text orders without control characters or extra whitespace. */
export function cleanOrders(text: string): string {
  return text
    .replace(/[\p{C}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function find<T extends { id: string }>(list: readonly T[], id: string): T {
  return list.find((item) => item.id === id) ?? list[0]
}

/**
 * Combines the blocks into one sentence, e.g.
 * "Play aggressively, prioritize the weakest enemy, prefer laser attacks, and retreat to cover when your health is low."
 */
export function strategyToPrompt(strategy: Strategy, playerName: (id: string) => string | undefined): string {
  const target = find(TARGETS, strategy.target.kind).phrase.replace(
    '{player}',
    (strategy.target.kind === 'specific' && playerName(strategy.target.robotId)) || 'a specific enemy',
  )
  let prompt = [
    find(PLAYSTYLES, strategy.playstyle).phrase,
    target,
    find(WEAPONS, strategy.preferredWeapon).phrase,
    `and ${find(LOW_HEALTH, strategy.lowHealth).phrase}`,
  ].join(', ')
  if (strategy.positioning.length > 0) {
    prompt += `. Also ${strategy.positioning.map((id) => find(POSITIONING, id).phrase).join(' and ')}`
  }
  const custom = cleanOrders(strategy.customInstruction)
  return `${prompt}.${custom ? ` My orders: ${/[.!?]$/.test(custom) ? custom : `${custom}.`}` : ''}`
}
