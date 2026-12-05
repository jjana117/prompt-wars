// Match state: strategy/battle phases, HP and stored strategies. Pure logic with no timers or networking.
// TODO(game-logic): the battle engine (Junie plans, movement, damage) plugs in at the battle phase.

import type { MatchPhase, PublicMatchState } from '../shared/protocol.ts'
import { DEFAULT_STRATEGY, isStrategy, strategyToPrompt, type Strategy } from '../shared/strategy.ts'
import { RoomError } from './errors.ts'

export interface MatchRules {
  maxHp: number
  quizRewardHp: number
  strategyMs: number
  battleMs: number
}

export const DEFAULT_MATCH_RULES: MatchRules = {
  maxHp: 10,
  quizRewardHp: 2,
  strategyMs: 45_000,
  // Long enough for one Brain Boost quiz (20 s in, 7 s to answer, 3 s result).
  battleMs: 35_000,
}

export interface Fighter {
  playerId: string
  hp: number
  maxHp: number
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
  rewardedQuizRounds: Set<string>
  lastReward: PublicMatchState['lastReward']
}

export function createMatch(playerIds: readonly string[], now: number, rules: MatchRules): Match {
  return {
    round: 1,
    phase: 'strategy',
    phaseEndsAt: now + rules.strategyMs,
    fighters: new Map(
      playerIds.map((playerId) => [
        playerId,
        { playerId, hp: rules.maxHp, maxHp: rules.maxHp, strategy: null, prompt: null, strategyLocked: false },
      ]),
    ),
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
  fighter.strategy = structuredClone(strategy)
  fighter.prompt = strategyToPrompt(fighter.strategy, playerName)
  fighter.strategyLocked = true
}

export function allStrategiesLocked(match: Match): boolean {
  return [...match.fighters.values()].every((f) => f.strategyLocked)
}

export function startBattle(match: Match, now: number, rules: MatchRules, playerName: (id: string) => string | undefined): void {
  match.phase = 'battle'
  match.phaseEndsAt = now + rules.battleMs
  for (const fighter of match.fighters.values()) {
    // Players who didn't lock in keep their last strategy, or get a balanced default.
    if (!fighter.strategy) {
      fighter.strategy = structuredClone(DEFAULT_STRATEGY)
      fighter.prompt = strategyToPrompt(fighter.strategy, playerName)
    }
  }
}

export function startStrategyPhase(match: Match, now: number, rules: MatchRules): void {
  match.round += 1
  match.phase = 'strategy'
  match.phaseEndsAt = now + rules.strategyMs
  for (const fighter of match.fighters.values()) fighter.strategyLocked = false
}

/** Gives the quiz winner bonus HP once per quiz round. Returns true if HP was awarded. */
export function awardQuizReward(match: Match, quizRoundId: string, playerId: string, rules: MatchRules): boolean {
  const fighter = match.fighters.get(playerId)
  if (!fighter || match.rewardedQuizRounds.has(quizRoundId)) return false
  match.rewardedQuizRounds.add(quizRoundId)
  fighter.hp = Math.min(fighter.maxHp, fighter.hp + rules.quizRewardHp)
  match.lastReward = { roundId: quizRoundId, playerId, hp: rules.quizRewardHp }
  return true
}

export function removeFighter(match: Match, playerId: string): void {
  match.fighters.delete(playerId)
}

export function toPublicMatch(match: Match, now: number): PublicMatchState {
  return {
    round: match.round,
    phase: match.phase,
    phaseEndsAt: match.phaseEndsAt,
    serverTime: now,
    lastReward: match.lastReward,
    fighters: [...match.fighters.values()].map((f) => ({
      playerId: f.playerId,
      hp: f.hp,
      maxHp: f.maxHp,
      strategyLocked: f.strategyLocked,
    })),
  }
}
