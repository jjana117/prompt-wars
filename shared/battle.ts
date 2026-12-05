// What the host screen needs to draw one beat of the battle (built on the server, drawn by src/fight/BattleScene.ts).

import type { WeaponId } from '../server/fight/domain/combatRules.ts'
import type { CombatEvent, Position } from '../server/fight/domain/combatTypes.ts'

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
  /** Optional image (data URL) drawn instead of the default robot, e.g. the player's mascot. */
  readonly portrait?: string
}

export interface BattleFrame {
  readonly beat: number
  readonly robots: readonly FighterView[]
  readonly events: readonly CombatEvent[]
}
