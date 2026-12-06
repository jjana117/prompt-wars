import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_STRATEGY } from '../shared/strategy.ts'
import { buildJunieTask, parseJunieOutput, parseRule } from './fight/adapters/JuniePlanner.ts'
import { evaluateRules, type TacticRule } from './fight/application/TacticRules.ts'
import { advanceBattle, createBattle, setBattlePlan, startBattleRound, type BattleState } from './fight/application/battle.ts'
import { Robot } from './fight/domain/Robot.ts'
import { Arena } from './fight/domain/Arena.ts'
import { pickMap } from './fight/maps.ts'
import {
  applyJuniePlan,
  createMatch,
  DEFAULT_MATCH_RULES,
  lockDrafts,
  lockStrategy,
  markPlanPending,
  playBeat,
  readyForBattle,
  saveDraft,
  startBattle,
  toPublicMatch,
  wantsJunie,
} from './match.ts'

const opponents = [
  { id: 'j', name: 'Jana', hp: 10, position: { x: 6, y: 2 } },
  { id: 'i', name: 'Ivan', hp: 7, position: { x: 2, y: 5 } },
]
/** What `junie --output-format json` prints, with Junie's answer in "result". */
const junieOutput = (answer: object | string) =>
  JSON.stringify({ sessionId: 's', result: typeof answer === 'string' ? answer : JSON.stringify(answer), changes: [] })
const goodAnswer = {
  approach: 'take-shot',
  preferredWeapon: 'sniper',
  target: 'Jana',
  lowHealth: 'seek-cover',
  positioning: ['keep-distance', 'use-cover', 'dodge'],
  reason: 'Snipe Jana from cover.',
}

describe('Junie planner', () => {
  it('reads a plan from Junie output and resolves an opponent name to its robot', () => {
    const result = parseJunieOutput(junieOutput(goodAnswer), opponents)
    assert.deepEqual(result, {
      plan: {
        approach: 'take-shot',
        preferredWeapon: 'sniper',
        target: { kind: 'specific', robotId: 'j' },
        lowHealth: 'seek-cover',
        positioning: ['keep-distance', 'use-cover'],
      },
      rules: [],
      reason: 'Snipe Jana from cover.',
    })
  })

  it('accepts JSON wrapped in extra text, and target kinds', () => {
    const result = parseJunieOutput(junieOutput(`Here is the plan: ${JSON.stringify({ ...goodAnswer, target: 'weakest' })} Good luck!`), opponents)
    assert.deepEqual(result?.plan.target, { kind: 'weakest' })
  })

  it('rejects errors, invalid values and unknown targets', () => {
    assert.equal(parseJunieOutput(JSON.stringify({ errors: ['Cannot find authorization.'] }), opponents), null)
    assert.equal(parseJunieOutput('not json', opponents), null)
    assert.equal(parseJunieOutput(junieOutput({ ...goodAnswer, preferredWeapon: 'nuke' }), opponents), null)
    assert.equal(parseJunieOutput(junieOutput({ ...goodAnswer, target: 'Nobody' }), opponents), null)
    assert.equal(parseJunieOutput(junieOutput('I cannot help with that.'), opponents), null)
  })

  it('describes the situation and the prompt in the task', () => {
    const task = buildJunieTask({
      prompt: 'Play aggressively.',
      self: { id: 'm', name: 'Milica', hp: 10, position: { x: 3, y: 3 } },
      opponents,
      arena: new Arena(pickMap(3)),
      arenaRows: pickMap(3).rows,
      maxHp: 10,
    })
    assert.match(task, /Play aggressively\./)
    assert.match(task, /Jana at \(6,2\) with 10\/10 HP/)
    assert.match(task, /Do not use any tools/)
  })
})

describe('match with Junie', () => {
  const rules = DEFAULT_MATCH_RULES
  const nameOf = (id: string) => ({ a: 'Ana', b: 'Bob' })[id]
  const look = { name: (id: string) => id, color: () => 0 }

  it('waits for pending Junie plans before the battle starts', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', DEFAULT_STRATEGY, nameOf)
    lockStrategy(match, 'b', DEFAULT_STRATEGY, nameOf)
    markPlanPending(match, 'a')
    assert.equal(readyForBattle(match), false)
    applyJuniePlan(match, 'a', null) // Junie failed: local rules
    assert.equal(readyForBattle(match), true)
    assert.equal(match.fighters.get('a')!.planner, 'local')
  })

  it("fights with Junie's plan and shares Junie's reason once the battle starts", () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', { ...DEFAULT_STRATEGY, preferredWeapon: 'laser' }, nameOf)
    markPlanPending(match, 'a')
    applyJuniePlan(match, 'a', {
      plan: { approach: 'pursue', preferredWeapon: 'bomb', target: { kind: 'closest' }, lowHealth: 'keep-pressing', positioning: [] },
      rules: [],
      reason: 'Charge in with bombs.',
    })
    assert.equal(toPublicMatch(match, 0, look).fighters[0].planReason, null, 'hidden while prompting')
    startBattle(match, 0, rules, nameOf)
    playBeat(match, rules)
    assert.equal(match.battle.roundPlans?.get('a')?.preferredWeapon, 'bomb', "Junie's plan overrides the strategy's laser")
    assert.equal(match.battle.roundPlans?.get('b')?.preferredWeapon, 'laser', 'the other robot uses the local planner')
    const fighter = toPublicMatch(match, 0, look).fighters[0]
    assert.equal(fighter.planner, 'junie')
    assert.equal(fighter.planReason, 'Charge in with bombs.')
  })

  it('falls back to the local planner for plans still pending when the battle starts', () => {
    const match = createMatch(['a', 'b'], 0, rules)
    lockStrategy(match, 'a', DEFAULT_STRATEGY, nameOf)
    markPlanPending(match, 'a')
    startBattle(match, 0, rules, nameOf)
    assert.equal(match.fighters.get('a')!.planner, 'local')
    applyJuniePlan(match, 'a', { plan: { approach: 'vary', preferredWeapon: 'bomb', target: { kind: 'closest' }, lowHealth: 'keep-pressing', positioning: [] }, rules: [], reason: 'late' })
    assert.equal(match.fighters.get('a')!.planner, 'local', 'a late answer is ignored')
  })
})

