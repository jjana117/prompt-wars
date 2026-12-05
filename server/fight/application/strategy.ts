import type { WeaponId } from '../domain/combatRules.ts'

export const LOW_HEALTH_HP = 3

export type Playstyle = 'aggressive' | 'defensive' | 'balanced' | 'unpredictable'
export type LowHealthBehavior = 'seek-cover' | 'hold-position' | 'keep-pressing'
export type Positioning = 'keep-distance' | 'use-cover' | 'dodge' | 'take-center'
export type TargetPriority =
  | Readonly<{ kind: 'closest' | 'weakest' | 'strongest' }>
  | Readonly<{ kind: 'specific', robotId: string }>

export interface StrategySelection {
  readonly playstyle: Playstyle
  readonly target: TargetPriority
  readonly preferredWeapon: WeaponId
  readonly lowHealth: LowHealthBehavior
  readonly positioning: readonly Positioning[]
  readonly customInstruction: string
}

export interface TacticalPlan {
  readonly preferredWeapon: WeaponId
  readonly target: TargetPriority
  readonly approach: 'pursue' | 'take-shot' | 'short-approach' | 'vary'
  readonly lowHealth: LowHealthBehavior
  readonly positioning: readonly Positioning[]
}

export const DEFAULT_STRATEGY: StrategySelection = {
  playstyle: 'balanced',
  target: { kind: 'closest' },
  preferredWeapon: 'laser',
  lowHealth: 'hold-position',
  positioning: [],
  customInstruction: '',
}

const localOrders = {
  'use bomb': { preferredWeapon: 'bomb' },
  'use laser': { preferredWeapon: 'laser' },
  'use sniper': { preferredWeapon: 'sniper' },
  'seek cover': { lowHealth: 'seek-cover' },
  'hold position': { lowHealth: 'hold-position' },
  'keep pressing': { lowHealth: 'keep-pressing' },
} as const satisfies Record<string, Partial<StrategySelection>>

export const LOCAL_ORDER_OPTIONS = Object.keys(localOrders)

export function resolveLocalStrategy(draft: StrategySelection) {
  const input = draft.customInstruction.trim().toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g, ' ')
  const order = Object.hasOwn(localOrders, input) ? input as keyof typeof localOrders : undefined
  const selection = { ...draft, ...(order ? localOrders[order] : {}), customInstruction: '' }

  return { selection, order, unsupported: input.length > 0 && !order }
}

const playstyleText: Record<Playstyle, string> = {
  aggressive: 'Move into preferred weapon range when possible',
  defensive: 'Take an available shot before closing in',
  balanced: 'Close one tile for a preferred shot, or take an available shot',
  unpredictable: 'Vary between closing in and shooting from your current position',
}

const lowHealthText: Record<LowHealthBehavior, string> = {
  'seek-cover': 'Seek cover',
  'hold-position': 'Hold position',
  'keep-pressing': 'Keep pressing',
}

const positioningText: Record<Positioning, string> = {
  'keep-distance': 'Back up when the opponent is too close.',
  'use-cover': 'Favor routes behind walls when moving.',
  dodge: 'Break line of sight when a sniper locks on.',
  'take-center': 'Favor the center when choosing a route.',
}

export function describeStrategy(selection: StrategySelection, nameOf: (id: string) => string): string {
  const { playstyle, target, preferredWeapon, lowHealth, positioning, customInstruction } = selection
  const targetText = target.kind === 'specific' ? nameOf(target.robotId) : `the ${target.kind} opponent`

  return [
    `${playstyleText[playstyle]}. Prioritize ${targetText} and prefer ${preferredWeapon} attacks.`,
    `${lowHealthText[lowHealth]} at ${LOW_HEALTH_HP} HP or less.`,
    ...positioning.map((preference) => positioningText[preference]),
    customInstruction.trim(),
  ].filter(Boolean).join(' ')
}
