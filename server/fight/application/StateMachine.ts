// Runs a robot brain (a state machine written by Junie) every beat: first it checks whether the robot should switch
// state, then it picks a legal action for the current state. Pure game logic: no code from Junie is ever run.

import type { Arena } from '../domain/Arena.ts'
import type { Robot } from '../domain/Robot.ts'
import { weaponCanReach } from '../domain/combatRules.ts'
import type { CombatAction, CombatEvent, Position } from '../domain/combatTypes.ts'
import { tileDistance, tileKey } from '../domain/grid.ts'
import type { BrainView, RobotBrain } from './battle.ts'
import type { Brain, BrainCondition, BrainState, BrainTarget } from './brainFormat.ts'
import { LOW_HEALTH_HP } from './strategy.ts'

/** A robot stays in a state for at least this many beats before it may switch again (stops flip-flopping). */
export const MIN_BEATS_IN_STATE = 2
/** "when-hurt" shields at this HP or less. */
const HURT_HP = 4

export interface BrainThought {
  action: CombatAction | null
  note: string | null
  /** Index of the state the robot is in. */
  state: number
}

export class StateMachineBrain implements RobotBrain {
  readonly brain: Brain
  #state: number
  #beatsInState = 0
  #lastAttacker: string | null = null

  constructor(brain: Brain) {
    this.brain = brain
    this.#state = Math.max(0, brain.states.findIndex((s) => s.name === brain.start))
  }

  get stateIndex(): number {
    return this.#state
  }

