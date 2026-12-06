import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Arena } from '../../server/fight/domain/Arena.ts'
import { CombatResolver } from '../../server/fight/domain/CombatResolver.ts'
import { Robot } from '../../server/fight/domain/Robot.ts'
import type { CombatAction } from '../../server/fight/domain/combatTypes.ts'

const arena = new Arena({
  rows: ['.......', '...#...', '.......'],
  spawnPositions: [{ x: 2, y: 1 }, { x: 4, y: 1 }],
})
const resolver = new CombatResolver()

function resolve(robots: readonly Robot[], actions: Record<string, CombatAction>) {
  return resolver.resolve(arena, robots, new Map(Object.entries(actions)))
}

test('two moves into the same empty tile both fail', () => {
  const left = Robot.spawn('left', { x: 2, y: 0 })
  const right = Robot.spawn('right', { x: 4, y: 0 })
  const to = { x: 3, y: 0 }
  const result = resolve([left, right], {
    left: { type: 'move', to },
    right: { type: 'move', to },
  })

  assert.deepEqual(result.robots, [left, right])
  assert.deepEqual(result.events, [
    { type: 'move-blocked', robotId: 'left', to, reason: 'contested' },
    { type: 'move-blocked', robotId: 'right', to, reason: 'contested' },
  ])
})

test('moves respect walls, boundaries, cardinal steps, and beat-start occupancy', () => {
  const [leftSpawn, rightSpawn] = arena.spawnPositions
  const left = Robot.spawn('left', leftSpawn)
  const right = Robot.spawn('right', rightSpawn)
  for (const to of [{ x: 3, y: 1 }, { x: 2, y: -1 }, { x: 1, y: 0 }]) {
    const result = resolve([left, right], { left: { type: 'move', to } })
    assert.equal(result.robots[0], left)
    assert.deepEqual(result.events, [{ type: 'move-blocked', robotId: 'left', to, reason: 'invalid-step' }])
  }

  const neighbor = Robot.spawn('neighbor', { x: 2, y: 0 })
  const result = resolve([left, neighbor], {
    left: { type: 'move', to: neighbor.position },
    neighbor: { type: 'move', to: { x: 3, y: 0 } },
  })

  assert.equal(result.robots[0], left)
  assert.deepEqual(result.robots[1].position, { x: 3, y: 0 })
  assert.deepEqual(neighbor.position, { x: 2, y: 0 })
  assert.deepEqual(result.events, [
    { type: 'move-blocked', robotId: 'left', to: neighbor.position, reason: 'occupied' },
    { type: 'moved', robotId: 'neighbor', from: neighbor.position, to: { x: 3, y: 0 } },
  ])
})

test('walls block ranged attacks and shots through wall corners', () => {
  const [leftSpawn, rightSpawn] = arena.spawnPositions
  const left = Robot.spawn('left', leftSpawn)
  const right = Robot.spawn('right', rightSpawn)
  const result = resolve([left, right], {
    left: { type: 'attack', targetId: 'right', weapon: 'slingshot' },
  })

  assert.equal(result.robots[1].hp, 10)
  assert.deepEqual(result.events, [
    { type: 'attack', robotId: 'left', targetId: 'right', weapon: 'slingshot', outcome: 'blocked' },
  ])
  const aboveWall = { x: 3, y: 0 }
  assert.equal(arena.hasLineOfSight(leftSpawn, aboveWall), false)
  assert.equal(arena.hasLineOfSight(aboveWall, leftSpawn), false)
  assert.equal(arena.hasLineOfSight({ x: 1, y: 0 }, leftSpawn), true)
})

test('attacks use the target position after movement', () => {
  const left = Robot.spawn('left', { x: 0, y: 0 })
  const right = Robot.spawn('right', { x: 3, y: 0 })
  const result = resolve([left, right], {
    left: { type: 'attack', targetId: 'right', weapon: 'slingshot' },
    right: { type: 'move', to: { x: 4, y: 0 } },
  })

  assert.deepEqual(result.robots[1].position, { x: 4, y: 0 })
  assert.equal(result.robots[1].hp, 10)
  assert.deepEqual(result.events.map((event) => event.type), ['moved', 'attack'])
  assert.deepEqual(result.events[1], {
    type: 'attack', robotId: 'left', targetId: 'right', weapon: 'slingshot', outcome: 'out-of-range',
  })
})

test('weapon damage applies at its range limit and misses one tile beyond it', () => {
  const attacker = Robot.spawn('attacker', { x: 0, y: 0 })
  const cases = [
    { weapon: 'pan', range: 1, damage: 3 },
    { weapon: 'slingshot', range: 3, damage: 2 },
    { weapon: 'paper-plane', range: 5, damage: 1 },
  ] as const

  for (const { weapon, range, damage } of cases) {
    const target = Robot.spawn('target', { x: range, y: 0 })
    const actions = { attacker: { type: 'attack', targetId: 'target', weapon } } as const
    const result = resolve([attacker, target], actions)
    assert.equal(result.robots[1].hp, target.hp - damage, weapon)

    const distantTarget = target.moveTo({ x: range + 1, y: 0 })
    const miss = resolve([attacker, distantTarget], actions)
    assert.equal(miss.robots[1].hp, distantTarget.hp, weapon)
    assert.deepEqual(miss.events, [
      { type: 'attack', robotId: 'attacker', targetId: 'target', weapon, outcome: 'out-of-range' },
    ])
  }
})

