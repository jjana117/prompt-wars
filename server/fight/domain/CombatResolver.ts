import type { Arena } from './Arena.ts'
import type { Robot } from './Robot.ts'
import { SHIELD_DAMAGE_REDUCTION, WEAPON_STATS, weaponDamageThisBeat, weaponHasClearPath } from './combatRules.ts'
import type { CombatAction, CombatEvent, Position } from './combatTypes.ts'
import { isBetween, tileDistance, tileKey } from './grid.ts'

type ActionsByRobot = ReadonlyMap<string, CombatAction>

export interface BeatResult {
  readonly robots: readonly Robot[]
  readonly events: readonly CombatEvent[]
}

export class CombatResolver {
  resolve(arena: Arena, robots: readonly Robot[], actions: ActionsByRobot): BeatResult {
    const events: CombatEvent[] = []
    const living = robots.filter((robot) => robot.isAlive)
    const afterMovement = this.resolveMovement(arena, living, actions, events)
    const shielded = new Set<string>()
    for (const robotId of afterMovement.keys()) {
      if (actions.get(robotId)?.type === 'shield') {
        shielded.add(robotId)
        events.push({ type: 'shielded', robotId })
      }
    }

    const startingPositions = new Map(living.map((robot) => [robot.id, robot.position]))
    const { damage: incomingDamage, aims } = this.collectAttacks(arena, afterMovement, startingPositions, actions, events)

    const updatedRobots = robots.map((robot) => {
      const movedRobot = afterMovement.get(robot.id)
      if (!movedRobot) return robot

      const aimedRobot = movedRobot.withAim(aims.get(robot.id) ?? null)
      const incoming = incomingDamage.get(robot.id)
      if (incoming === undefined) return aimedRobot

      const damage = shielded.has(robot.id) ? Math.max(1, incoming - SHIELD_DAMAGE_REDUCTION) : incoming
      const injured = aimedRobot.takeDamage(damage)
      events.push({ type: 'damaged', robotId: robot.id, amount: movedRobot.hp - injured.hp, hp: injured.hp })
      if (!injured.isAlive) events.push({ type: 'knocked-out', robotId: robot.id })
      return injured
    })

    return { robots: updatedRobots, events }
  }

  private resolveMovement(
    arena: Arena,
    robots: readonly Robot[],
    actions: ActionsByRobot,
    events: CombatEvent[],
  ): Map<string, Robot> {
    const occupied = new Set(robots.map((robot) => tileKey(robot.position)))
    const claims = new Map<string, number>()
    const candidates: { robot: Robot, to: Position, key: string }[] = []

    for (const robot of robots) {
      const action = actions.get(robot.id)
      if (action?.type !== 'move') continue

      const { to } = action
      if (!arena.isWalkable(to) || tileDistance(robot.position, to) !== 1) {
        events.push({ type: 'move-blocked', robotId: robot.id, to, reason: 'invalid-step' })
        continue
      }

      const key = tileKey(to)
      if (occupied.has(key)) {
        events.push({ type: 'move-blocked', robotId: robot.id, to, reason: 'occupied' })
        continue
      }

      candidates.push({ robot, to, key })
      claims.set(key, (claims.get(key) ?? 0) + 1)
    }

    const afterMovement = new Map(robots.map((robot) => [robot.id, robot]))
    for (const { robot, to, key } of candidates) {
      if (claims.get(key) !== 1) {
        events.push({ type: 'move-blocked', robotId: robot.id, to, reason: 'contested' })
        continue
      }

      const movedRobot = robot.moveTo(to)
      afterMovement.set(robot.id, movedRobot)
      events.push({ type: 'moved', robotId: robot.id, from: robot.position, to: movedRobot.position })
    }

    return afterMovement
  }

  private collectAttacks(
    arena: Arena,
    robots: ReadonlyMap<string, Robot>,
    startingPositions: ReadonlyMap<string, Position>,
    actions: ActionsByRobot,
    events: CombatEvent[],
  ): { damage: Map<string, number>, aims: Map<string, string> } {
    const damage = new Map<string, number>()
    const aims = new Map<string, string>()
    const addDamage = (robotId: string, amount: number) => {
      damage.set(robotId, (damage.get(robotId) ?? 0) + amount)
    }

    for (const [robotId, robot] of robots) {
      const action = actions.get(robotId)
      if (action?.type !== 'attack') continue

      const { targetId, weapon } = action
      const target = robots.get(targetId)
      const attack = { type: 'attack', robotId, targetId, weapon } as const
      if (!target || targetId === robotId) {
        events.push({ ...attack, outcome: 'invalid-target' })
        continue
      }

      const impact = (weapon === 'bomb' ? startingPositions.get(targetId) : undefined) ?? target.position
      if (tileDistance(robot.position, impact) > WEAPON_STATS[weapon].range) {
        events.push({ ...attack, outcome: 'out-of-range' })
        continue
      }
      if (!weaponHasClearPath(arena, weapon, robot.position, impact)) {
        events.push({ ...attack, outcome: 'blocked' })
        continue
      }

      const immediateDamage = weaponDamageThisBeat(weapon, robot.aimedAt, targetId)
      if (immediateDamage === 0) {
        aims.set(robotId, targetId)
        events.push({ ...attack, outcome: 'charging' })
        continue
      }

      if (weapon === 'bomb') {
        let hit = false
        const { splashRange, splashDamage } = WEAPON_STATS.bomb
        for (const nearby of robots.values()) {
          const distance = tileDistance(impact, nearby.position)
          if (distance > splashRange) continue
          addDamage(nearby.id, distance === 0 ? immediateDamage : splashDamage)
          hit = true
        }
        events.push({ ...attack, impact, outcome: hit ? 'hit' : 'miss' })
        continue
      }

      addDamage(targetId, immediateDamage)
      const piercedIds = weapon === 'laser'
        ? [...robots.values()].filter((other) => isBetween(robot.position, impact, other.position)).map(({ id }) => id)
        : []
      for (const id of piercedIds) addDamage(id, immediateDamage)
      events.push(piercedIds.length ? { ...attack, piercedIds, outcome: 'hit' } : { ...attack, outcome: 'hit' })
    }

    return { damage, aims }
  }
}
