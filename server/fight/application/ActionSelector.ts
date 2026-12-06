import type { Arena } from '../domain/Arena.ts'
import type { Robot } from '../domain/Robot.ts'
import { SHIELD_DAMAGE_REDUCTION, WEAPON_STATS, weaponDamageThisBeat, weaponHasClearPath, type WeaponId } from '../domain/combatRules.ts'
import type { CombatAction, Position } from '../domain/combatTypes.ts'
import { tileDistance, tileKey } from '../domain/grid.ts'
import { LOW_HEALTH_HP, type TacticalPlan, type TargetPriority } from './strategy.ts'

const weaponsByDamage = (Object.keys(WEAPON_STATS) as WeaponId[])
  .sort((a, b) => WEAPON_STATS[b].damage - WEAPON_STATS[a].damage)

const STATIONARY_ATTACK_LIMIT = 2

export interface MovementContext {
  readonly roundBeatsLeft: number
  readonly movedThisRound: boolean
  readonly attacksInPlace: number
  readonly previousTile?: Position
}

interface BeatContext {
  readonly beat: number
  readonly contestedTile?: Position
  readonly unusedShield?: boolean
  readonly movement?: MovementContext
}

/**
 * Whether the robot has to move this beat: it hasn't moved yet this round and the round is ending, or it
 * already attacked STATIONARY_ATTACK_LIMIT times from the same tile (a charged sniper shot may still fire).
 * Shared by the regular tactics and by tactic rules, so every robot follows the same limits.
 */
export function mustReposition(robot: Robot, plan: TacticalPlan, movement: MovementContext | undefined): boolean {
  if (!movement) return false
  const needsRoundMove = !movement.movedThisRound
    && (movement.roundBeatsLeft === 1 || (movement.roundBeatsLeft === 2 && plan.preferredWeapon === 'sniper' && !robot.aimedAt))
  return needsRoundMove || (movement.attacksInPlace >= STATIONARY_ATTACK_LIMIT && !robot.aimedAt)
}

export class ActionSelector {
  select(
    arena: Arena,
    robots: readonly Robot[],
    robot: Robot,
    plan: TacticalPlan,
    context: BeatContext = { beat: 0 },
  ): CombatAction {
    if (!robot.isAlive) return { type: 'wait' }

    const opponents = robots.filter((other) => other.isAlive && other.id !== robot.id)
    opponents.sort((a, b) => this.compareTargets(a, b, robot.position, plan.target))
    const occupied = new Set(opponents.map((other) => tileKey(other.position)))
    const contestedKey = context.contestedTile && tileKey(context.contestedTile)
    const neighbors = arena.getWalkableNeighbors(robot.position).filter((tile) => {
      const key = tileKey(tile)
      return key !== contestedKey && !occupied.has(key)
    })
    const lowHp = robot.hp <= LOW_HEALTH_HP
    const holding = lowHp && plan.lowHealth === 'hold-position'
    const movement = context.movement
    const needsReposition = mustReposition(robot, plan, movement)

    if (lowHp && plan.lowHealth !== 'keep-pressing') {
      const defense = this.defend(arena, robot, opponents, holding ? [] : neighbors, !context.unusedShield)
      if (defense) return defense
    }

    if (!holding && plan.positioning.includes('dodge')) {
      const evade = this.evadeLock(arena, robot, opponents, neighbors)
      if (evade) return { type: 'move', to: evade }
    }

    if (needsReposition && opponents.length > 0) {
      const step = this.reposition(arena, neighbors, robot, opponents, plan, movement?.previousTile)
      if (step) return { type: 'move', to: step }
    }

    const approach = this.chooseApproach(plan.approach, robot.id, context.beat)
    const range = WEAPON_STATS[plan.preferredWeapon].range
    for (const target of opponents) {
      const weapon = this.chooseWeapon(arena, robot, target, plan.preferredWeapon)
      const chargedShot = weapon === 'sniper' && robot.aimedAt === target.id
      if (weapon && (holding || contestedKey || chargedShot || weaponDamageThisBeat(weapon, robot.aimedAt, target.id) >= target.hp)) {
        return { type: 'attack', targetId: target.id, weapon }
      }
      if (holding) continue

      const steps = this.orderSteps(arena, neighbors, target.position, opponents, robot.id, plan)
      if (plan.positioning.includes('keep-distance') && weapon) {
        const distance = tileDistance(robot.position, target.position)
        const moveAway = steps.find((tile) => tileDistance(tile, target.position) > distance
          && arena.hasLineOfSight(tile, target.position))
        if (distance < Math.max(2, range) && moveAway) return { type: 'move', to: moveAway }
      }

      if (weapon && (weapon === plan.preferredWeapon || approach === 'take-shot')) {
        return { type: 'attack', targetId: target.id, weapon }
      }

      const route = this.findFiringStep(arena, robot.position, target.position, plan.preferredWeapon, occupied, steps)
      if (route && (!weapon || approach === 'pursue' || route.length === 1
        || weaponDamageThisBeat(weapon, robot.aimedAt, target.id) === 0)) {
        return { type: 'move', to: route.firstStep }
      }
      if (weapon) return { type: 'attack', targetId: target.id, weapon }
    }

    return { type: 'wait' }
  }

