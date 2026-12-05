// Match state: strategy phases (players prompt on phones) alternate with battle phases (the battle engine
// plays beats, shown on the host screen). Pure logic with no timers or networking.

import type { BattleFrame } from '../shared/battle.ts'
import type { MatchPhase, PublicMatchState } from '../shared/protocol.ts'
import { copyStrategy, DEFAULT_STRATEGY, isStrategy, strategyToPrompt, type Strategy } from '../shared/strategy.ts'
import { RoomError } from './errors.ts'
import {
  advanceBattle,
  battleResult,
  createBattle,
  healBattleRobot,
  removeBattleRobot,
  startBattleRound,
  updateBattleStrategy,
  type BattleResult,
  type BattleState,
} from './fight/application/battle.ts'
import { Arena } from './fight/domain/Arena.ts'
import { STARTING_HP } from './fight/domain/combatRules.ts'
import { SWITCHYARD } from './fight/maps.ts'

export interface MatchRules {
  /** Prompting window before every battle phase. */
  strategyMs: number
  /** Time between battle beats. */
  beatMs: number
  /** Beats per battle phase (a multiple of 3, the engine's round length). */
  beatsPerBattle: number
  /** The Brain Boost quiz pauses the battle after this many beats (0 = no quiz). */
  quizAfterBeat: number
  /** Rough time a quiz takes (answer window + result), used for the battle countdown. */
  quizPauseMs: number
  /** The match ends after this many beats in total; remaining HP decides the winner. */
  beatLimit: number
  quizRewardHp: number
}

export const DEFAULT_MATCH_RULES: MatchRules = {
  strategyMs: 15_000,
  beatMs: 1_350,
  beatsPerBattle: 6,
  quizAfterBeat: 3,
  quizPauseMs: 10_000,
  beatLimit: 60,
  quizRewardHp: 2,
}

export interface Fighter {
  playerId: string
  /** Latest strategy; kept between rounds so players only tweak it. */
  strategy: Strategy | null
  /** Natural-language prompt built from the strategy (input for Junie). */
  prompt: string | null
  strategyLocked: boolean
}

export interface Match {
  round: number
  phase: MatchPhase
  phaseEndsAt: number
  fighters: Map<string, Fighter>
  arena: Arena
  arenaRows: readonly string[]
  battle: BattleState
  beatsThisBattle: number
  quizHeldThisBattle: boolean
  /** The battle is paused while the Brain Boost quiz runs. */
  pausedForQuiz: boolean
  result: BattleResult | null
  rewardedQuizRounds: Set<string>
  lastReward: PublicMatchState['lastReward']
}

export type BeatOutcome = 'continue' | 'quiz' | 'battle-over' | 'finished'

export function createMatch(playerIds: readonly string[], now: number, rules: MatchRules): Match {
  const arena = new Arena(SWITCHYARD)
  const strategies = new Map(playerIds.map((id) => [id, copyStrategy(DEFAULT_STRATEGY)]))
  return {
    round: 1,
    phase: 'strategy',
    phaseEndsAt: now + rules.strategyMs,
    fighters: new Map(
      playerIds.map((playerId) => [playerId, { playerId, strategy: null, prompt: null, strategyLocked: false }]),
    ),
    arena,
    arenaRows: SWITCHYARD.rows,
    battle: createBattle(arena, playerIds, strategies),
    beatsThisBattle: 0,
    quizHeldThisBattle: false,
    pausedForQuiz: false,
    result: null,
    rewardedQuizRounds: new Set(),
    lastReward: null,
  }
}

export function lockStrategy(
  match: Match,
  playerId: string,
  strategy: unknown,
  playerName: (id: string) => string | undefined,
): void {
  const fighter = match.fighters.get(playerId)
  if (!fighter) throw new RoomError("You're not in this match.")
  if (match.phase !== 'strategy') throw new RoomError('The battle has already started.')
  const opponents = [...match.fighters.keys()].filter((id) => id !== playerId)
  if (!isStrategy(strategy, opponents)) throw new RoomError('That strategy is not valid.')
  fighter.strategy = copyStrategy(strategy)
  fighter.prompt = strategyToPrompt(fighter.strategy, playerName)
  fighter.strategyLocked = true
}

export function allStrategiesLocked(match: Match): boolean {
  return [...match.fighters.values()].every((f) => f.strategyLocked)
}

