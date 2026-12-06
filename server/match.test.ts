import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_STRATEGY, isStrategy, strategyToPrompt, type Strategy } from '../shared/strategy.ts'
import {
  allStrategiesLocked,
  awardQuizReward,
  createMatch,
  DEFAULT_MATCH_RULES,
  livingFighterIds,
  lockStrategy,
  playBeat,
  removeFighter,
  startBattle,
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
  preferredWeapon: 'slingshot',
  lowHealth: 'seek-cover',
  positioning: ['dodge'],
  customInstruction: '',
}
const hpOf = (match: Match, id: string) => toPublicMatch(match, 0, look).fighters.find((f) => f.playerId === id)!.hp

describe('match', () => {
  it('starts with a strategy phase and full HP for every robot', () => {
    const match = createMatch(['a', 'b'], 1000, rules)
    assert.equal(match.phase, 'strategy')
    assert.equal(match.phaseEndsAt, 1000 + rules.strategyMs)
    const state = toPublicMatch(match, 1000, look)
    assert.equal(state.frame.robots.length, 2)
    assert.ok(state.fighters.every((f) => f.hp === f.maxHp && f.maxHp === 10))
    assert.ok(state.arenaRows.length > 0)
    assert.ok(['Scrapyard', 'Ruins'].includes(state.arenaName))
  })

  it('fits the arena to the number of players', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f']
    for (let players = 2; players <= 6; players++) {
      const state = toPublicMatch(createMatch(ids.slice(0, players), 0, rules), 0, look)
      const spots = new Set(state.frame.robots.map(({ position }) => `${position.x},${position.y}`))
      assert.equal(spots.size, players)
    }
  })

  it('locks strategies, builds the prompt and knows when everyone is ready', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', aggressive, nameOf)
    assert.equal(allStrategiesLocked(match), false)
    assert.equal(
      match.fighters.get('a')!.prompt,
      'Play aggressively, prioritize the weakest enemy, prefer to use a slingshot, and retreat to cover when your health is low. Also choose safer tiles when moving.',
    )
    lockStrategy(match, 'b', { ...DEFAULT_STRATEGY, target: { kind: 'specific', robotId: 'a' } }, nameOf)
    assert.match(match.fighters.get('b')!.prompt!, /prioritize Ana/)
    assert.equal(allStrategiesLocked(match), true)
  })

  it('rejects invalid strategies, a second lock-in and changes during battle', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'b', aggressive, nameOf)
    assert.throws(() => lockStrategy(match, 'b', DEFAULT_STRATEGY, nameOf), /already locked/)
    assert.throws(() => lockStrategy(match, 'a', { ...aggressive, preferredWeapon: 'nuke' }, nameOf), /not valid/)
    assert.throws(() => lockStrategy(match, 'a', { ...aggressive, target: { kind: 'specific', robotId: 'a' } }, nameOf), /not valid/)
    assert.throws(() => lockStrategy(match, 'zz', aggressive, nameOf), /not in this match/)
    startBattle(match, 0, rules, nameOf)
    assert.throws(() => lockStrategy(match, 'a', aggressive, nameOf), /already started/)
  })

  it('feeds the locked strategies to the battle engine', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', { ...aggressive, preferredWeapon: 'paper-plane' }, nameOf)
    startBattle(match, 0, rules, nameOf)
    assert.equal(match.battle.strategies.get('a')!.preferredWeapon, 'paper-plane')
    assert.deepEqual(match.fighters.get('b')!.strategy, DEFAULT_STRATEGY)
  })

  it('pauses for a quiz every few beats and keeps fighting until one robot is left', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', aggressive, nameOf)
    lockStrategy(match, 'b', { ...aggressive, preferredWeapon: 'pan' }, nameOf)
    startBattle(match, 0, rules, nameOf)
    const quizBeats: number[] = []
    let outcome
    for (let i = 0; i < rules.beatLimit + 1; i++) {
      outcome = playBeat(match, rules)
      if (outcome === 'quiz') quizBeats.push(match.battle.beat)
      if (outcome === 'finished') break
    }
    assert.equal(outcome, 'finished')
    assert.ok(quizBeats.every((beat) => beat % rules.quizEveryBeats === 0))
    assert.equal(match.phase, 'finished')
    assert.equal(match.round, 1, 'there is only one prompting window')
    assert.ok(match.result)
    assert.ok(hpOf(match, 'a') < 10 || hpOf(match, 'b') < 10, 'someone took damage')
  })

  it('leaves knocked-out players out of quizzes and rewards', () => {
    const match = createMatch(['a', 'b', 'c'], 0, rules)
    match.battle = { ...match.battle, robots: match.battle.robots.map((r) => (r.id === 'c' ? r.takeDamage(10) : r)) }
    assert.deepEqual(livingFighterIds(match), ['a', 'b'])
    assert.equal(awardQuizReward(match, 'q1', 'c', rules), false)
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
      'Play a balanced game, prioritize the closest enemy, prefer to use a slingshot, and hold your position when your health is low.',
    )
  })
})