  private reposition(
    arena: Arena,
    steps: readonly Position[],
    robot: Robot,
    opponents: readonly Robot[],
    plan: TacticalPlan,
    previousTile?: Position,
  ): Position | undefined {
    const target = opponents[0].position
    const range = WEAPON_STATS[plan.preferredWeapon].range
    const previousKey = previousTile && tileKey(previousTile)
    const avoidDamage = robot.hp <= LOW_HEALTH_HP || plan.approach === 'take-shot' || plan.positioning.includes('use-cover')
    const ranked = this.orderSteps(arena, steps, target, opponents, robot.id, plan)
    let best: Position | undefined
    let bestScore = -Infinity

    for (const tile of ranked) {
      const distance = tileDistance(tile, target)
      const canFire = distance <= range && weaponHasClearPath(arena, plan.preferredWeapon, tile, target)
      const threat = avoidDamage ? this.estimateDamage(arena, tile, robot.id, opponents) : 0
      const backtrack = tileKey(tile) === previousKey ? 2 : 0
      const score = (canFire ? 4 : 0) - Math.abs(distance - range) - threat - backtrack
      if (score <= bestScore) continue

      best = tile
      bestScore = score
    }

    return best
  }

  private evadeLock(arena: Arena, robot: Robot, opponents: readonly Robot[], steps: readonly Position[]): Position | undefined {
    const sniperThreatens = (opponent: Robot, tile: Position) =>
      tileDistance(opponent.position, tile) <= WEAPON_STATS.sniper.range && arena.hasLineOfSight(opponent.position, tile)
    const snipers = opponents.filter((opponent) => opponent.aimedAt === robot.id && sniperThreatens(opponent, robot.position))
    if (snipers.length === 0) return undefined

    return steps.find((tile) => snipers.every((opponent) => !sniperThreatens(opponent, tile)))
  }

  private compareTargets(a: Robot, b: Robot, from: Position, priority: TargetPriority): number {
    const byDistance = tileDistance(from, a.position) - tileDistance(from, b.position)

    switch (priority.kind) {
      case 'weakest': return a.hp - b.hp || byDistance
      case 'strongest': return b.hp - a.hp || byDistance
      case 'specific': return Number(b.id === priority.robotId) - Number(a.id === priority.robotId) || byDistance
      case 'closest': return byDistance
    }
  }

  private chooseApproach(approach: TacticalPlan['approach'], robotId: string, beat: number) {
    if (approach !== 'vary') return approach

    let seed = beat + 1
    for (const character of robotId) {
      seed = Math.imul(seed ^ character.charCodeAt(0), 16777619)
    }
    return (seed >>> 0) % 3 === 0 ? 'pursue' : 'take-shot'
  }

