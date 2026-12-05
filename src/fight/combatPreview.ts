import { LocalPlanner } from '../../server/fight/adapters/LocalPlanner.ts'
import { ActionSelector } from '../../server/fight/application/ActionSelector.ts'
import { DEFAULT_STRATEGY, resolveLocalStrategy, type StrategySelection, type TacticalPlan } from '../../server/fight/application/strategy.ts'
import { Arena } from '../../server/fight/domain/Arena.ts'
import { CombatResolver } from '../../server/fight/domain/CombatResolver.ts'
import { Robot } from '../../server/fight/domain/Robot.ts'
import { STARTING_HP, type WeaponId } from '../../server/fight/domain/combatRules.ts'
import type { CombatAction, CombatEvent, Position } from '../../server/fight/domain/combatTypes.ts'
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
const resolver = new CombatResolver()
const selector = new ActionSelector()
const planner = new LocalPlanner()
const fighters = [
  { id: 'pulse', name: 'Pulse', color: 0x07c3f2 },
  { id: 'ember', name: 'Ember', color: 0xff318c },
] as const

export const BEATS_PER_ROUND = 3
export const PREVIEW_BEAT_LIMIT = 12 * BEATS_PER_ROUND

interface RobotMovement {
  readonly attacksInPlace: number
  readonly lastMoveRound?: number
  readonly previousTile?: Position
}

interface PreviewState {
  readonly beat: number
  readonly round: number
  readonly roundBeat: number
  readonly robots: readonly Robot[]
  readonly events: readonly CombatEvent[]
  readonly unusedShields: ReadonlySet<string>
  readonly lastWeapons: ReadonlyMap<string, WeaponId>
  readonly movements: ReadonlyMap<string, RobotMovement>
  readonly strategies: ReadonlyMap<string, StrategySelection>
  readonly roundPlans: ReadonlyMap<string, TacticalPlan> | null
}

export function createPreview(): PreviewState {
  return {
    beat: 0,
    round: 1,
    roundBeat: 0,
    robots: fighters.map((fighter, index) => Robot.spawn(fighter.id, arena.spawnPositions[index])),
    events: [],
    unusedShields: new Set(),
    lastWeapons: new Map(),
    movements: new Map(),
    strategies: new Map<string, StrategySelection>([
      ['pulse', {
        ...DEFAULT_STRATEGY, playstyle: 'aggressive', preferredWeapon: 'bomb', lowHealth: 'keep-pressing',
        target: { kind: 'specific', robotId: 'ember' },
      }],
      ['ember', {
        ...DEFAULT_STRATEGY, playstyle: 'defensive', lowHealth: 'seek-cover', target: { kind: 'specific', robotId: 'pulse' },
      }],
    ]),
    roundPlans: null,
  }
}

export function resetPreview(preview: PreviewState): PreviewState {
  return { ...createPreview(), strategies: preview.strategies }
}

export function updateStrategy(preview: PreviewState, robotId: string, selection: StrategySelection): PreviewState {
  if (!preview.strategies.has(robotId)) return preview

  return { ...preview, strategies: new Map(preview.strategies).set(robotId, selection) }
}

export function startRound(preview: PreviewState): PreviewState {
  if (preview.roundPlans || previewResult(preview)) return preview

  const roundPlans = new Map<string, TacticalPlan>()
  for (const [robotId, strategy] of preview.strategies) {
    roundPlans.set(robotId, planner.plan(strategy))
  }

  return {
    ...preview,
    round: preview.roundBeat === BEATS_PER_ROUND ? preview.round + 1 : preview.round,
    roundBeat: 0,
    events: [],
    roundPlans,
  }
}

export function advancePreview(preview: PreviewState): PreviewState {
  const { robots, roundPlans } = preview
  if (!roundPlans) return preview

  const actions = new Map<string, CombatAction>()
  for (const robot of robots) {
    const plan = roundPlans.get(robot.id)
    if (!plan) continue

    const movement = preview.movements.get(robot.id)
    const clash = preview.events.find((event) =>
      event.type === 'move-blocked' && event.reason === 'contested' && event.robotId === robot.id,
    )
    actions.set(robot.id, selector.select(arena, robots, robot, plan, {
      beat: preview.beat,
      contestedTile: clash?.type === 'move-blocked' ? clash.to : undefined,
      unusedShield: preview.unusedShields.has(robot.id),
      movement: {
        roundBeatsLeft: BEATS_PER_ROUND - preview.roundBeat,
        movedThisRound: movement?.lastMoveRound === preview.round,
        attacksInPlace: movement?.attacksInPlace ?? 0,
        previousTile: movement?.previousTile,
      },
    }))
  }

  const result = resolver.resolve(arena, robots, actions)
  const unusedShields = new Set(preview.unusedShields)
  const lastWeapons = new Map(preview.lastWeapons)
  const movements = new Map(preview.movements)
  for (const event of result.events) {
    if (event.type === 'shielded') unusedShields.add(event.robotId)
    if (event.type === 'damaged' || event.type === 'moved' || (event.type === 'attack' && event.outcome === 'hit')) {
      unusedShields.delete(event.robotId)
    }
    if (event.type === 'attack' && event.outcome !== 'charging' && event.outcome !== 'invalid-target') {
      lastWeapons.set(event.robotId, event.weapon)
    }
    if (event.type === 'moved') {
      movements.set(event.robotId, { attacksInPlace: 0, lastMoveRound: preview.round, previousTile: event.from })
    }
    if (event.type === 'attack') {
      const previous = movements.get(event.robotId)
      movements.set(event.robotId, { ...previous, attacksInPlace: (previous?.attacksInPlace ?? 0) + 1 })
    }
  }
  const beat = preview.beat + 1
  const roundBeat = preview.roundBeat + 1
  const complete = roundBeat === BEATS_PER_ROUND || previewResult({ beat, robots: result.robots }) !== null
  return {
    ...preview,
    ...result,
    unusedShields,
    lastWeapons,
    movements,
    beat,
    roundBeat,
    roundPlans: complete ? null : roundPlans,
  }
}

interface PreviewResult {
  readonly winnerId: string | null
  readonly reason: 'knockout' | 'beat-limit'
}

export function previewResult({ beat, robots }: Pick<PreviewState, 'beat' | 'robots'>): PreviewResult | null {
  const living = robots.filter((robot) => robot.isAlive)
  if (living.length < 2) return { winnerId: living[0]?.id ?? null, reason: 'knockout' }
  if (beat < PREVIEW_BEAT_LIMIT) return null

  const highestHp = Math.max(...living.map(({ hp }) => hp))
  const leaders = living.filter(({ hp }) => hp === highestHp)
  return { winnerId: leaders.length === 1 ? leaders[0].id : null, reason: 'beat-limit' }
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
