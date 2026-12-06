import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_STRATEGY } from '../shared/strategy.ts'
import { advanceBattle, createBattle, setBattlePlan, startBattleRound, type BattleState } from './fight/application/battle.ts'
import { evaluateRules, type TacticRule } from './fight/application/TacticRules.ts'
import { Arena } from './fight/domain/Arena.ts'
import { Robot } from './fight/domain/Robot.ts'

// The conditional rule engine (TacticRules.ts). Junie no longer writes rules on this branch (it writes code), but
// the engine and its movement limits stay part of the battle system.

describe('tactic rules', () => {
  // A 7×5 open arena with one wall at (3,2).
  const arena = new Arena({ rows: ['.......', '.......', '...#...', '.......', '.......'], spawnPositions: [{ x: 0, y: 2 }, { x: 6, y: 2 }] })
  const at = (id: string, x: number, y: number, hp = 10) => Robot.spawn(id, { x, y }).takeDamage(10 - hp)
  const context = { beat: 0, unusedShield: false, defaultTarget: { kind: 'closest' } as const, defaultWeapon: 'laser' as const }
  const decide = (robots: Robot[], rules: TacticRule[], extra = {}) => evaluateRules(arena, robots, robots[0], rules, { ...context, ...extra })
  const rule = (when: TacticRule['when'], action: TacticRule['do']): TacticRule => ({ when, do: action, label: action.type })

  it('picks the first rule whose conditions hold and whose action is possible', () => {
    const robots = [at('me', 1, 1, 3), at('foe', 4, 1)]
    const rules = [rule({ myHpAbove: 5 }, { type: 'attack' }), rule({ myHpAtMost: 4 }, { type: 'retreat' })]
    const decision = decide(robots, rules)!
    assert.equal(decision.ruleIndex, 1)
    assert.equal(decision.action.type, 'move')
    if (decision.action.type === 'move') assert.ok(decision.action.to.x <= 1, 'moves away from the enemy')
  })

  it('skips attacks that are out of range and falls through', () => {
    const robots = [at('me', 0, 0), at('foe', 6, 4)]
    const rules = [rule({}, { type: 'attack', weapon: 'bomb' }), rule({}, { type: 'approach' })]
    assert.equal(decide(robots, rules)?.ruleIndex, 1)
    const close = [at('me', 0, 0), at('foe', 1, 1)]
    assert.deepEqual(decide(close, rules)?.action, { type: 'attack', targetId: 'foe', weapon: 'bomb' })
  })

  it('takes cover behind walls and respects beat windows and sniper locks', () => {
    const robots = [at('me', 2, 1), at('foe', 6, 2)]
    const cover = decide(robots, [rule({}, { type: 'take-cover' })])
    assert.equal(cover?.action.type, 'move')
    assert.equal(decide(robots, [rule({ fromBeat: 3 }, { type: 'hold' })]), null)
    assert.equal(decide(robots, [rule({ fromBeat: 3 }, { type: 'hold' })], { beat: 2 })?.action.type, 'wait')
    const aimed = [at('me', 2, 1), Robot.spawn('foe', { x: 6, y: 2 }).withAim('me')]
    assert.equal(decide(aimed, [rule({ lockedOn: true }, { type: 'shield' })])?.action.type, 'shield')
    assert.equal(decide(aimed, [rule({ lockedOn: true }, { type: 'shield' })], { unusedShield: true }), null)
  })
})

