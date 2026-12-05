import type { Arena } from './Arena.ts'
import type { Position } from './combatTypes.ts'

export const STARTING_HP = 10
export const SHIELD_DAMAGE_REDUCTION = 2

export const WEAPON_STATS = {
  bomb: { damage: 3, range: 2, splashDamage: 1, splashRange: 1 },
  laser: { damage: 2, range: 3 },
  sniper: { damage: 2, range: 5 },
} as const

export type WeaponId = keyof typeof WEAPON_STATS

export function weaponHasClearPath(arena: Arena, weapon: WeaponId, from: Position, to: Position): boolean {
  return weapon === 'bomb' || arena.hasLineOfSight(from, to)
}

export function weaponDamageThisBeat(weapon: WeaponId, aimedAt: string | null, targetId: string): number {
  return weapon === 'sniper' && aimedAt !== targetId ? 0 : WEAPON_STATS[weapon].damage
}
