// The robot brain Junie writes: a small state machine as JSON data (no code). Each state says whom to target,
// which weapons to prefer, how to move, when to raise the shield, and when to switch to another state.
// validateBrain() checks everything and explains each mistake, so the errors can go back to Junie for a repair.

import { WEAPON_STATS, type WeaponId } from '../domain/combatRules.ts'

export const MIN_STATES = 2
export const MAX_STATES = 8
export const MAX_SWITCHES = 4

export const MOVE_GOALS = ['chase', 'keep-range', 'hold', 'retreat', 'cover', 'center'] as const
export const SHIELD_RULES = ['never', 'when-hurt', 'when-seen'] as const
export const TARGET_KINDS = ['closest', 'weakest', 'strongest', 'last-attacker'] as const

export type MoveGoal = (typeof MOVE_GOALS)[number]
export type ShieldRule = (typeof SHIELD_RULES)[number]
export type BrainTarget = { kind: (typeof TARGET_KINDS)[number] } | { kind: 'specific'; robotId: string }

/** All given conditions must hold. HP is 0-10, distances are tile steps, beats start at 1. */
export interface BrainCondition {
  myHpAtMost?: number
  myHpAbove?: number
  /** The nearest enemy is at most this many tiles away. */
  enemyWithin?: number
  enemyFartherThan?: number
  /** The state's target has at most this much HP. */
  targetHpAtMost?: number
  targetWithin?: number
  targetFartherThan?: number
  /** No enemy can see me. */
  inCover?: boolean
  /** I can see the state's target. */
  targetInSight?: boolean
  /** At most this many enemies are still standing. */
  enemiesAtMost?: number
  /** I have less HP than the state's target. */
  weakerThanTarget?: boolean
  /** I took damage in the last beat. */
  hitLastBeat?: boolean
  fromBeat?: number
  beforeBeat?: number
}

export interface BrainSwitch {
  to: string
  when: BrainCondition
}

export interface BrainState {
  name: string
  /** At most 6 words shown on the screens while the robot is in this state. */
  say: string
  target: BrainTarget
  /** Preferred weapons, in order. */
  weapons: WeaponId[]
  move: MoveGoal
  /** For "keep-range": the distance to keep from the target. */
  range: number
  shield: ShieldRule
  switches: BrainSwitch[]
}

export interface Brain {
  start: string
  states: BrainState[]
}

/** Allowed condition keys and their value range. */
export const CONDITION_LIMITS: Record<keyof BrainCondition, [number, number] | 'boolean'> = {
  myHpAtMost: [0, 10],
  myHpAbove: [0, 10],
  enemyWithin: [0, 20],
  enemyFartherThan: [0, 20],
  targetHpAtMost: [0, 10],
  targetWithin: [0, 20],
  targetFartherThan: [0, 20],
  inCover: 'boolean',
  targetInSight: 'boolean',
  enemiesAtMost: [0, 5],
  weakerThanTarget: 'boolean',
  hitLastBeat: 'boolean',
  fromBeat: [1, 60],
  beforeBeat: [1, 60],
}

const WEAPONS = Object.keys(WEAPON_STATS) as WeaponId[]
const quoted = (values: readonly string[]) => values.map((v) => `"${v}"`).join(', ')

export type BrainCheck = { ok: true; brain: Brain } | { ok: false; errors: string[] }

/**
 * Validates a brain from Junie. Returns the brain in a clean form, or every problem found (each message says
 * what is wrong and how to fix it). `opponents` are the enemy robots a state may target by name.
 */
