import type { WeaponId } from './combatRules.ts'

export const VOID_TILE = '~'

export interface Position {
  readonly x: number
  readonly y: number
}

export type CombatAction =
  | Readonly<{ type: 'move', to: Position }>
  | Readonly<{ type: 'attack', targetId: string, weapon: WeaponId }>
  | Readonly<{ type: 'shield' }>
  | Readonly<{ type: 'wait' }>

export type CombatEvent =
  | Readonly<{ type: 'moved', robotId: string, from: Position, to: Position }>
  | Readonly<{ type: 'move-blocked', robotId: string, to: Position, reason: 'invalid-step' | 'occupied' | 'contested' }>
  | Readonly<{ type: 'shielded', robotId: string }>
  | Readonly<{
      type: 'attack'
      robotId: string
      targetId: string
      weapon: WeaponId
    outcome: 'hit' | 'charging' | 'miss' | 'invalid-target' | 'out-of-range' | 'blocked'
    impact?: Position
    piercedIds?: readonly string[]
    }>
  | Readonly<{ type: 'damaged', robotId: string, amount: number, hp: number }>
  | Readonly<{ type: 'knocked-out', robotId: string }>
