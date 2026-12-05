import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_STRATEGY, isStrategy, strategyToPrompt, type Strategy } from '../shared/strategy.ts'
import {
  allStrategiesLocked,
  awardQuizReward,
  createMatch,
  DEFAULT_MATCH_RULES,
  lockStrategy,
  playBeat,
  removeFighter,
  startBattle,
  startStrategyPhase,
  toPublicMatch,
  type Match,
} from './match.ts'

const rules = DEFAULT_MATCH_RULES
const names: Record<string, string> = { a: 'Ana', b: 'Bob' }
const nameOf = (id: string) => names[id]
const look = { name: (id: string) => names[id] ?? id, color: () => 0xff318c }
const aggressive: Strategy = {
  playstyle: 'aggressive',
  target: { kind: 'weakest' },
  preferredWeapon: 'laser',
  lowHealth: 'seek-cover',
  positioning: ['dodge'],
  customInstruction: '',
}
const hpOf = (match: Match, id: string) => toPublicMatch(match, 0, look).fighters.find((f) => f.playerId === id)!.hp

/** Plays beats until something other than 'continue' happens. */
function playUntilEvent(match: Match) {
  for (let i = 0; i < 100; i++) {
    const outcome = playBeat(match, rules)
    if (outcome !== 'continue') return outcome
  }
  throw new Error('battle never stopped')
}

describe('match', () => {
  it('starts with a strategy phase and full HP for every robot', () => {
    const match = createMatch(['a', 'b'], 1000, rules)
    assert.equal(match.phase, 'strategy')
    assert.equal(match.phaseEndsAt, 1000 + rules.strategyMs)
    const state = toPublicMatch(match, 1000, look)
    assert.equal(state.frame.robots.length, 2)
    assert.ok(state.fighters.every((f) => f.hp === f.maxHp && f.maxHp === 10))
    assert.ok(state.arenaRows.length > 0)
  })

  it('locks strategies, builds the prompt and knows when everyone is ready', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', aggressive, nameOf)
    assert.equal(allStrategiesLocked(match), false)
    assert.equal(
      match.fighters.get('a')!.prompt,
      'Play aggressively, prioritize the weakest enemy, prefer laser attacks, and retreat to cover when your health is low. Also dodge incoming sniper shots.',
    )
    lockStrategy(match, 'b', { ...DEFAULT_STRATEGY, target: { kind: 'specific', robotId: 'a' } }, nameOf)
    assert.match(match.fighters.get('b')!.prompt!, /prioritize Ana/)
    assert.equal(allStrategiesLocked(match), true)
  })

  it('rejects invalid strategies and changes during battle', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    assert.throws(() => lockStrategy(match, 'a', { ...aggressive, preferredWeapon: 'nuke' }, nameOf), /not valid/)
    assert.throws(() => lockStrategy(match, 'a', { ...aggressive, target: { kind: 'specific', robotId: 'a' } }, nameOf), /not valid/)
    assert.throws(() => lockStrategy(match, 'zz', aggressive, nameOf), /not in this match/)
    startBattle(match, 0, rules, nameOf)
    assert.throws(() => lockStrategy(match, 'a', aggressive, nameOf), /already started/)
  })

  it('feeds the locked strategies to the battle engine', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', { ...aggressive, preferredWeapon: 'sniper' }, nameOf)
    startBattle(match, 0, rules, nameOf)
    assert.equal(match.battle.strategies.get('a')!.preferredWeapon, 'sniper')
    assert.deepEqual(match.fighters.get('b')!.strategy, DEFAULT_STRATEGY)
  })

  it('pauses once for the quiz, then ends the battle phase on a round boundary', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    startBattle(match, 0, rules, nameOf)
    assert.equal(playUntilEvent(match), 'quiz')
    assert.equal(match.beatsThisBattle, rules.quizAfterBeat)
    const next = playUntilEvent(match)
    if (next === 'finished') return // an early knockout is fine too
    assert.equal(next, 'battle-over')
    assert.equal(match.beatsThisBattle % 3, 0)
    startStrategyPhase(match, 0, rules)
    assert.equal(match.round, 2)
    assert.equal(match.phase, 'strategy')
  })

  it('plays the match to a finish with a winner (or draw) and damaged robots', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', aggressive, nameOf)
    lockStrategy(match, 'b', { ...aggressive, preferredWeapon: 'bomb' }, nameOf)
    let outcome
    for (let phase = 0; phase < 20 && outcome !== 'finished'; phase++) {
      startBattle(match, 0, rules, nameOf)
      do outcome = playUntilEvent(match)
      while (outcome === 'quiz')
      if (outcome === 'battle-over') startStrategyPhase(match, 0, rules)
    }
    assert.equal(outcome, 'finished')
    assert.equal(match.phase, 'finished')
    assert.ok(match.result)
    assert.ok(hpOf(match, 'a') < 10 || hpOf(match, 'b') < 10, 'someone took damage')
    assert.ok(match.battle.beat <= rules.beatLimit)
  })

  it('heals the quiz winner once per quiz round, capped at full HP', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    assert.equal(awardQuizReward(match, 'q1', 'a', rules), true)
    assert.equal(awardQuizReward(match, 'q1', 'a', rules), false)
    assert.equal(hpOf(match, 'a'), 10)
    match.battle = { ...match.battle, robots: match.battle.robots.map((r) => (r.id === 'a' ? r.takeDamage(5) : r)) }
    awardQuizReward(match, 'q2', 'a', rules)
    assert.equal(hpOf(match, 'a'), 7)
    assert.deepEqual(match.lastReward, { roundId: 'q2', playerId: 'a', hp: rules.quizRewardHp })
  })

  it('removes a leaving player and retargets anyone who chose them', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', { ...aggressive, target: { kind: 'specific', robotId: 'b' } }, nameOf)
    removeFighter(match, 'b')
    assert.equal(match.battle.robots.length, 1)
    assert.deepEqual(match.fighters.get('a')!.strategy!.target, { kind: 'closest' })
  })

  it('keeps strategies private in the public state', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', aggressive, nameOf)
    const json = JSON.stringify(toPublicMatch(match, 0, look))
    assert.ok(!json.includes('aggressive'))
    assert.ok(!json.includes('prioritize'))
  })
})

describe('strategy validation', () => {
  it('limits positioning and validates targets', () => {
    assert.ok(isStrategy({ ...aggressive, positioning: ['dodge', 'use-cover'] }, []))
    assert.ok(!isStrategy({ ...aggressive, positioning: ['dodge', 'use-cover', 'take-center'] }, []))
    assert.ok(!isStrategy({ ...aggressive, positioning: ['dodge', 'dodge'] }, []))
    assert.ok(!isStrategy({ ...aggressive, target: { kind: 'specific', robotId: 'x' } }, ['b']))
    assert.ok(!isStrategy({ ...aggressive, target: { kind: 'closest', robotId: 'b' } }, ['b']))
    assert.ok(!isStrategy({ ...aggressive, lowHealth: 'panic' }, []))
    assert.ok(!isStrategy(null, []))
  })

  it('builds readable prompts', () => {
    assert.equal(
      strategyToPrompt(DEFAULT_STRATEGY, nameOf),
      'Play a balanced game, prioritize the closest enemy, prefer laser attacks, and hold your position when your health is low.',
    )
  })
})
