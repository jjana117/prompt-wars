// Prompt Builder blocks. Players pick one block from each of the first three categories and up to two
// modifiers; the blocks are combined into a natural-language prompt for Junie.

export const PLAYSTYLES = [
  { id: 'aggressive', name: 'Aggressive', icon: '🔥', phrase: 'Play aggressively' },
  { id: 'defensive', name: 'Defensive', icon: '🛡️', phrase: 'Play defensively' },
  { id: 'balanced', name: 'Balanced', icon: '⚖️', phrase: 'Play a balanced game' },
  { id: 'unpredictable', name: 'Unpredictable', icon: '🎲', phrase: 'Play unpredictably' },
] as const

export const TARGETS = [
  { id: 'closest', name: 'Closest enemy', icon: '📍', phrase: 'prioritize the closest enemy' },
  { id: 'weakest', name: 'Weakest enemy', icon: '🩹', phrase: 'prioritize the weakest enemy' },
  { id: 'strongest', name: 'Strongest enemy', icon: '💪', phrase: 'prioritize the strongest enemy' },
  { id: 'player', name: 'Specific player', icon: '🎯', phrase: 'prioritize {player}' },
] as const

export const WEAPONS = [
  { id: 'blast', name: 'Blast', icon: '💥', phrase: 'prefer blast attacks', damage: 3, range: 1 },
  { id: 'laser', name: 'Laser', icon: '⚡', phrase: 'prefer laser attacks', damage: 2, range: 3 },
  { id: 'sniper', name: 'Sniper', icon: '🔭', phrase: 'prefer sniper attacks', damage: 1, range: 5 },
] as const

export const MODIFIERS = [
  { id: 'keep-distance', name: 'Keep distance', icon: '↔️', phrase: 'keep your distance' },
  { id: 'hide', name: 'Hide behind walls', icon: '🧱', phrase: 'hide behind walls' },
  { id: 'retreat-low-hp', name: 'Retreat at low HP', icon: '🏃', phrase: 'retreat when your health is low' },
  { id: 'dodge', name: 'Dodge attacks', icon: '🌀', phrase: 'dodge incoming attacks' },
  { id: 'never-retreat', name: 'Never retreat', icon: '🚫', phrase: 'never retreat' },
  { id: 'center', name: 'Stay in the center', icon: '🎯', phrase: 'stay in the center of the arena' },
] as const

export const MAX_MODIFIERS = 2

/** Modifier pairs that contradict each other and can't be combined. */
export const CONFLICTING_MODIFIERS: readonly (readonly [ModifierId, ModifierId])[] = [
  ['retreat-low-hp', 'never-retreat'],
  ['keep-distance', 'center'],
]

export type PlaystyleId = (typeof PLAYSTYLES)[number]['id']
export type TargetId = (typeof TARGETS)[number]['id']
export type WeaponId = (typeof WEAPONS)[number]['id']
export type ModifierId = (typeof MODIFIERS)[number]['id']

export interface Strategy {
  playstyle: PlaystyleId
  target: TargetId
  /** Set only when target is 'player'. */
  targetPlayerId: string | null
  weapon: WeaponId
  modifiers: ModifierId[]
}

export const DEFAULT_STRATEGY: Strategy = {
  playstyle: 'balanced',
  target: 'closest',
  targetPlayerId: null,
  weapon: 'laser',
  modifiers: [],
}

const has = (list: readonly { id: string }[], id: unknown) => list.some((item) => item.id === id)

export function conflictsWith(modifier: ModifierId, selected: readonly ModifierId[]): boolean {
  return CONFLICTING_MODIFIERS.some(
    ([a, b]) => (a === modifier && selected.includes(b)) || (b === modifier && selected.includes(a)),
  )
}

/** Validates an untrusted strategy. `opponentIds` are the players this player may target. */
export function isStrategy(value: unknown, opponentIds: readonly string[]): value is Strategy {
  if (typeof value !== 'object' || value === null) return false
  const s = value as Record<string, unknown>
  if (!has(PLAYSTYLES, s.playstyle) || !has(TARGETS, s.target) || !has(WEAPONS, s.weapon)) return false
  if (s.target === 'player') {
    if (typeof s.targetPlayerId !== 'string' || !opponentIds.includes(s.targetPlayerId)) return false
  } else if (s.targetPlayerId !== null) {
    return false
  }
  if (!Array.isArray(s.modifiers) || s.modifiers.length > MAX_MODIFIERS) return false
  if (!s.modifiers.every((m) => has(MODIFIERS, m))) return false
  if (new Set(s.modifiers).size !== s.modifiers.length) return false
  const modifiers = s.modifiers as ModifierId[]
  return !modifiers.some((m, i) => conflictsWith(m, modifiers.slice(i + 1)))
}

function find<T extends { id: string }>(list: readonly T[], id: string): T {
  return list.find((item) => item.id === id) ?? list[0]
}

/**
 * Combines the blocks into one sentence, e.g.
 * "Play aggressively, prioritize the weakest enemy, prefer laser attacks, but retreat when your health is low."
 */
export function strategyToPrompt(strategy: Strategy, playerName: (id: string) => string | undefined): string {
  const target = find(TARGETS, strategy.target).phrase.replace(
    '{player}',
    (strategy.targetPlayerId && playerName(strategy.targetPlayerId)) || 'a specific enemy',
  )
  const parts = [find(PLAYSTYLES, strategy.playstyle).phrase, target, find(WEAPONS, strategy.weapon).phrase]
  let prompt = parts.join(', ')
  const modifiers = strategy.modifiers.map((id) => find(MODIFIERS, id).phrase)
  if (modifiers.length > 0) prompt += `, but ${modifiers.join(' and ')}`
  return `${prompt}.`
}
