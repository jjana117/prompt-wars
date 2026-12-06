// Bot-vs-bot battles on the real engine, used by the map preview page (src/mapsPreview.tsx) and for balance checks.
import { advanceBattle, battleResult, createBattle, healBattleRobot, startBattleRound, type BattleState } from '../server/fight/application/battle.ts'
import { Arena } from '../server/fight/domain/Arena.ts'
import { STARTING_HP } from '../server/fight/domain/combatRules.ts'
import type { BattleMap } from '../server/fight/maps.ts'
import { DEFAULT_MATCH_RULES } from '../server/match.ts'
import type { BattleFrame } from '../shared/battle.ts'
import { LOW_HEALTH, PLAYSTYLES, POSITIONING, strategyToPrompt, TARGETS, WEAPONS, type Strategy } from '../shared/strategy.ts'

export const RULES = DEFAULT_MATCH_RULES
/** Longest a Brain Boost break can take: the answer window plus showing the result. */
export const QUIZ_BREAK_MS = 7_000 + 3_000

const pick = <T>(items: readonly T[], random: () => number) => items[Math.floor(random() * items.length)]

export function randomStrategy(opponents: readonly string[], random: () => number): Strategy {
  const kind = pick(TARGETS, random).id
  const positioning = [...POSITIONING].sort(() => random() - 0.5).slice(0, Math.floor(random() * 3)).map((p) => p.id)
  return {
    playstyle: pick(PLAYSTYLES, random).id,
    target: kind === 'specific' ? { kind, robotId: pick(opponents, random) } : { kind },
    preferredWeapon: pick(WEAPONS, random).id,
    lowHealth: pick(LOW_HEALTH, random).id,
    positioning,
    customInstruction: '',
  }
}

export interface Simulation {
  readonly arena: Arena
  readonly ids: readonly string[]
  readonly strategies: ReadonlyMap<string, Strategy>
  readonly prompts: ReadonlyMap<string, string>
  battle: BattleState
  quizzes: number
}

export function startSimulation(map: BattleMap, players: number, random: () => number = Math.random): Simulation {
  const spawns = [...map.spawns[players]!].sort(() => random() - 0.5)
  const arena = new Arena({ rows: map.rows, spawnPositions: spawns })
  const ids = Array.from({ length: players }, (_, i) => `P${i + 1}`)
  const strategies = new Map(ids.map((id) => [id, randomStrategy(ids.filter((other) => other !== id), random)]))
  const prompts = new Map(ids.map((id) => [id, strategyToPrompt(strategies.get(id)!, (other) => other)]))
  return { arena, ids, strategies, prompts, battle: createBattle(arena, ids, strategies), quizzes: 0 }
}

/** Plays one beat. Every few beats a random living robot "wins the quiz" and heals, like in the real game. */
export function stepSimulation(sim: Simulation, random: () => number = Math.random) {
  if (!sim.battle.roundPlans) sim.battle = startBattleRound(sim.battle, RULES.beatLimit)
  sim.battle = advanceBattle(sim.arena, sim.battle, RULES.beatLimit)
  const result = battleResult(sim.battle, RULES.beatLimit)
  if (!result && sim.battle.beat % RULES.quizEveryBeats === 0) {
    sim.quizzes++
    const living = sim.battle.robots.filter((robot) => robot.isAlive)
    if (random() < 0.8) sim.battle = healBattleRobot(sim.battle, pick(living, random).id, RULES.quizRewardHp)
  }
  return result
}

/** Real-world length: prompting window, every beat, and the quiz breaks. */
export function gameSeconds(sim: Simulation) {
  return (RULES.strategyMs + sim.battle.beat * RULES.beatMs + sim.quizzes * QUIZ_BREAK_MS) / 1000
}

export function simulationFrame(sim: Simulation, colors: readonly number[], portraits?: readonly string[]): BattleFrame {
  const { battle } = sim
  return {
    beat: battle.beat,
    events: battle.events,
    robots: battle.robots.map((robot) => {
      const index = sim.ids.indexOf(robot.id)
      return {
        id: robot.id,
        name: robot.id,
        color: colors[index],
        position: robot.position,
        hp: robot.hp,
        maxHp: STARTING_HP,
        aimedAt: robot.aimedAt,
        preferredWeapon: battle.roundPlans?.get(robot.id)?.preferredWeapon ?? sim.strategies.get(robot.id)!.preferredWeapon,
        lastWeapon: battle.lastWeapons.get(robot.id),
        portrait: portraits?.[index],
      }
    }),
  }
}