test('a gap blocks walking and allows a clear shot across it', () => {
  const brokenDeck = new Arena({ rows: ['.~.'], spawnPositions: [{ x: 0, y: 0 }, { x: 2, y: 0 }] })
  const [leftSpawn, rightSpawn] = brokenDeck.spawnPositions
  const left = Robot.spawn('left', leftSpawn)
  const right = Robot.spawn('right', rightSpawn)
  const gap = { x: 1, y: 0 }
  const actions = new Map<string, CombatAction>([
    ['left', { type: 'move', to: gap }],
    ['right', { type: 'attack', targetId: 'left', weapon: 'slingshot' }],
  ])
  const result = resolver.resolve(brokenDeck, [left, right], actions)

  assert.deepEqual(result.robots[0].position, leftSpawn)
  assert.equal(result.robots[0].hp, 8)
  assert.deepEqual(result.events.slice(0, 2), [
    { type: 'move-blocked', robotId: 'left', to: gap, reason: 'invalid-step' },
    { type: 'attack', robotId: 'right', targetId: 'left', weapon: 'slingshot', outcome: 'hit' },
  ])
})

test('diagonal neighbors are two tiles apart for weapon range', () => {
  const attacker = Robot.spawn('attacker', { x: 0, y: 0 })
  const target = Robot.spawn('target', { x: 1, y: 1 })
  const pan = resolve([attacker, target], { attacker: { type: 'attack', targetId: 'target', weapon: 'pan' } })
  const slingshot = resolve([attacker, target], { attacker: { type: 'attack', targetId: 'target', weapon: 'slingshot' } })

  assert.equal(pan.robots[1].hp, target.hp)
  assert.equal(slingshot.robots[1].hp, target.hp - 2)
})

test('a paper airplane glides to the starting tile and misses a moving target', () => {
  const attacker = Robot.spawn('attacker', { x: 0, y: 0 })
  const target = Robot.spawn('target', { x: 2, y: 0 })
  const startingTile = target.position
  const result = resolve([attacker, target], {
    attacker: { type: 'attack', targetId: 'target', weapon: 'paper-plane' },
    target: { type: 'move', to: { x: 3, y: 0 } },
  })

  assert.deepEqual(result.robots.map((robot) => robot.hp), [10, 10])
  assert.deepEqual(result.events[1], {
    type: 'attack', robotId: 'attacker', targetId: 'target', weapon: 'paper-plane', impact: startingTile, outcome: 'miss',
  })
})

test('slingshot damage applies only to the target', () => {
  const attacker = Robot.spawn('attacker', { x: 0, y: 0 })
  const intermediate = Robot.spawn('intermediate', { x: 1, y: 0 })
  const target = Robot.spawn('target', { x: 3, y: 0 })
  const result = resolve([attacker, intermediate, target], {
    attacker: { type: 'attack', targetId: 'target', weapon: 'slingshot' },
  })

  assert.deepEqual(result.robots.map((robot) => robot.hp), [10, 10, 8])
})

test('shield reduces combined damage once and lets at least one damage through', () => {
  const left = Robot.spawn('left', { x: 1, y: 0 })
  const middle = Robot.spawn('middle', { x: 2, y: 0 })
  const right = Robot.spawn('right', { x: 3, y: 0 })
  const combined = resolve([left, middle, right], {
    left: { type: 'attack', targetId: 'middle', weapon: 'pan' },
    middle: { type: 'shield' },
    right: { type: 'attack', targetId: 'middle', weapon: 'pan' },
  })

  assert.equal(combined.robots[1].hp, 6)
  assert.equal(combined.robots[0].hp, 10)
  assert.equal(combined.robots[2].hp, 10)
  assert.deepEqual(combined.events[0], { type: 'shielded', robotId: 'middle' })
  assert.deepEqual(combined.events.find((event) => event.type === 'damaged' && event.robotId === 'middle'), {
    type: 'damaged', robotId: 'middle', amount: 4, hp: 6,
  })

  const singleHit = resolve([left, middle], {
    left: { type: 'attack', targetId: 'middle', weapon: 'slingshot' },
    middle: { type: 'shield' },
  })
  assert.equal(singleHit.robots[1].hp, 9)
})

test('both robots can land a knockout in the same beat', () => {
  const left = Robot.spawn('left', { x: 0, y: 0 }).takeDamage(7)
  const right = Robot.spawn('right', { x: 1, y: 0 }).takeDamage(7)
  const actions = {
    left: { type: 'attack', targetId: 'right', weapon: 'pan' },
    right: { type: 'attack', targetId: 'left', weapon: 'pan' },
  } as const
  const result = resolve([left, right], actions)

  assert.deepEqual(result.robots.map((robot) => robot.hp), [0, 0])
  assert.deepEqual([left.hp, right.hp], [3, 3])
  assert.deepEqual(result.events.filter((event) => event.type === 'knocked-out'), [
    { type: 'knocked-out', robotId: 'left' },
    { type: 'knocked-out', robotId: 'right' },
  ])
  assert.deepEqual(resolve(result.robots, actions).events, [])
})