export function validateBrain(value: unknown, opponents: readonly { id: string; name: string }[]): BrainCheck {
  const errors: string[] = []
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, errors: ['The brain must be a JSON object with "start" and "states".'] }
  }
  const raw = value as Record<string, unknown>
  if (!Array.isArray(raw.states)) return { ok: false, errors: ['"states" must be a list of states.'] }
  if (raw.states.length < MIN_STATES || raw.states.length > MAX_STATES) {
    errors.push(`"states" must have ${MIN_STATES} to ${MAX_STATES} states (it has ${raw.states.length}).`)
  }

  const names = raw.states.map((s) => (typeof s === 'object' && s !== null ? (s as Record<string, unknown>).name : undefined))
  const nameSet = new Set<string>()
  for (const [i, name] of names.entries()) {
    if (typeof name !== 'string' || !name.trim() || name.length > 24) {
      errors.push(`State #${i + 1}: "name" must be a text of 1-24 characters.`)
    } else if (nameSet.has(name)) {
      errors.push(`State name "${name}" is used twice; every state needs its own name.`)
    } else {
      nameSet.add(name)
    }
  }
  if (typeof raw.start !== 'string' || !nameSet.has(raw.start)) {
    errors.push(`"start" must be the name of one of the states (${quoted([...nameSet])}).`)
  }

  const states: BrainState[] = []
  for (const [i, entry] of raw.states.entries()) {
    if (typeof entry !== 'object' || entry === null) {
      errors.push(`State #${i + 1} must be an object.`)
      continue
    }
    const s = entry as Record<string, unknown>
    const label = typeof s.name === 'string' ? `State "${s.name}"` : `State #${i + 1}`

    let target: BrainTarget | null = null
    if ((TARGET_KINDS as readonly unknown[]).includes(s.target)) target = { kind: s.target as (typeof TARGET_KINDS)[number] }
    else {
      const named = typeof s.target === 'string' ? opponents.find((o) => o.name.toLowerCase() === (s.target as string).toLowerCase()) : undefined
      if (named) target = { kind: 'specific', robotId: named.id }
      else errors.push(`${label}: "target" must be one of ${quoted([...TARGET_KINDS])} or an opponent's name (${quoted(opponents.map((o) => o.name))}).`)
    }

    const weapons = Array.isArray(s.weapons) ? (s.weapons as unknown[]) : []
    const validWeapons = weapons.filter((w): w is WeaponId => WEAPONS.includes(w as WeaponId))
    if (weapons.length < 1 || weapons.length > 3 || validWeapons.length !== weapons.length || new Set(weapons).size !== weapons.length) {
      errors.push(`${label}: "weapons" must list 1-3 different weapons from ${quoted(WEAPONS)}, most preferred first.`)
    }

    if (!(MOVE_GOALS as readonly unknown[]).includes(s.move)) errors.push(`${label}: "move" must be one of ${quoted(MOVE_GOALS)}.`)
    const range = s.range ?? 3
    if (s.move === 'keep-range' && (typeof range !== 'number' || !Number.isInteger(range) || range < 1 || range > 6)) {
      errors.push(`${label}: with "move": "keep-range", "range" must be a whole number from 1 to 6.`)
    }
    const shield = s.shield ?? 'never'
    if (!(SHIELD_RULES as readonly unknown[]).includes(shield)) errors.push(`${label}: "shield" must be one of ${quoted(SHIELD_RULES)}.`)

    const switchList = s.switch ?? []
    const switches: BrainSwitch[] = []
    if (!Array.isArray(switchList) || switchList.length > MAX_SWITCHES) {
      errors.push(`${label}: "switch" must be a list of at most ${MAX_SWITCHES} rules.`)
    } else {
      for (const [j, rule] of switchList.entries()) {
        const r = (typeof rule === 'object' && rule !== null ? rule : {}) as Record<string, unknown>
        const where = `${label}, switch #${j + 1}`
        if (typeof r.to !== 'string' || !nameSet.has(r.to)) errors.push(`${where}: "to" must be the name of another state.`)
        else if (r.to === s.name) errors.push(`${where}: a state can't switch to itself.`)
        const when = (r.when ?? {}) as Record<string, unknown>
        if (typeof when !== 'object' || when === null || Array.isArray(when) || Object.keys(when).length === 0) {
          errors.push(`${where}: "when" must be an object with at least one condition.`)
          continue
        }
        const condition: BrainCondition = {}
        for (const [key, val] of Object.entries(when)) {
          const limit = CONDITION_LIMITS[key as keyof BrainCondition]
          if (!limit) {
            errors.push(`${where}: unknown condition "${key}"; use only ${quoted(Object.keys(CONDITION_LIMITS))}.`)
          } else if (limit === 'boolean') {
            if (typeof val !== 'boolean') errors.push(`${where}: "${key}" must be true or false.`)
            else (condition as Record<string, boolean>)[key] = val
          } else if (typeof val !== 'number' || !Number.isInteger(val) || val < limit[0] || val > limit[1]) {
            errors.push(`${where}: "${key}" must be a whole number from ${limit[0]} to ${limit[1]}.`)
          } else {
            (condition as Record<string, number>)[key] = val
          }
        }
        if (typeof r.to === 'string') switches.push({ to: r.to, when: condition })
      }
    }

    const say = typeof s.say === 'string' && s.say.trim() ? s.say : String(s.name ?? '')
    states.push({
      name: String(s.name ?? ''),
      say: say.replace(/[\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40),
      target: target ?? { kind: 'closest' },
      weapons: validWeapons,
      move: (MOVE_GOALS as readonly unknown[]).includes(s.move) ? (s.move as MoveGoal) : 'hold',
      range: typeof range === 'number' ? range : 3,
      shield: (SHIELD_RULES as readonly unknown[]).includes(shield) ? (shield as ShieldRule) : 'never',
      switches,
    })
  }

  // Every state must be reachable from the start state, or it's dead weight.
  if (errors.length === 0) {
    const reached = new Set([raw.start as string])
    const queue = [raw.start as string]
    while (queue.length) {
      const name = queue.shift()
      const state = states.find((s) => s.name === name)
      for (const { to } of state?.switches ?? []) {
        if (reached.has(to)) continue
        reached.add(to)
        queue.push(to)
      }
    }
    const unreachable = states.filter((s) => !reached.has(s.name)).map((s) => s.name)
    if (unreachable.length) errors.push(`These states can never be reached from "start": ${quoted(unreachable)}. Add a switch to them or remove them.`)
  }

  return errors.length ? { ok: false, errors } : { ok: true, brain: { start: raw.start as string, states } }
}
