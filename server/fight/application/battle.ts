// Beat-by-beat battle simulation for any number of robots, shared by the multiplayer match (server)
// and the single-screen combat preview (src/fight/combatPreview.ts).

import { LocalPlanner } from '../adapters/LocalPlanner.ts'
import type { Arena } from '../domain/Arena.ts'
import { CombatResolver } from '../domain/CombatResolver.ts'
import { Robot } from '../domain/Robot.ts'
import type { WeaponId } from '../domain/combatRules.ts'
import type { CombatAction, CombatEvent, Position } from '../domain/combatTypes.ts'
import { ActionSelector } from './ActionSelector.ts'
import type { StrategySelection, TacticalPlan } from './strategy.ts'

export const BEATS_PER_ROUND = 3

const resolver = new CombatResolver()
const selector = new ActionSelector()
const planner = new LocalPlanner()

interface RobotMovement {
  readonly attacksInPlace: number
  readonly lastMoveRound?: number
  readonly previousTile?: Position
}

export interface BattleState {
  readonly beat: number
  readonly round: number
  readonly roundBeat: number
  readonly robots: readonly Robot[]
  readonly events: readonly CombatEvent[]
  readonly unusedShields: ReadonlySet<string>
  readonly lastWeapons: ReadonlyMap<string, WeaponId>
  readonly movements: ReadonlyMap<string, RobotMovement>
  readonly strategies: ReadonlyMap<string, StrategySelection>
  /** Plans locked for the current round of three beats; null between rounds. */
  readonly roundPlans: ReadonlyMap<string, TacticalPlan> | null
}

export interface BattleResult {
  readonly winnerId: string | null
  readonly reason: 'knockout' | 'beat-limit'
}

/** Spawns one robot per id on the arena's spawn positions (in order). */
export function createBattle(
  arena: Arena,
  robotIds: readonly string[],
  strategies: ReadonlyMap<string, StrategySelection>,
): BattleState {
  if (robotIds.length > arena.spawnPositions.length) {
    throw new RangeError(`This arena has room for ${arena.spawnPositions.length} robots`)
  }
  return {
    beat: 0,
    round: 1,
    roundBeat: 0,
    robots: robotIds.map((id, index) => Robot.spawn(id, arena.spawnPositions[index])),
    events: [],
    unusedShields: new Set(),
    lastWeapons: new Map(),
    movements: new Map(),
    strategies: new Map(strategies),
    roundPlans: null,
  }
}

/** Changes a robot's strategy. Takes effect at the start of the next round. */
export function updateBattleStrategy(state: BattleState, robotId: string, selection: StrategySelection): BattleState {
  if (!state.strategies.has(robotId)) return state
  return { ...state, strategies: new Map(state.strategies).set(robotId, selection) }
}

/** Locks every robot's plan for the next three beats. */
export function startBattleRound(state: BattleState, beatLimit: number): BattleState {
  if (state.roundPlans || battleResult(state, beatLimit)) return state

  const roundPlans = new Map<string, TacticalPlan>()
  for (const [robotId, strategy] of state.strategies) {
    roundPlans.set(robotId, planner.plan(strategy))
  }

  return {
    ...state,
    round: state.roundBeat === BEATS_PER_ROUND ? state.round + 1 : state.round,
    roundBeat: 0,
    events: [],
    roundPlans,
  }
}

/** Resolves one beat: every robot picks an action from its plan, then all actions happen at once. */
export function advanceBattle(arena: Arena, state: BattleState, beatLimit: number): BattleState {
  const { robots, roundPlans } = state
  if (!roundPlans) return state

  const actions = new Map<string, CombatAction>()
  for (const robot of robots) {
    const plan = roundPlans.get(robot.id)
    if (!plan) continue

    const movement = state.movements.get(robot.id)
    const clash = state.events.find((event) =>
      event.type === 'move-blocked' && event.reason === 'contested' && event.robotId === robot.id,
    )
    actions.set(robot.id, selector.select(arena, robots, robot, plan, {
      beat: state.beat,
      contestedTile: clash?.type === 'move-blocked' ? clash.to : undefined,
      unusedShield: state.unusedShields.has(robot.id),
      movement: {
        roundBeatsLeft: BEATS_PER_ROUND - state.roundBeat,
        movedThisRound: movement?.lastMoveRound === state.round,
        attacksInPlace: movement?.attacksInPlace ?? 0,
        previousTile: movement?.previousTile,
      },
    }))
  }

  const result = resolver.resolve(arena, robots, actions)
  const unusedShields = new Set(state.unusedShields)
  const lastWeapons = new Map(state.lastWeapons)
  const movements = new Map(state.movements)
  for (const event of result.events) {
    if (event.type === 'shielded') unusedShields.add(event.robotId)
    if (event.type === 'damaged' || event.type === 'moved' || (event.type === 'attack' && event.outcome === 'hit')) {
      unusedShields.delete(event.robotId)
    }
    if (event.type === 'attack' && event.outcome !== 'charging' && event.outcome !== 'invalid-target') {
      lastWeapons.set(event.robotId, event.weapon)
    }
    if (event.type === 'moved') {
      movements.set(event.robotId, { attacksInPlace: 0, lastMoveRound: state.round, previousTile: event.from })
    }
    if (event.type === 'attack') {
      const previous = movements.get(event.robotId)
      movements.set(event.robotId, { ...previous, attacksInPlace: (previous?.attacksInPlace ?? 0) + 1 })
    }
  }
  const beat = state.beat + 1
  const roundBeat = state.roundBeat + 1
  const complete = roundBeat === BEATS_PER_ROUND || battleResult({ beat, robots: result.robots }, beatLimit) !== null
  return {
    ...state,
    ...result,
    unusedShields,
    lastWeapons,
    movements,
    beat,
    roundBeat,
    roundPlans: complete ? null : roundPlans,
  }
}

/** Restores HP to a living robot (e.g. a quiz reward), up to its starting HP. */
export function healBattleRobot(state: BattleState, robotId: string, amount: number): BattleState {
  const robots = state.robots.map((robot) => (robot.id === robotId && robot.isAlive ? robot.heal(amount) : robot))
  return { ...state, robots }
}

/** Removes a robot that left the match. */
export function removeBattleRobot(state: BattleState, robotId: string): BattleState {
  const strategies = new Map(state.strategies)
  strategies.delete(robotId)
  const roundPlans = state.roundPlans && new Map(state.roundPlans)
  roundPlans?.delete(robotId)
  return { ...state, robots: state.robots.filter((robot) => robot.id !== robotId), strategies, roundPlans }
}

export function battleResult({ beat, robots }: Pick<BattleState, 'beat' | 'robots'>, beatLimit: number): BattleResult | null {
  const living = robots.filter((robot) => robot.isAlive)
  if (living.length < 2) return { winnerId: living[0]?.id ?? null, reason: 'knockout' }
  if (beat < beatLimit) return null

  const highestHp = Math.max(...living.map(({ hp }) => hp))
  const leaders = living.filter(({ hp }) => hp === highestHp)
  return { winnerId: leaders.length === 1 ? leaders[0].id : null, reason: 'beat-limit' }
}
