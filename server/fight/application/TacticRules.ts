// Conditional tactic rules ("if my HP is at most 4, take cover"). Junie writes up to MAX_RULES of them from the
// player's prompt. Every beat the rules are checked in order; the first one whose conditions hold and whose action
// is possible right now decides the robot's action. Otherwise the regular ActionSelector decides.

import type { Arena } from '../domain/Arena.ts'
import type { Robot } from '../domain/Robot.ts'
import { WEAPON_STATS, weaponHasClearPath, type WeaponId } from '../domain/combatRules.ts'
import type { CombatAction, Position } from '../domain/combatTypes.ts'
import { tileDistance, tileKey } from '../domain/grid.ts'
import { LOW_HEALTH_HP, type TargetPriority } from './strategy.ts'

export const MAX_RULES = 4

/** All given conditions must hold. Distances are in tiles (steps), HP in hit points. */
export interface RuleCondition {
  myHpAtMost?: number
  myHpAbove?: number
  /** The nearest living enemy is at most this many tiles away. */
  enemyWithin?: number
  /** The nearest living enemy is more than this many tiles away. */
  enemyFartherThan?: number
  /** The rule's target has at most this much HP. */
  targetHpAtMost?: number
  /** An enemy sniper is aiming at me. */
  lockedOn?: boolean
  /** Only from this beat of the battle on (1 = first beat). */
  fromBeat?: number
  /** Only before this beat of the battle (for opening moves). */
  beforeBeat?: number
  /** The rule's target is at most this many tiles away. */
  targetWithin?: number
  /** The rule's target is more than this many tiles away. */
  targetFartherThan?: number
  /** true: no enemy has a clear line of sight to me. false: at least one does. */
  inCover?: boolean
  /** true: I have a clear line of sight to the rule's target. */
  targetInSight?: boolean
  /** At most this many enemies are still standing (e.g. 1 = the final duel). */
  enemiesAtMost?: number
  /** true: I have less HP than the rule's target. */
  weakerThanTarget?: boolean
}

export type RuleAction =
  | { type: 'attack'; weapon?: WeaponId; target?: TargetPriority }
  | { type: 'approach'; target?: TargetPriority }
  | { type: 'retreat' }
  | { type: 'take-cover' }
  | { type: 'shield' }
  | { type: 'hold' }
  | { type: 'go-center' }
  /** Stay about `distance` tiles from the target: step back when closer, step in when farther. */
  | { type: 'keep-distance'; distance: number; target?: TargetPriority }

export interface TacticRule {
  when: RuleCondition
  do: RuleAction
  /** Short description shown on the host screen, e.g. "Low HP → hide behind a wall". */
  label: string
}

export interface RuleContext {
  /** 0-based beat number of the battle. */
  beat: number
  /** The robot's shield from an earlier beat is still up (raising it again does nothing). */
  unusedShield: boolean
  /** Default target when a rule doesn't name one. */
  defaultTarget: TargetPriority
  /** Default weapon when an attack rule doesn't name one. */
  defaultWeapon: WeaponId
  /**
   * The robot has to move this beat (it attacked twice from the same tile, or hasn't moved this round).
   * Attacks are then not possible; like the regular tactics, a robot at low HP may still shield or hold.
   */
  mustMove?: boolean
}

export interface RuleDecision {
  action: CombatAction
  ruleIndex: number
}

export function evaluateRules(
  arena: Arena,
  robots: readonly Robot[],
  robot: Robot,
  rules: readonly TacticRule[],
  context: RuleContext,
): RuleDecision | null {
  if (!robot.isAlive) return null
  const enemies = robots.filter((other) => other.isAlive && other.id !== robot.id)
  if (enemies.length === 0) return null
  const nearestDistance = Math.min(...enemies.map((enemy) => tileDistance(robot.position, enemy.position)))
  const occupied = new Set(robots.filter((r) => r.isAlive && r.id !== robot.id).map((r) => tileKey(r.position)))
  const steps = arena.getWalkableNeighbors(robot.position).filter((tile) => !occupied.has(tileKey(tile)))

  for (const [ruleIndex, rule] of rules.entries()) {
    const target = pickTarget(robot, enemies, ruleTarget(rule.do) ?? context.defaultTarget)
    if (!conditionHolds(rule.when, arena, robot, enemies, target, nearestDistance, context)) continue
    const action = actionFor(rule.do, arena, robot, enemies, target, steps, context)
    if (action) return { action, ruleIndex }
  }
  return null
}

function ruleTarget(action: RuleAction): TargetPriority | undefined {
  return action.type === 'attack' || action.type === 'approach' || action.type === 'keep-distance' ? action.target : undefined
}

