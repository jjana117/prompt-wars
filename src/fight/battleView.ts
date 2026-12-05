import type { CombatEvent, Position } from '../../server/fight/domain/combatTypes.ts'
import type { WeaponId } from '../../server/fight/domain/combatRules.ts'

export interface FighterView {
  readonly id: string
  readonly name: string
  readonly color: number
  readonly position: Position
  readonly hp: number
  readonly maxHp: number
  readonly aimedAt: string | null
  readonly preferredWeapon: WeaponId
  readonly lastWeapon: WeaponId | undefined
}

export interface BattleFrame {
  readonly beat: number
  readonly robots: readonly FighterView[]
  readonly events: readonly CombatEvent[]
}
