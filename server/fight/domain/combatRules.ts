import type { Arena } from './Arena.ts'
import type { Position } from './combatTypes.ts'
import { tileDistance } from './grid.ts'

export const STARTING_HP = 10
export const SHIELD_DAMAGE_REDUCTION = 2

export const WEAPON_STATS = {
  pan: { damage: 3, range: 1, name: 'Frying pan', order: 'slap with a pan', detail: 'Hits an adjacent robot' },
  slingshot: { damage: 2, range: 3, name: 'Slingshot', order: 'use a slingshot', detail: 'Needs a clear path' },
  'paper-plane': { damage: 1, range: 5, name: 'Paper airplane', order: 'throw paper airplanes', detail: 'Misses if the target moves' },
} as const

export type WeaponId = keyof typeof WEAPON_STATS

export function weaponCanReach(arena: Arena, weapon: WeaponId, from: Position, to: Position): boolean {
  return tileDistance(from, to) <= WEAPON_STATS[weapon].range
    && arena.hasLineOfSight(from, to)
}