  private orderSteps(
    arena: Arena,
    steps: readonly Position[],
    target: Position,
    opponents: readonly Robot[],
    robotId: string,
    plan: TacticalPlan,
  ): readonly Position[] {
    if (plan.positioning.length === 0) return steps

    const ranked = steps.map((tile) => {
      let score = 0
      for (const preference of plan.positioning) {
        switch (preference) {
          case 'keep-distance':
            score -= Math.abs(tileDistance(tile, target) - Math.max(2, WEAPON_STATS[plan.preferredWeapon].range))
            break
          case 'use-cover':
            if (!arena.hasLineOfSight(tile, target)) score += 1
            break
          case 'dodge':
            score -= this.estimateDamage(arena, tile, robotId, opponents)
            break
          case 'take-center':
            score -= tileDistance(tile, { x: (arena.width - 1) / 2, y: (arena.height - 1) / 2 })
            break
        }
      }
      return { tile, score }
    })

    return ranked.sort((a, b) => b.score - a.score).map(({ tile }) => tile)
  }

  private chooseWeapon(arena: Arena, robot: Robot, target: Robot, preferred: WeaponId): WeaponId | undefined {
    const distance = tileDistance(robot.position, target.position)
    const canHit = (weapon: WeaponId) => WEAPON_STATS[weapon].range >= distance
      && weaponHasClearPath(arena, weapon, robot.position, target.position)
    if (canHit(preferred)) return preferred

    // A fallback is an immediate shot. Charging a sniper is a loadout choice.
    const instant = weaponsByDamage.filter((weapon) => weapon !== 'sniper' && canHit(weapon))
    if (distance <= WEAPON_STATS.bomb.splashRange && instant.includes('laser')) return 'laser'
    return instant[0]
  }

  private findFiringStep(
    arena: Arena,
    from: Position,
    target: Position,
    weapon: WeaponId,
    occupied: ReadonlySet<string>,
    steps: readonly Position[],
  ): { firstStep: Position, length: number } | undefined {
    const visited = new Set(occupied)
    visited.add(tileKey(from))
    const queue = steps.map((tile) => {
      visited.add(tileKey(tile))
      return { tile, firstStep: tile, length: 1 }
    })

    for (let index = 0; index < queue.length; index++) {
      const { tile, firstStep, length } = queue[index]
      if (tileDistance(tile, target) <= WEAPON_STATS[weapon].range && weaponHasClearPath(arena, weapon, tile, target)) {
        return { firstStep, length }
      }

      for (const neighbor of arena.getWalkableNeighbors(tile)) {
        const key = tileKey(neighbor)
        if (visited.has(key)) continue
        visited.add(key)
        queue.push({ tile: neighbor, firstStep, length: length + 1 })
      }
    }

    return undefined
  }

  private defend(
    arena: Arena,
    robot: Robot,
    opponents: readonly Robot[],
    steps: readonly Position[],
    canShield: boolean,
  ): CombatAction | undefined {
    const currentThreat = this.estimateDamage(arena, robot.position, robot.id, opponents)
    if (currentThreat === 0) return undefined

    let safeStep: Position | undefined
    let lowestThreat = currentThreat
    for (const neighbor of steps) {
      const threat = this.estimateDamage(arena, neighbor, robot.id, opponents)
      if (threat < lowestThreat) {
        safeStep = neighbor
        lowestThreat = threat
      }
    }

    const shieldThreat = Math.max(1, currentThreat - SHIELD_DAMAGE_REDUCTION)
    if (safeStep && (lowestThreat < robot.hp || lowestThreat <= shieldThreat)) {
      return { type: 'move', to: safeStep }
    }
    if (canShield && currentThreat >= robot.hp && shieldThreat < robot.hp) return { type: 'shield' }
    return undefined
  }

  private estimateDamage(arena: Arena, tile: Position, robotId: string, opponents: readonly Robot[]): number {
    let total = 0
    for (const opponent of opponents) {
      const distance = tileDistance(opponent.position, tile)
      let strongest = 0
      for (const weapon of weaponsByDamage) {
        if (WEAPON_STATS[weapon].range < distance || !weaponHasClearPath(arena, weapon, opponent.position, tile)) continue
        strongest = Math.max(strongest, weaponDamageThisBeat(weapon, opponent.aimedAt, robotId))
      }
      total += strongest
    }
    return total
  }
}