describe('extended tactic rules', () => {
  // 7×5 arena with a wall at (3,2).
  const arena = new Arena({ rows: ['.......', '.......', '...#...', '.......', '.......'], spawnPositions: [{ x: 0, y: 2 }, { x: 6, y: 2 }] })
  const at = (id: string, x: number, y: number, hp = 10) => Robot.spawn(id, { x, y }).takeDamage(10 - hp)
  const context = { beat: 0, unusedShield: false, defaultTarget: { kind: 'closest' } as const, defaultWeapon: 'laser' as const }
  const decide = (robots: Robot[], rule: TacticRule) => evaluateRules(arena, robots, robots[0], [rule], context)
  const hold = (when: TacticRule['when']): TacticRule => ({ when, do: { type: 'hold' }, label: 'hold' })

  it('checks cover, sight, distance to target, enemies left and relative HP', () => {
    const hidden = [at('me', 2, 2), at('foe', 4, 2)] // the wall at (3,2) is between them
    const open = [at('me', 2, 1), at('foe', 4, 1)]
    assert.ok(decide(hidden, hold({ inCover: true })))
    assert.equal(decide(open, hold({ inCover: true })), null)
    assert.ok(decide(open, hold({ targetInSight: true })))
    assert.equal(decide(hidden, hold({ targetInSight: true })), null)
    assert.ok(decide(open, hold({ targetWithin: 2 })))
    assert.equal(decide(open, hold({ targetFartherThan: 2 })), null)
    assert.ok(decide(open, hold({ enemiesAtMost: 1 })))
    assert.equal(decide([at('me', 0, 0), at('a', 6, 0), at('b', 6, 4)], hold({ enemiesAtMost: 1 })), null)
    assert.ok(decide([at('me', 0, 0, 4), at('foe', 6, 0)], hold({ weakerThanTarget: true })))
    assert.equal(decide([at('me', 0, 0), at('foe', 6, 0, 4)], hold({ weakerThanTarget: true })), null)
  })

  it('keeps the requested distance from the target', () => {
    const keep = (distance: number): TacticRule => ({ when: {}, do: { type: 'keep-distance', distance }, label: 'keep' })
    const tooClose = decide([at('me', 1, 0), at('foe', 0, 0)], keep(3))
    assert.deepEqual(tooClose?.action, { type: 'move', to: { x: 2, y: 0 } })
    const tooFar = decide([at('me', 6, 0), at('foe', 0, 0)], keep(3))
    assert.deepEqual(tooFar?.action, { type: 'move', to: { x: 5, y: 0 } })
    assert.equal(decide([at('me', 3, 0), at('foe', 0, 0)], keep(3)), null, 'already at the right distance')
  })

})

describe('rules follow the same movement limits as everyone else', () => {
  const open = new Arena({ rows: ['.......', '.......', '.......', '.......', '.......'], spawnPositions: [{ x: 1, y: 2 }, { x: 3, y: 2 }] })
  const attackRule: TacticRule = { when: {}, do: { type: 'attack', weapon: 'laser' }, label: 'Always shoot' }
  const holdRule: TacticRule = { when: {}, do: { type: 'hold' }, label: 'Stay put' }
  const plan = { approach: 'take-shot', preferredWeapon: 'laser', target: { kind: 'closest' }, lowHealth: 'keep-pressing', positioning: [] } as const

  it('a rule that always attacks still has to move after two attacks from one tile', () => {
    let battle: BattleState = createBattle(open, ['a', 'b'], new Map([['a', DEFAULT_STRATEGY], ['b', DEFAULT_STRATEGY]]))
    battle = setBattlePlan(battle, 'a', plan, [attackRule])
    battle = setBattlePlan(battle, 'b', plan, [holdRule])
    const actionsOfA: string[] = []
    for (let beat = 0; beat < 6; beat++) {
      if (!battle.roundPlans) battle = startBattleRound(battle, 60)
      battle = advanceBattle(open, battle, 60)
      const events = battle.events.filter((e) => e.robotId === 'a')
      actionsOfA.push(events.some((e) => e.type === 'moved') ? 'move' : events.some((e) => e.type === 'attack') ? 'attack' : 'other')
      if (battle.robots.some((r) => !r.isAlive)) break
    }
    const longestAttackStreak = Math.max(...actionsOfA.join(',').split('move').map((run) => run.split('attack').length - 1))
    assert.ok(longestAttackStreak <= 2, `never more than 2 attacks in a row from one tile: ${actionsOfA.join(', ')}`)
    assert.ok(actionsOfA.slice(0, 3).includes('move'), `moves at least once in the first round: ${actionsOfA.join(', ')}`)
  })

  it('when the robot must move, attacks are not possible but low-HP defense still is', () => {
    const robots = [Robot.spawn('me', { x: 1, y: 2 }), Robot.spawn('foe', { x: 3, y: 2 })]
    const context = { beat: 0, unusedShield: false, defaultTarget: { kind: 'closest' } as const, defaultWeapon: 'laser' as const, mustMove: true }
    assert.equal(evaluateRules(open, robots, robots[0], [attackRule], context), null)
    const retreat: TacticRule = { when: {}, do: { type: 'retreat' }, label: 'Back off' }
    assert.equal(evaluateRules(open, robots, robots[0], [attackRule, retreat], context)?.ruleIndex, 1)
    const shield: TacticRule = { when: {}, do: { type: 'shield' }, label: 'Shield' }
    assert.equal(evaluateRules(open, robots, robots[0], [shield], context), null, 'healthy robots must move')
    const hurt = [robots[0].takeDamage(8), robots[1]]
    assert.equal(evaluateRules(open, hurt, hurt[0], [shield], context)?.action.type, 'shield', 'low HP may still shield')
  })
})