function pickTarget(robot: Robot, enemies: readonly Robot[], priority: TargetPriority): Robot {
  const distance = (r: Robot) => tileDistance(robot.position, r.position)
  const sorted = [...enemies].sort((a, b) => {
    switch (priority.kind) {
      case 'weakest':
        return a.hp - b.hp || distance(a) - distance(b)
      case 'strongest':
        return b.hp - a.hp || distance(a) - distance(b)
      case 'specific':
        return Number(b.id === priority.robotId) - Number(a.id === priority.robotId) || distance(a) - distance(b)
      case 'closest':
        return distance(a) - distance(b)
    }
  })
  return sorted[0]
}

function conditionHolds(
  when: RuleCondition,
  arena: Arena,
  robot: Robot,
  enemies: readonly Robot[],
  target: Robot,
  nearestDistance: number,
  context: RuleContext,
): boolean {
  const beat = context.beat + 1
  const targetDistance = tileDistance(robot.position, target.position)
  const seenBy = () => enemies.some((enemy) => arena.hasLineOfSight(enemy.position, robot.position))
  return (
    (when.myHpAtMost === undefined || robot.hp <= when.myHpAtMost) &&
    (when.myHpAbove === undefined || robot.hp > when.myHpAbove) &&
    (when.enemyWithin === undefined || nearestDistance <= when.enemyWithin) &&
    (when.enemyFartherThan === undefined || nearestDistance > when.enemyFartherThan) &&
    (when.targetHpAtMost === undefined || target.hp <= when.targetHpAtMost) &&
    (when.lockedOn === undefined || enemies.some((enemy) => enemy.aimedAt === robot.id) === when.lockedOn) &&
    (when.fromBeat === undefined || beat >= when.fromBeat) &&
    (when.beforeBeat === undefined || beat < when.beforeBeat) &&
    (when.targetWithin === undefined || targetDistance <= when.targetWithin) &&
    (when.targetFartherThan === undefined || targetDistance > when.targetFartherThan) &&
    (when.inCover === undefined || !seenBy() === when.inCover) &&
    (when.targetInSight === undefined || arena.hasLineOfSight(robot.position, target.position) === when.targetInSight) &&
    (when.enemiesAtMost === undefined || enemies.length <= when.enemiesAtMost) &&
    (when.weakerThanTarget === undefined || robot.hp < target.hp === when.weakerThanTarget)
  )
}

/** The concrete action for this beat, or null if the rule's action isn't possible right now. */
function actionFor(
  action: RuleAction,
  arena: Arena,
  robot: Robot,
  enemies: readonly Robot[],
  target: Robot,
  steps: readonly Position[],
  context: RuleContext,
): CombatAction | null {
  const best = (score: (tile: Position) => number, current: number) => {
    const scored = steps.map((tile) => ({ tile, score: score(tile) })).sort((a, b) => a.score - b.score)
    return scored.length > 0 && scored[0].score < current ? scored[0].tile : null
  }
  const nearestEnemy = (from: Position) => Math.min(...enemies.map((enemy) => tileDistance(from, enemy.position)))
  const exposure = (from: Position) => enemies.filter((enemy) => arena.hasLineOfSight(enemy.position, from)).length
  // When the robot has to move, only moves are possible (low-HP robots may still defend, as in the regular tactics).
  const standingStill = action.type === 'attack' || action.type === 'shield' || action.type === 'hold'
  if (context.mustMove && standingStill && (action.type === 'attack' || robot.hp > LOW_HEALTH_HP)) return null

  switch (action.type) {
    case 'attack': {
      const weapon = action.weapon ?? context.defaultWeapon
      const inRange = tileDistance(robot.position, target.position) <= WEAPON_STATS[weapon].range
      return inRange && weaponHasClearPath(arena, weapon, robot.position, target.position)
        ? { type: 'attack', targetId: target.id, weapon }
        : null
    }
    case 'approach': {
      const to = best((tile) => tileDistance(tile, target.position), tileDistance(robot.position, target.position))
      return to ? { type: 'move', to } : null
    }
    case 'retreat': {
      const to = best((tile) => -nearestEnemy(tile), -nearestEnemy(robot.position))
      return to ? { type: 'move', to } : null
    }
    case 'take-cover': {
      // Fewer enemies with a clear line of sight is better; ties go to the tile farther from enemies.
      const score = (tile: Position) => exposure(tile) * 100 - nearestEnemy(tile)
      const to = best(score, score(robot.position))
      return to ? { type: 'move', to } : null
    }
    case 'shield':
      return context.unusedShield ? null : { type: 'shield' }
    case 'hold':
      return { type: 'wait' }
    case 'keep-distance': {
      const gap = (tile: Position) => Math.abs(tileDistance(tile, target.position) - action.distance)
      const to = best(gap, gap(robot.position))
      return to ? { type: 'move', to } : null
    }
    case 'go-center': {
      const center = { x: (arena.width - 1) / 2, y: (arena.height - 1) / 2 }
      const toCenter = (tile: Position) => Math.abs(tile.x - center.x) + Math.abs(tile.y - center.y)
      const to = best(toCenter, toCenter(robot.position))
      return to ? { type: 'move', to } : null
    }
  }
}