  decide(view: BrainView): BrainThought {
    const me = view.robot
    const enemies = view.robots.filter((r) => r.isAlive && r.id !== me.id)
    const hitLastBeat = wasHit(view.events, me.id)
    this.#lastAttacker = lastAttacker(view.events, me.id) ?? this.#lastAttacker

    // 1. Switch state (at most once per beat, and only after the minimum time in the current state).
    if (this.#beatsInState >= MIN_BEATS_IN_STATE && enemies.length > 0) {
      const current = this.brain.states[this.#state]
      const target = this.#pickTarget(current.target, me, enemies)
      const next = current.switches.find((s) => conditionHolds(s.when, view, me, enemies, target, hitLastBeat))
      const index = next ? this.brain.states.findIndex((s) => s.name === next.to) : -1
      if (index >= 0) {
        this.#state = index
        this.#beatsInState = 0
      }
    }
    this.#beatsInState++

    // 2. Act according to the current state.
    const state = this.brain.states[this.#state]
    const action = enemies.length > 0 ? this.#act(state, view, me, enemies) : null
    return { action, note: state.say || state.name, state: this.#state }
  }

  dispose(): void {}

  #pickTarget(choice: BrainTarget, me: Robot, enemies: readonly Robot[]): Robot {
    const distance = (r: Robot) => tileDistance(me.position, r.position)
    const byDistance = (a: Robot, b: Robot) => distance(a) - distance(b)
    const preferred =
      choice.kind === 'specific'
        ? enemies.find((e) => e.id === choice.robotId)
        : choice.kind === 'last-attacker'
          ? enemies.find((e) => e.id === this.#lastAttacker)
          : undefined
    if (preferred) return preferred
    const sorted = [...enemies].sort((a, b) =>
      choice.kind === 'weakest' ? a.hp - b.hp || byDistance(a, b) : choice.kind === 'strongest' ? b.hp - a.hp || byDistance(a, b) : byDistance(a, b),
    )
    return sorted[0]
  }

  #act(state: BrainState, view: BrainView, me: Robot, enemies: readonly Robot[]): CombatAction | null {
    const { arena } = view
    const target = this.#pickTarget(state.target, me, enemies)
    const lowHp = me.hp <= LOW_HEALTH_HP
    // Same movement limits as every robot: when it must move, only a move counts (low-HP robots may still shield).
    const mayStand = !view.mustMove || lowHp

    const seen = enemies.some((e) => arena.hasLineOfSight(e.position, me.position))
    const wantsShield = state.shield === 'when-hurt' ? me.hp <= HURT_HP : state.shield === 'when-seen' ? seen : false
    if (wantsShield && mayStand && !view.unusedShield) return { type: 'shield' }

    if (!view.mustMove) {
      const weapon = state.weapons.find((w) => weaponCanReach(arena, w, me.position, target.position))
      if (weapon) return { type: 'attack', targetId: target.id, weapon }
    }

    if (state.move === 'hold' && !view.mustMove) return { type: 'wait' }
    const to = this.#step(state, arena, me, enemies, target, view.robots, view.mustMove)
    if (to) return { type: 'move', to }
    return mayStand ? { type: 'wait' } : null
  }

  /** The best step toward the state's movement goal, or null if staying is best (and the robot may stay). */
  #step(
    state: BrainState,
    arena: Arena,
    me: Robot,
    enemies: readonly Robot[],
    target: Robot,
    robots: readonly Robot[],
    mustMove: boolean,
  ): Position | null {
    const occupied = new Set(robots.filter((r) => r.isAlive && r.id !== me.id).map((r) => tileKey(r.position)))
    const steps = arena.getWalkableNeighbors(me.position).filter((t) => !occupied.has(tileKey(t)))
    if (steps.length === 0) return null
    const nearest = (p: Position) => Math.min(...enemies.map((e) => tileDistance(p, e.position)))
    const exposure = (p: Position) => enemies.filter((e) => arena.hasLineOfSight(e.position, p)).length
    const center = { x: (arena.width - 1) / 2, y: (arena.height - 1) / 2 }
    const score = (p: Position): number => {
      switch (state.move) {
        case 'chase':
          return tileDistance(p, target.position)
        case 'keep-range':
          return Math.abs(tileDistance(p, target.position) - state.range) * 10 + exposure(p)
        case 'retreat':
          return -nearest(p) * 10 + exposure(p)
        case 'cover':
          return exposure(p) * 100 - nearest(p)
        case 'center':
          return Math.abs(p.x - center.x) + Math.abs(p.y - center.y)
        case 'hold':
          return exposure(p) * 100 - nearest(p) // only used when the robot must move
      }
    }
    const best = [...steps].sort((a, b) => score(a) - score(b))[0]
    // When the robot must move it takes the best step; otherwise it only moves if that's an improvement.
    if (mustMove) return best
    return score(best) < score(me.position) ? best : null
  }
}

function conditionHolds(
  when: BrainCondition,
  view: BrainView,
  me: Robot,
  enemies: readonly Robot[],
  target: Robot,
  hitLastBeat: boolean,
): boolean {
  const { arena } = view
  const beat = view.beat + 1
  const nearest = Math.min(...enemies.map((e) => tileDistance(me.position, e.position)))
  const targetDistance = tileDistance(me.position, target.position)
  const seen = () => enemies.some((e) => arena.hasLineOfSight(e.position, me.position))
  return (
    (when.myHpAtMost === undefined || me.hp <= when.myHpAtMost) &&
    (when.myHpAbove === undefined || me.hp > when.myHpAbove) &&
    (when.enemyWithin === undefined || nearest <= when.enemyWithin) &&
    (when.enemyFartherThan === undefined || nearest > when.enemyFartherThan) &&
    (when.targetHpAtMost === undefined || target.hp <= when.targetHpAtMost) &&
    (when.targetWithin === undefined || targetDistance <= when.targetWithin) &&
    (when.targetFartherThan === undefined || targetDistance > when.targetFartherThan) &&
    (when.inCover === undefined || !seen() === when.inCover) &&
    (when.targetInSight === undefined || arena.hasLineOfSight(me.position, target.position) === when.targetInSight) &&
    (when.enemiesAtMost === undefined || enemies.length <= when.enemiesAtMost) &&
    (when.weakerThanTarget === undefined || me.hp < target.hp === when.weakerThanTarget) &&
    (when.hitLastBeat === undefined || hitLastBeat === when.hitLastBeat) &&
    (when.fromBeat === undefined || beat >= when.fromBeat) &&
    (when.beforeBeat === undefined || beat < when.beforeBeat)
  )
}

function wasHit(events: readonly CombatEvent[], robotId: string): boolean {
  return events.some((e) => e.type === 'damaged' && e.robotId === robotId && e.amount > 0)
}

function lastAttacker(events: readonly CombatEvent[], robotId: string): string | null {
  const hit = [...events].reverse().find((e) => e.type === 'attack' && e.targetId === robotId && e.outcome === 'hit')
  return hit?.type === 'attack' ? hit.robotId : null
}
