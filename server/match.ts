// Match state: one prompting window (players lock in a strategy on their phones), then the battle engine plays
// beats (shown on the host screen) until one robot is left, pausing every few beats for the Brain Boost quiz.
// Pure logic with no timers or networking.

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
import { pickMap } from './fight/maps.ts'

export interface MatchRules {
  /** The prompting window before the battle. Strategies are final after it. */
  strategyMs: number
  /** Time between battle beats. */
  beatMs: number
  /** The Brain Boost quiz pauses the battle every this many beats (0 = no quiz). */
  quizEveryBeats: number
  /** The match ends after this many beats in total; remaining HP decides the winner. */
  beatLimit: number
  quizRewardHp: number
}

export const DEFAULT_MATCH_RULES: MatchRules = {
  strategyMs: 15_000,
  beatMs: 1_350,
  quizEveryBeats: 6,
  beatLimit: 60,
  quizRewardHp: 2,
}

export interface Fighter {
  playerId: string
  /** The strategy locked in during the prompting window (or the default). */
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
  arenaName: string
  arenaRows: readonly string[]
  battle: BattleState
  /** The battle is paused while the Brain Boost quiz runs. */
  pausedForQuiz: boolean
  result: BattleResult | null
  rewardedQuizRounds: Set<string>
  lastReward: PublicMatchState['lastReward']
}

export type BeatOutcome = 'continue' | 'quiz' | 'finished'

export function createMatch(
  playerIds: readonly string[],
  now: number,
  rules: MatchRules,
  random: () => number = Math.random,
): Match {
  const map = pickMap(playerIds.length, random)
  const arena = new Arena(map)
  const strategies = new Map(playerIds.map((id) => [id, copyStrategy(DEFAULT_STRATEGY)]))
  return {
    round: 1,
    phase: 'strategy',
    phaseEndsAt: now + rules.strategyMs,
    fighters: new Map(
      playerIds.map((playerId) => [playerId, { playerId, strategy: null, prompt: null, strategyLocked: false }]),
    ),
    arena,
    arenaName: map.name,
    arenaRows: map.rows,
    battle: createBattle(arena, playerIds, strategies),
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
  if (fighter.strategyLocked) throw new RoomError('Your strategy is already locked in.')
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
  match.pausedForQuiz = false
  // The battle has no fixed end time (it ends on a knockout); this is the latest it can end, ignoring quiz pauses.
  match.phaseEndsAt = now + rules.beatLimit * rules.beatMs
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

  const result = battleResult(match.battle, rules.beatLimit)
  if (result) {
    match.result = result
    match.phase = 'finished'
    return 'finished'
  }
  if (rules.quizEveryBeats > 0 && match.battle.beat % rules.quizEveryBeats === 0) return 'quiz'
  return 'continue'
}

/** Players whose robot is still standing. Knocked-out players can't answer quizzes. */
export function livingFighterIds(match: Match): string[] {
  return match.battle.robots.filter((robot) => robot.isAlive && match.fighters.has(robot.id)).map((robot) => robot.id)
}

/** Gives the quiz winner bonus HP once per quiz round. Returns true if HP was awarded. */
export function awardQuizReward(match: Match, quizRoundId: string, playerId: string, rules: MatchRules): boolean {
  if (!livingFighterIds(match).includes(playerId) || match.rewardedQuizRounds.has(quizRoundId)) return false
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
    arenaName: match.arenaName,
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
