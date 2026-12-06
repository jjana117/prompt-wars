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
  setBattleBrain,
  startBattleRound,
  updateBattleStrategy,
  type BattleResult,
  type BattleState,
} from './fight/application/battle.ts'
import { Arena } from './fight/domain/Arena.ts'
import { STARTING_HP } from './fight/domain/combatRules.ts'
import { pickMap } from './fight/maps.ts'
import type { JunieOutcome } from './fight/adapters/JuniePlanner.ts'
import { checkOrders } from '../shared/ordersPolicy.ts'

export interface MatchRules {
  /**
   * The longest the prompting window can last. It ends early once everyone has locked in; at the end, whatever
   * each player has selected is locked in for them.
   */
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
  strategyMs: 180_000,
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
  /** Who plans this robot: Junie (from the prompt), the local rules, or Junie is still thinking. */
  planner: PlannerStatus
  /** Junie's one-sentence explanation of its plan. */
  planReason: string | null
  /** Short descriptions of Junie's rules for this robot. */
  planRules: string[]
  /** The brain (state machine, as readable JSON) Junie designed for this robot. */
  planBrain: string | null
  /** Why Junie rejected the player's orders (the code then follows the blocks alone). */
  ordersRejected: string | null
  /** The sandbox running that code; disposed when the match ends or the player leaves. */
  brain: { dispose(): void } | null
  /** What the player has selected so far (synced from the phone), locked in automatically when time runs out. */
  draft: Strategy | null
}

export type PlannerStatus = 'local' | 'junie-pending' | 'junie' | 'rejected'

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
  /** The prompting window is over, but the battle waits a little longer for Junie's plans. */
  waitingForJunie: boolean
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
      playerIds.map((playerId) => [
        playerId,
        { playerId, strategy: null, prompt: null, strategyLocked: false, planner: 'local', planReason: null, planRules: [], planBrain: null, ordersRejected: null, brain: null, draft: null },
      ]),
    ),
    arena,
    arenaName: map.name,
    arenaRows: map.rows,
    battle: createBattle(arena, playerIds, strategies),
    pausedForQuiz: false,
    waitingForJunie: false,
    result: null,
    rewardedQuizRounds: new Set(),
    lastReward: null,
  }
}

function opponentsOf(match: Match, playerId: string): string[] {
  return [...match.fighters.keys()].filter((id) => id !== playerId)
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
  if (!isStrategy(strategy, opponentsOf(match, playerId))) throw new RoomError('That strategy is not valid.')
  const orders = checkOrders(strategy.customInstruction)
  if (!orders.ok) throw new RoomError(orders.reason)
  fighter.strategy = copyStrategy(strategy)
  fighter.prompt = strategyToPrompt(fighter.strategy, playerName)
  fighter.strategyLocked = true
}

/** Remembers what the player has selected so far. Invalid drafts are ignored. */
export function saveDraft(match: Match, playerId: string, strategy: unknown): void {
  const fighter = match.fighters.get(playerId)
  if (!fighter || fighter.strategyLocked || match.phase !== 'strategy') return
  if (isStrategy(strategy, opponentsOf(match, playerId))) fighter.draft = copyStrategy(strategy)
}

/**
 * Time's up: locks in each remaining player's current selection (or the balanced default if they never picked
 * anything), so every robot gets Junie-written code. Returns who was locked in.
 */
export function lockDrafts(match: Match, playerName: (id: string) => string | undefined): string[] {
  const locked: string[] = []
  for (const fighter of match.fighters.values()) {
    if (fighter.strategyLocked) continue
    const picked = fighter.draft ?? copyStrategy(DEFAULT_STRATEGY)
    // Orders that don't pass the policy are dropped; Junie then writes code from the blocks alone.
    const draft = checkOrders(picked.customInstruction).ok ? picked : { ...picked, customInstruction: '' }
    lockStrategy(match, fighter.playerId, draft, playerName)
    locked.push(fighter.playerId)
  }
  return locked
}

