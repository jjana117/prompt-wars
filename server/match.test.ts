import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_STRATEGY, isStrategy, strategyToPrompt, type Strategy } from '../shared/strategy.ts'
import {
  allStrategiesLocked,
  awardQuizReward,
  createMatch,
  DEFAULT_MATCH_RULES,
  lockStrategy,
  startBattle,
  startStrategyPhase,
  toPublicMatch,
} from './match.ts'

const rules = DEFAULT_MATCH_RULES
const names: Record<string, string> = { a: 'Ana', b: 'Bob' }
const nameOf = (id: string) => names[id]
const aggressive: Strategy = {
  playstyle: 'aggressive',
  target: 'weakest',
  targetPlayerId: null,
  weapon: 'laser',
  modifiers: ['retreat-low-hp'],
}

describe('match', () => {
  it('starts in the strategy phase with full HP', () => {
    const match = createMatch(['a', 'b'], 1000, rules)
    assert.equal(match.phase, 'strategy')
    assert.equal(match.phaseEndsAt, 1000 + rules.strategyMs)
    assert.ok([...match.fighters.values()].every((f) => f.hp === rules.maxHp))
  })

  it('locks strategies, builds the prompt and knows when everyone is ready', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', aggressive, nameOf)
    assert.equal(allStrategiesLocked(match), false)
    assert.equal(
      match.fighters.get('a')!.prompt,
      'Play aggressively, prioritize the weakest enemy, prefer laser attacks, but retreat when your health is low.',
    )
    lockStrategy(match, 'b', { ...DEFAULT_STRATEGY, target: 'player', targetPlayerId: 'a' }, nameOf)
    assert.match(match.fighters.get('b')!.prompt!, /prioritize Ana/)
    assert.equal(allStrategiesLocked(match), true)
  })

  it('rejects invalid strategies and changes during battle', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    assert.throws(() => lockStrategy(match, 'a', { ...aggressive, weapon: 'nuke' }, nameOf), /not valid/)
    assert.throws(() => lockStrategy(match, 'a', { ...aggressive, target: 'player', targetPlayerId: 'a' }, nameOf), /not valid/)
    assert.throws(() => lockStrategy(match, 'zz', aggressive, nameOf), /not in this match/)
    startBattle(match, 0, rules, nameOf)
    assert.throws(() => lockStrategy(match, 'a', aggressive, nameOf), /already started/)
  })

  it('gives players without a strategy a default, and keeps strategies between rounds', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', aggressive, nameOf)
    startBattle(match, 10, rules, nameOf)
    assert.deepEqual(match.fighters.get('b')!.strategy, DEFAULT_STRATEGY)
    startStrategyPhase(match, 20, rules)
    assert.equal(match.round, 2)
    assert.equal(match.fighters.get('a')!.strategyLocked, false)
    assert.deepEqual(match.fighters.get('a')!.strategy, aggressive)
  })

  it('awards the quiz reward once per quiz round, capped at max HP', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    match.fighters.get('a')!.hp = 5
    assert.equal(awardQuizReward(match, 'q1', 'a', rules), true)
    assert.equal(awardQuizReward(match, 'q1', 'a', rules), false)
    assert.equal(match.fighters.get('a')!.hp, 7)
    match.fighters.get('a')!.hp = rules.maxHp - 1
    awardQuizReward(match, 'q2', 'a', rules)
    assert.equal(match.fighters.get('a')!.hp, rules.maxHp)
    assert.deepEqual(toPublicMatch(match, 0).lastReward, { roundId: 'q2', playerId: 'a', hp: rules.quizRewardHp })
  })

  it('keeps strategies private in the public state', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', aggressive, nameOf)
    const json = JSON.stringify(toPublicMatch(match, 0))
    assert.ok(!json.includes('aggressive'))
    assert.ok(!json.includes('prioritize'))
  })
})

describe('strategy validation', () => {
  it('limits modifiers and rejects contradicting ones', () => {
    assert.ok(isStrategy({ ...aggressive, modifiers: ['dodge', 'hide'] }, []))
    assert.ok(!isStrategy({ ...aggressive, modifiers: ['dodge', 'hide', 'center'] }, []))
    assert.ok(!isStrategy({ ...aggressive, modifiers: ['dodge', 'dodge'] }, []))
    assert.ok(!isStrategy({ ...aggressive, modifiers: ['retreat-low-hp', 'never-retreat'] }, []))
    assert.ok(!isStrategy({ ...aggressive, targetPlayerId: 'b' }, ['b']))
    assert.ok(!isStrategy(null, []))
  })

  it('builds readable prompts', () => {
    assert.equal(strategyToPrompt(DEFAULT_STRATEGY, nameOf), 'Play a balanced game, prioritize the closest enemy, prefer laser attacks.')
    assert.equal(
      strategyToPrompt({ ...aggressive, modifiers: ['dodge', 'hide'] }, nameOf),
      'Play aggressively, prioritize the weakest enemy, prefer laser attacks, but dodge incoming attacks and hide behind walls.',
    )
  })
})
