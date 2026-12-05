import { DEFAULT_STRATEGY, resolveLocalStrategy, type StrategySelection } from '../../server/fight/application/strategy.ts'
import {
  BEATS_PER_ROUND,
  advanceBattle,
  battleResult,
  createBattle,
  startBattleRound,
  updateBattleStrategy,
  type BattleState,
} from '../../server/fight/application/battle.ts'
import { Arena } from '../../server/fight/domain/Arena.ts'
import { STARTING_HP } from '../../server/fight/domain/combatRules.ts'
import type { BattleFrame } from './battleView.ts'

export const previewRows = [
  '~~~~.....~~',
  '~~....#....',
  '.......~...',
  '.#...~~~#..',
  '....#~~....',
  '~...~......',
  '~~.....~~~.',
] as const

const arena = new Arena({
  rows: previewRows,
  spawnPositions: [{ x: 3, y: 3 }, { x: 6, y: 2 }],
})

const fighters = [
  { id: 'pulse', name: 'Pulse', color: 0x07c3f2 },
  { id: 'ember', name: 'Ember', color: 0xff318c },
] as const

export { BEATS_PER_ROUND }
export const PREVIEW_BEAT_LIMIT = 12 * BEATS_PER_ROUND

// The simulation itself lives in server/fight/application/battle.ts so the multiplayer match uses the same rules.
type PreviewState = BattleState

export function createPreview(): PreviewState {
  return createBattle(arena, fighters.map((fighter) => fighter.id), new Map<string, StrategySelection>([
    ['pulse', {
      ...DEFAULT_STRATEGY, playstyle: 'aggressive', preferredWeapon: 'bomb', lowHealth: 'keep-pressing',
      target: { kind: 'specific', robotId: 'ember' },
    }],
    ['ember', {
      ...DEFAULT_STRATEGY, playstyle: 'defensive', lowHealth: 'seek-cover', target: { kind: 'specific', robotId: 'pulse' },
    }],
  ]))
}

export function resetPreview(preview: PreviewState): PreviewState {
  return { ...createPreview(), strategies: preview.strategies }
}

export function updateStrategy(preview: PreviewState, robotId: string, selection: StrategySelection): PreviewState {
  return updateBattleStrategy(preview, robotId, selection)
}

export function startRound(preview: PreviewState): PreviewState {
  return startBattleRound(preview, PREVIEW_BEAT_LIMIT)
}

export function advancePreview(preview: PreviewState): PreviewState {
  return advanceBattle(arena, preview, PREVIEW_BEAT_LIMIT)
}

export function previewResult(preview: Pick<PreviewState, 'beat' | 'robots'>) {
  return battleResult(preview, PREVIEW_BEAT_LIMIT)
}

export function previewFrame(preview: PreviewState): BattleFrame {
  return {
    beat: preview.beat,
    robots: preview.robots.map(({ id, hp, position, aimedAt }, index) => ({
      ...fighters[index],
      hp,
      maxHp: STARTING_HP,
      preferredWeapon: preview.roundPlans?.get(id)?.preferredWeapon
        ?? resolveLocalStrategy(preview.strategies.get(id) ?? DEFAULT_STRATEGY).selection.preferredWeapon,
      lastWeapon: preview.lastWeapons.get(id),
      position,
      aimedAt,
    })),
    events: preview.events,
  }
}
