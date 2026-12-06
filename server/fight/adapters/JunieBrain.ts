// Connects robot code (running in the sandbox) to the battle: builds the situation the code sees each beat and
// turns its answer into a validated game action. The code only ever sees a copy of the state, and only legal
// actions get through (real tiles, real enemies, existing weapons, and the same movement limits as everyone).

import type { BrainView, RobotBrain } from '../application/battle.ts'
import { LOW_HEALTH_HP } from '../application/strategy.ts'
import { STARTING_HP, WEAPON_STATS, type WeaponId } from '../domain/combatRules.ts'
import type { CombatAction, Position } from '../domain/combatTypes.ts'
import { tileDistance, tileKey } from '../domain/grid.ts'
import type { CodeBehavior } from './CodeSandbox.ts'

const DIRECTIONS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const
type Direction = keyof typeof DIRECTIONS

/** The situation robot code receives every beat (documented for Junie in the task). */
export interface CodeState {
  beat: number
  me: { name: string; x: number; y: number; hp: number; maxHp: number; shieldUp: boolean; aimingAt: string | null }
  enemies: { name: string; x: number; y: number; hp: number; distance: number; inSight: boolean; aimingAtMe: boolean }[]
  /** Tiles the robot can step to this beat. */
  steps: { dir: Direction; x: number; y: number; nearestEnemy: number; seenBy: number }[]
  weapons: Record<WeaponId, { damage: number; range: number }>
  /** The robot already attacked twice from this tile or hasn't moved this round: only a move counts. */
  mustMove: boolean
  arena: { width: number; height: number; rows: string[] }
}

export function codeState(view: BrainView, nameOf: (id: string) => string, arenaRows: readonly string[]): CodeState {
  const { arena, robots, robot } = view
  const enemies = robots.filter((r) => r.isAlive && r.id !== robot.id)
  const occupied = new Set(robots.filter((r) => r.isAlive && r.id !== robot.id).map((r) => tileKey(r.position)))
  const steps = (Object.keys(DIRECTIONS) as Direction[]).flatMap((dir) => {
    const [dx, dy] = DIRECTIONS[dir]
    const to = { x: robot.position.x + dx, y: robot.position.y + dy }
    if (!arena.isWalkable(to) || occupied.has(tileKey(to))) return []
    return [{
      dir,
      x: to.x,
      y: to.y,
      nearestEnemy: Math.min(...enemies.map((e) => tileDistance(to, e.position))),
      seenBy: enemies.filter((e) => arena.hasLineOfSight(e.position, to)).length,
    }]
  })
  return {
    beat: view.beat + 1,
    me: {
      name: nameOf(robot.id),
      x: robot.position.x,
      y: robot.position.y,
      hp: robot.hp,
      maxHp: STARTING_HP,
      shieldUp: view.unusedShield,
      aimingAt: robot.aimedAt ? nameOf(robot.aimedAt) : null,
    },
    enemies: enemies.map((e) => ({
      name: nameOf(e.id),
      x: e.position.x,
      y: e.position.y,
      hp: e.hp,
      distance: tileDistance(robot.position, e.position),
      inSight: arena.hasLineOfSight(robot.position, e.position),
      aimingAtMe: e.aimedAt === robot.id,
    })),
    steps,
    weapons: Object.fromEntries(
      (Object.keys(WEAPON_STATS) as WeaponId[]).map((w) => [w, { damage: WEAPON_STATS[w].damage, range: WEAPON_STATS[w].range }]),
    ) as CodeState['weapons'],
    mustMove: view.mustMove,
    arena: { width: arena.width, height: arena.height, rows: [...arenaRows] },
  }
}

/** Turns the code's answer into a legal action, or null (the regular tactics then decide). */
export function actionFromCode(raw: unknown, state: CodeState, view: BrainView, idOf: (name: string) => string | undefined): { action: CombatAction; note: string | null } | null {
  if (typeof raw !== 'object' || raw === null) return null
  const answer = raw as Record<string, unknown>
  const note = typeof answer.note === 'string' ? answer.note.replace(/[\p{C}]/gu, ' ').trim().slice(0, 40) || null : null
  // When the robot must move, only moves are allowed (a robot at low HP may still shield or wait, as in the regular tactics).
  const lowHp = view.robot.hp <= LOW_HEALTH_HP

  switch (answer.type) {
    case 'move': {
      const step = state.steps.find((s) => s.dir === answer.dir)
      if (!step) return null
      const to: Position = { x: step.x, y: step.y }
      return { action: { type: 'move', to }, note }
    }
    case 'attack': {
      if (state.mustMove) return null
      const weapon = typeof answer.weapon === 'string' && answer.weapon in WEAPON_STATS ? (answer.weapon as WeaponId) : null
      const targetId = typeof answer.target === 'string' ? idOf(answer.target) : undefined
      const target = view.robots.find((r) => r.id === targetId && r.isAlive && r.id !== view.robot.id)
      if (!weapon || !target) return null
      return { action: { type: 'attack', targetId: target.id, weapon }, note }
    }
    case 'shield':
      if ((state.mustMove && !lowHp) || view.unusedShield) return null
      return { action: { type: 'shield' }, note }
    case 'wait':
      if (state.mustMove && !lowHp) return null
      return { action: { type: 'wait' }, note }
    default:
      return null
  }
}

/** A robot brain driven by Junie's code. */
export class JunieBrain implements RobotBrain {
  readonly #behavior: CodeBehavior
  readonly #names: ReadonlyMap<string, string>
  readonly #arenaRows: readonly string[]

  constructor(behavior: CodeBehavior, names: ReadonlyMap<string, string>, arenaRows: readonly string[]) {
    this.#behavior = behavior
    this.#names = names
    this.#arenaRows = arenaRows
  }

  get broken(): boolean {
    return this.#behavior.broken
  }

  decide(view: BrainView) {
    const nameOf = (id: string) => this.#names.get(id) ?? 'Robot'
    const idOf = (name: string) => [...this.#names].find(([, n]) => n.toLowerCase() === name.toLowerCase())?.[0]
    const state = codeState(view, nameOf, this.#arenaRows)
    return actionFromCode(this.#behavior.decide(state), state, view, idOf)
  }

  dispose(): void {
    this.#behavior.dispose()
  }
}