export function startBattle(match: Match, now: number, rules: MatchRules, playerName: (id: string) => string | undefined): void {
  match.phase = 'battle'
  match.beatsThisBattle = 0
  match.quizHeldThisBattle = false
  match.pausedForQuiz = false
  match.phaseEndsAt = now + rules.beatsPerBattle * rules.beatMs + (rules.quizAfterBeat > 0 ? rules.quizPauseMs : 0)
  for (const fighter of match.fighters.values()) {
    // Players who didn't lock in keep their last strategy, or get a balanced default.
    if (!fighter.strategy) {
      fighter.strategy = copyStrategy(DEFAULT_STRATEGY)
      fighter.prompt = strategyToPrompt(fighter.strategy, playerName)
    }
    match.battle = updateBattleStrategy(match.battle, fighter.playerId, fighter.strategy)
  }
}

/** Plays one beat of the battle and says what should happen next. */
export function playBeat(match: Match, rules: MatchRules): BeatOutcome {
  if (match.phase !== 'battle') return 'continue'
  if (!match.battle.roundPlans) match.battle = startBattleRound(match.battle, rules.beatLimit)
  match.battle = advanceBattle(match.arena, match.battle, rules.beatLimit)
  match.beatsThisBattle += 1

  const result = battleResult(match.battle, rules.beatLimit)
  if (result) {
    match.result = result
    match.phase = 'finished'
    return 'finished'
  }
  if (rules.quizAfterBeat > 0 && !match.quizHeldThisBattle && match.beatsThisBattle >= rules.quizAfterBeat) {
    match.quizHeldThisBattle = true
    return 'quiz'
  }
  // Battle phases end on a round boundary, so the next strategies apply to a fresh round.
  if (match.beatsThisBattle >= rules.beatsPerBattle && !match.battle.roundPlans) return 'battle-over'
  return 'continue'
}

export function startStrategyPhase(match: Match, now: number, rules: MatchRules): void {
  match.round += 1
  match.phase = 'strategy'
  match.phaseEndsAt = now + rules.strategyMs
  match.pausedForQuiz = false
  for (const fighter of match.fighters.values()) fighter.strategyLocked = false
}

/** Gives the quiz winner bonus HP once per quiz round. Returns true if HP was awarded. */
export function awardQuizReward(match: Match, quizRoundId: string, playerId: string, rules: MatchRules): boolean {
  if (!match.fighters.has(playerId) || match.rewardedQuizRounds.has(quizRoundId)) return false
  match.rewardedQuizRounds.add(quizRoundId)
  match.battle = healBattleRobot(match.battle, playerId, rules.quizRewardHp)
  match.lastReward = { roundId: quizRoundId, playerId, hp: rules.quizRewardHp }
  return true
}

export function removeFighter(match: Match, playerId: string): void {
  match.fighters.delete(playerId)
  match.battle = removeBattleRobot(match.battle, playerId)
  // Anyone who targeted the player who left goes back to the closest enemy.
  for (const fighter of match.fighters.values()) {
    if (fighter.strategy?.target.kind === 'specific' && fighter.strategy.target.robotId === playerId) {
      fighter.strategy = { ...fighter.strategy, target: { kind: 'closest' } }
      match.battle = updateBattleStrategy(match.battle, fighter.playerId, fighter.strategy)
    }
  }
}

export interface FighterLook {
  name: (playerId: string) => string
  color: (playerId: string) => number
}

export function battleFrame(match: Match, look: FighterLook): BattleFrame {
  const { battle } = match
  return {
    beat: battle.beat,
    events: battle.events,
    robots: battle.robots.map((robot) => ({
      id: robot.id,
      name: look.name(robot.id),
      color: look.color(robot.id),
      position: robot.position,
      hp: robot.hp,
      maxHp: STARTING_HP,
      aimedAt: robot.aimedAt,
      preferredWeapon:
        battle.roundPlans?.get(robot.id)?.preferredWeapon ?? battle.strategies.get(robot.id)?.preferredWeapon ?? 'laser',
      lastWeapon: battle.lastWeapons.get(robot.id),
    })),
  }
}

export function toPublicMatch(match: Match, now: number, look: FighterLook): PublicMatchState {
  const hpOf = (id: string) => match.battle.robots.find((robot) => robot.id === id)?.hp ?? 0
  return {
    round: match.round,
    phase: match.phase,
    phaseEndsAt: match.phaseEndsAt,
    serverTime: now,
    pausedForQuiz: match.pausedForQuiz,
    lastReward: match.lastReward,
    result: match.result && { winnerId: match.result.winnerId, reason: match.result.reason },
    arenaRows: match.arenaRows,
    frame: battleFrame(match, look),
    fighters: [...match.fighters.values()].map((f) => ({
      playerId: f.playerId,
      hp: hpOf(f.playerId),
      maxHp: STARTING_HP,
      strategyLocked: f.strategyLocked,
    })),
  }
}