/** Every locked-in robot gets Junie-written code: from the player's orders, or from their blocks alone. */
export function wantsJunie(fighter: Fighter): boolean {
  return Boolean(fighter.strategyLocked && fighter.strategy)
}

export function allStrategiesLocked(match: Match): boolean {
  return [...match.fighters.values()].every((f) => f.strategyLocked)
}

/** Some robot is still waiting for Junie's plan. */
export function plansPending(match: Match): boolean {
  return [...match.fighters.values()].some((f) => f.planner === 'junie-pending')
}

/** Ready to fight: everyone locked in and Junie has answered for everyone it was asked about. */
export function readyForBattle(match: Match): boolean {
  return allStrategiesLocked(match) && !plansPending(match)
}

export function markPlanPending(match: Match, playerId: string): void {
  const fighter = match.fighters.get(playerId)
  if (fighter) fighter.planner = 'junie-pending'
}

/**
 * Stores Junie's outcome: the robot is then driven by Junie's code, or (if Junie rejected the orders or failed)
 * follows the blocks with the regular tactics.
 */
export function applyJuniePlan(match: Match, playerId: string, outcome: JunieOutcome | null): void {
  const fighter = match.fighters.get(playerId)
  if (!fighter || fighter.planner !== 'junie-pending') {
    // Too late (the battle already started) or the player left: the brain isn't needed.
    if (outcome?.kind === 'brain') outcome.brain.dispose()
    return
  }
  if (outcome?.kind === 'brain') {
    fighter.planner = 'junie'
    fighter.planReason = outcome.summary || null
    fighter.planBrain = outcome.source
    // The brain's states, shown as a list with the current one highlighted.
    fighter.planRules = outcome.brain.brain.states.map((s) => s.name)
    fighter.ordersRejected = outcome.ordersRejected ?? null
    fighter.brain = outcome.brain
    match.battle = setBattleBrain(match.battle, playerId, outcome.brain)
  } else if (outcome?.kind === 'rejected') {
    fighter.planner = 'rejected'
    fighter.planReason = outcome.reason
  } else {
    fighter.planner = 'local'
  }
}

/** Releases every robot's brain (call when the match ends or the room closes). */
export function disposeBrains(match: Match): void {
  for (const fighter of match.fighters.values()) {
    fighter.brain?.dispose()
    fighter.brain = null
  }
}

export function startBattle(match: Match, now: number, rules: MatchRules, playerName: (id: string) => string | undefined): void {
  match.phase = 'battle'
  match.pausedForQuiz = false
  match.waitingForJunie = false
  // Junie didn't answer in time: those robots use the local rules.
  for (const fighter of match.fighters.values()) if (fighter.planner === 'junie-pending') fighter.planner = 'local'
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
  match.fighters.get(playerId)?.brain?.dispose()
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
      preferredWeapon:
        battle.roundPlans?.get(robot.id)?.preferredWeapon ?? battle.strategies.get(robot.id)?.preferredWeapon ?? 'slingshot',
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
    waitingForJunie: match.waitingForJunie,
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
      planner: f.planner,
      // Junie's explanation reveals the strategy, so it's only shared once the battle has started.
      // Junie's summary reveals the strategy, so it's only shared once the battle has started. A rejection
      // reason reveals nothing and the player needs it right away.
      planReason: match.phase === 'strategy' && f.planner !== 'rejected' ? null : f.planReason,
      planBrain: match.phase === 'strategy' ? null : f.planBrain,
      ordersRejected: f.ordersRejected,
      codeNote: match.battle.brainNotes?.get(f.playerId) ?? null,
      planRules: match.phase === 'strategy' ? [] : f.planRules,
      // The rule that decided this robot's last action, if any.
      activeRule: match.battle.brainStates?.get(f.playerId) ?? match.battle.ruleHits?.get(f.playerId) ?? null,
    })),
  }
}
