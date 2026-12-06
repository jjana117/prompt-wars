// Beat-by-beat battle simulation for any number of robots, shared by the multiplayer match (server)
// and the single-screen combat preview (src/fight/combatPreview.ts).

import { LocalPlanner } from '../adapters/LocalPlanner.ts'
import type { Arena } from '../domain/Arena.ts'
import { CombatResolver } from '../domain/CombatResolver.ts'
import { Robot } from '../domain/Robot.ts'
import type { WeaponId } from '../domain/combatRules.ts'
import type { CombatAction, CombatEvent, Position } from '../domain/combatTypes.ts'
import { ActionSelector, mustReposition, type MovementContext } from './ActionSelector.ts'
import type { StrategySelection, TacticalPlan } from './strategy.ts'
import { evaluateRules, type TacticRule } from './TacticRules.ts'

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
  /** Plans chosen elsewhere (e.g. by Junie) that replace the LocalPlanner for those robots. */
  readonly planOverrides?: ReadonlyMap<string, TacticalPlan>
  /** Conditional rules (e.g. written by Junie) checked every beat before the regular tactics. */
  readonly ruleSets?: ReadonlyMap<string, readonly TacticRule[]>
  /** Which rule (index) decided each robot's action in the last beat. */
  readonly ruleHits?: ReadonlyMap<string, number>
  /** Robots driven by their own code (e.g. written by Junie), checked before rules and regular tactics. */
  readonly brains?: ReadonlyMap<string, RobotBrain>
  /** The short note each robot's brain gave with its last action. */
  readonly brainNotes?: ReadonlyMap<string, string>
  /** The state each robot's brain was in during the last beat. */
  readonly brainStates?: ReadonlyMap<string, number>
}

/** What a robot brain gets to look at each beat. */
export interface BrainView {
  readonly arena: Arena
  readonly robots: readonly Robot[]
  readonly robot: Robot
  /** 0-based beat number. */
  readonly beat: number
  readonly unusedShield: boolean
  /** The robot has to move this beat (same limits as the regular tactics). */
  readonly mustMove: boolean
  /** What happened in the previous beat (e.g. who hit whom). */
  readonly events: readonly CombatEvent[]
}

/** Something that picks a robot's action every beat, e.g. a state machine written by Junie. */
export interface RobotBrain {
  /**
   * The robot's action (null: let the rules / regular tactics decide this beat), an optional short note for the
   * screens, and the brain's current state (if it has states).
   */
  decide(view: BrainView): { action: CombatAction | null; note: string | null; state?: number } | null
}

/** Drives this robot with a brain from the next beat on. */
export function setBattleBrain(state: BattleState, robotId: string, brain: RobotBrain): BattleState {
  if (!state.strategies.has(robotId)) return state
  return { ...state, brains: new Map(state.brains).set(robotId, brain) }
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

/**
 * Uses this plan for the robot from the next round on, instead of planning from its strategy locally,
 * and (optionally) conditional rules that are checked every beat.
 */
export function setBattlePlan(
  state: BattleState,
  robotId: string,
  plan: TacticalPlan,
  rules: readonly TacticRule[] = [],
): BattleState {
  if (!state.strategies.has(robotId)) return state
  return {
    ...state,
    planOverrides: new Map(state.planOverrides).set(robotId, plan),
    ruleSets: new Map(state.ruleSets).set(robotId, rules),
  }
}

/** Locks every robot's plan for the next three beats. */
export function startBattleRound(state: BattleState, beatLimit: number): BattleState {
  if (state.roundPlans || battleResult(state, beatLimit)) return state

  const roundPlans = new Map<string, TacticalPlan>()
  for (const [robotId, strategy] of state.strategies) {
    roundPlans.set(robotId, state.planOverrides?.get(robotId) ?? planner.plan(strategy))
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
  const ruleHits = new Map<string, number>()
  const brainNotes = new Map<string, string>()
  const brainStates = new Map<string, number>()
  for (const robot of robots) {
    const plan = roundPlans.get(robot.id)
    if (!plan) continue

    const movement = state.movements.get(robot.id)
    const clash = state.events.find((event) =>
      event.type === 'move-blocked' && event.reason === 'contested' && event.robotId === robot.id,
    )
    const movementContext: MovementContext = {
      roundBeatsLeft: BEATS_PER_ROUND - state.roundBeat,
      movedThisRound: movement?.lastMoveRound === state.round,
      attacksInPlace: movement?.attacksInPlace ?? 0,
      previousTile: movement?.previousTile,
    }

    const mustMove = mustReposition(movementContext)

    // The robot's own code comes first, then its rules; if neither decides, the regular tactics do.
    const brain = state.brains?.get(robot.id)
    const thought = brain?.decide({
      arena,
      robots,
      robot,
      beat: state.beat,
      unusedShield: state.unusedShields.has(robot.id),
      mustMove,
      events: state.events,
    })
    if (thought?.note) brainNotes.set(robot.id, thought.note)
    if (thought?.state !== undefined) brainStates.set(robot.id, thought.state)
    if (thought?.action) {
      actions.set(robot.id, thought.action)
      continue
    }

    const rules = state.ruleSets?.get(robot.id)
    const decision = rules?.length
      ? evaluateRules(arena, robots, robot, rules, {
          beat: state.beat,
          unusedShield: state.unusedShields.has(robot.id),
          defaultTarget: plan.target,
          defaultWeapon: plan.preferredWeapon,
          // Rules follow the same movement limits as the regular tactics (no endless attacks from one tile).
          mustMove,
        })
      : null
    if (decision) {
      actions.set(robot.id, decision.action)
      ruleHits.set(robot.id, decision.ruleIndex)
      continue
    }

    actions.set(robot.id, selector.select(arena, robots, robot, plan, {
      beat: state.beat,
      contestedTile: clash?.type === 'move-blocked' ? clash.to : undefined,
      unusedShield: state.unusedShields.has(robot.id),
      movement: movementContext,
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
    if (event.type === 'attack' && event.outcome !== 'invalid-target') {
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
    ruleHits,
    brainNotes,
    brainStates,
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
  const planOverrides = new Map(state.planOverrides)
  planOverrides.delete(robotId)
  const ruleSets = new Map(state.ruleSets)
  ruleSets.delete(robotId)
  const brains = new Map(state.brains)
  brains.delete(robotId)
  return { ...state, robots: state.robots.filter((robot) => robot.id !== robotId), strategies, roundPlans, planOverrides, ruleSets, brains }
}

export function battleResult({ beat, robots }: Pick<BattleState, 'beat' | 'robots'>, beatLimit: number): BattleResult | null {
  const living = robots.filter((robot) => robot.isAlive)
  if (living.length < 2) return { winnerId: living[0]?.id ?? null, reason: 'knockout' }
  if (beat < beatLimit) return null

  const highestHp = Math.max(...living.map(({ hp }) => hp))
  const leaders = living.filter(({ hp }) => hp === highestHp)
  return { winnerId: leaders.length === 1 ? leaders[0].id : null, reason: 'beat-limit' }
}