describe('tactic rules', () => {
  it("parses Junie's rules, resolving names and skipping invalid ones", () => {
    const answer = {
      ...goodAnswer,
      rules: [
        { if: { myHpAtMost: 4 }, then: 'take-cover', label: 'Low HP: hide' },
        { if: { targetHpAtMost: 3, enemyWithin: 2 }, then: 'attack', weapon: 'bomb', target: 'Ivan', label: 'Bomb Ivan when weak' },
        { if: { myHpAtMost: 99 }, then: 'retreat' }, // out of range
        { if: { sunny: true }, then: 'hold' }, // unknown condition
        { if: {}, then: 'dance' }, // unknown action
      ],
    }
    const result = parseJunieOutput(junieOutput(answer), opponents)!
    assert.equal(result.rules.length, 2)
    assert.deepEqual(result.rules[1], {
      when: { targetHpAtMost: 3, enemyWithin: 2 },
      do: { type: 'attack', weapon: 'bomb', target: { kind: 'specific', robotId: 'i' } },
      label: 'Bomb Ivan when weak',
    })
    assert.equal(parseRule({ then: 'shield' }, opponents)?.label, 'shield', 'missing label falls back to the action')
  })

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

  it('makes the battle follow the rules and reports which rule fired', () => {
    const match = createMatch(['a', 'b'], 0, rules_)
    lockStrategy(match, 'a', DEFAULT_STRATEGY, () => undefined)
    markPlanPending(match, 'a')
    applyJuniePlan(match, 'a', {
      plan: { approach: 'pursue', preferredWeapon: 'laser', target: { kind: 'closest' }, lowHealth: 'keep-pressing', positioning: [] },
      rules: [rule({}, { type: 'hold' })],
      reason: 'Stay put.',
    })
    startBattle(match, 0, rules_, () => undefined)
    const before = match.battle.robots.find((r) => r.id === 'a')!.position
    playBeat(match, rules_)
    assert.deepEqual(match.battle.robots.find((r) => r.id === 'a')!.position, before, 'the hold rule kept the robot in place')
    const fighter = toPublicMatch(match, 0, { name: (id) => id, color: () => 0 }).fighters[0]
    assert.deepEqual(fighter.planRules, ['hold'])
    assert.equal(fighter.activeRule, 0)
  })
})
const rules_ = DEFAULT_MATCH_RULES

describe('prompting window', () => {
  const nameOf = () => undefined

  it('lasts up to 3 minutes', () => {
    assert.equal(DEFAULT_MATCH_RULES.strategyMs, 180_000)
  })

  it("locks in each player's current selection when time runs out", () => {
    const match = createMatch(['a', 'b', 'c'], 0, rules_)
    lockStrategy(match, 'a', DEFAULT_STRATEGY, nameOf)
    saveDraft(match, 'b', { ...DEFAULT_STRATEGY, preferredWeapon: 'bomb', customInstruction: 'rush them' })
    saveDraft(match, 'b', { ...DEFAULT_STRATEGY, preferredWeapon: 'nuke' }) // invalid drafts are ignored
    assert.deepEqual(lockDrafts(match, nameOf), ['b'])
    assert.equal(match.fighters.get('b')!.strategy!.preferredWeapon, 'bomb')
    assert.equal(match.fighters.get('b')!.strategyLocked, true)
    assert.equal(match.fighters.get('c')!.strategyLocked, false, 'no draft: gets the default when the battle starts')
  })

  it('only asks Junie when the player wrote their own orders', () => {
    const match = createMatch(['a', 'b'], 0, rules_)
    lockStrategy(match, 'a', DEFAULT_STRATEGY, nameOf)
    lockStrategy(match, 'b', { ...DEFAULT_STRATEGY, customInstruction: '  hide until they are weak ' }, nameOf)
    assert.equal(wantsJunie(match.fighters.get('a')!), false)
    assert.equal(wantsJunie(match.fighters.get('b')!), true)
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

  it('parses the new conditions and keep-distance from Junie', () => {
    const parsed = parseRule({ if: { inCover: false, enemiesAtMost: 1 }, then: 'keep-distance', distance: 4, target: 'Jana', label: 'Duel from range' }, opponents)
    assert.deepEqual(parsed, {
      when: { inCover: false, enemiesAtMost: 1 },
      do: { type: 'keep-distance', distance: 4, target: { kind: 'specific', robotId: 'j' } },
      label: 'Duel from range',
    })
    assert.equal(parseRule({ then: 'keep-distance', distance: 9 }, opponents), null)
    assert.equal(parseRule({ if: { inCover: 'yes' }, then: 'hold' }, opponents), null)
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
