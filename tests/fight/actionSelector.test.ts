import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LocalPlanner } from '../../server/fight/adapters/LocalPlanner.ts'
import { ActionSelector } from '../../server/fight/application/ActionSelector.ts'
import { DEFAULT_STRATEGY } from '../../server/fight/application/strategy.ts'
import { Arena } from '../../server/fight/domain/Arena.ts'
import { Robot } from '../../server/fight/domain/Robot.ts'

const planner = new LocalPlanner()
const selector = new ActionSelector()
const aggressive = planner.plan({ ...DEFAULT_STRATEGY, playstyle: 'aggressive', preferredWeapon: 'bomb', lowHealth: 'keep-pressing' })
const defensive = planner.plan({ ...DEFAULT_STRATEGY, playstyle: 'defensive', lowHealth: 'seek-cover' })

test('aggressive bomb closes the gap where defensive laser takes the shot', () => {
  const arena = new Arena({ rows: ['.....'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 0, y: 0 })
  const target = Robot.spawn('target', { x: 3, y: 0 })
  const board = [robot, target]

  assert.deepEqual(selector.select(arena, board, robot, aggressive), {
    type: 'move', to: { x: 1, y: 0 },
  })
  assert.deepEqual(selector.select(arena, board, robot, defensive), {
    type: 'attack', targetId: 'target', weapon: 'laser',
  })
})

test('the path to bomb range can initially lead away from a target behind a wall', () => {
  const arena = new Arena({ rows: ['..#....', '..#....', '.......'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 1, y: 0 })
  const target = Robot.spawn('target', { x: 4, y: 0 })

  assert.deepEqual(selector.select(arena, [robot, target], robot, aggressive), {
    type: 'move', to: { x: 1, y: 1 },
  })
})

test('laser closes into range instead of aiming a sniper and keeps using laser for legal shots', () => {
  const arena = new Arena({ rows: ['.......'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 0, y: 0 })
  const distant = Robot.spawn('target', { x: 4, y: 0 })
  const nearby = Robot.spawn('target', { x: 1, y: 0 }).takeDamage(7)

  assert.deepEqual(selector.select(arena, [robot, distant], robot, defensive), {
    type: 'move', to: { x: 1, y: 0 },
  })
  assert.deepEqual(selector.select(arena, [robot, nearby], robot, defensive), {
    type: 'attack', targetId: 'target', weapon: 'laser',
  })
})

test('a balanced bomb plan closes the gap outside immediate weapon range', () => {
  const arena = new Arena({ rows: ['......'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 0, y: 0 })
  const target = Robot.spawn('target', { x: 4, y: 0 })
  const plan = planner.plan({ ...DEFAULT_STRATEGY, preferredWeapon: 'bomb' })

  assert.deepEqual(selector.select(arena, [robot, target], robot, plan), { type: 'move', to: { x: 1, y: 0 } })
})

test('changing the preferred weapon drops the previous sniper lock for weapon selection', () => {
  const arena = new Arena({ rows: ['.....'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 1, y: 0 }).withAim('target')
  const target = Robot.spawn('target', { x: 3, y: 0 })

  assert.deepEqual(selector.select(arena, [robot, target], robot, defensive), {
    type: 'attack', targetId: 'target', weapon: 'laser',
  })
})

test('a low-HP defensive robot takes cover or shields to survive a lethal shot', () => {
  const arena = new Arena({ rows: ['.......', '...#...', '.......'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 2, y: 0 }).takeDamage(8)
  const target = Robot.spawn('target', { x: 4, y: 0 })

  assert.deepEqual(selector.select(arena, [robot, target], robot, defensive), {
    type: 'move', to: { x: 2, y: 1 },
  })

  const corridor = new Arena({ rows: ['..'], spawnPositions: [] })
  const cornered = robot.moveTo({ x: 0, y: 0 })
  const adjacent = target.moveTo({ x: 1, y: 0 })
  assert.deepEqual(selector.select(corridor, [cornered, adjacent], cornered, defensive), { type: 'shield' })
})

test('eliminated robots cannot act or be selected as targets', () => {
  const arena = new Arena({ rows: ['..'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 0, y: 0 })
  const eliminated = Robot.spawn('target', { x: 1, y: 0 }).takeDamage(10)
  const board = [robot, eliminated]

  assert.deepEqual(selector.select(arena, board, robot, aggressive), { type: 'wait' })
  assert.deepEqual(selector.select(arena, board, eliminated, aggressive), { type: 'wait' })
})

test('target priority changes which enemy receives the attack', () => {
  const arena = new Arena({ rows: ['.......'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 3, y: 0 })
  const nearby = Robot.spawn('nearby', { x: 2, y: 0 })
  const weakest = Robot.spawn('weakest', { x: 6, y: 0 }).takeDamage(8)
  const board = [robot, nearby, weakest]

  assert.deepEqual(selector.select(arena, board, robot, defensive), {
    type: 'attack', targetId: 'nearby', weapon: 'laser',
  })
  assert.deepEqual(selector.select(arena, board, robot, { ...defensive, target: { kind: 'weakest' } }), {
    type: 'attack', targetId: 'weakest', weapon: 'laser',
  })
})

test('the keep-distance choice repositions a robot that would otherwise fire', () => {
  const arena = new Arena({ rows: ['.....'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 2, y: 0 })
  const target = Robot.spawn('target', { x: 3, y: 0 })

  assert.deepEqual(selector.select(arena, [robot, target], robot, {
    ...defensive, positioning: ['keep-distance'],
  }), { type: 'move', to: { x: 1, y: 0 } })
})

test('dodge lock-ons breaks the line of sight with a charged sniper', () => {
  const arena = new Arena({ rows: ['......', '...#..'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 4, y: 0 })
  const sniper = Robot.spawn('sniper', { x: 0, y: 0 }).withAim('robot')
  const board = [robot, sniper]
  const plan = { ...defensive, positioning: ['dodge'] as const }

  assert.deepEqual(selector.select(arena, board, robot, defensive), { type: 'move', to: { x: 3, y: 0 } })
  assert.deepEqual(selector.select(arena, board, robot, plan), { type: 'move', to: { x: 4, y: 1 } })
})

test('a robot can take an available shot after its last move was contested', () => {
  const arena = new Arena({ rows: ['.....'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 1, y: 0 })
  const target = Robot.spawn('target', { x: 4, y: 0 })
  const contestedTile = { x: 2, y: 0 }

  assert.deepEqual(selector.select(arena, [robot, target], robot, aggressive), { type: 'move', to: contestedTile })
  assert.deepEqual(selector.select(arena, [robot, target], robot, aggressive, { beat: 1, contestedTile }), {
    type: 'attack', targetId: 'target', weapon: 'laser',
  })
})

test('the last beat offers a firing position away from the tile the robot just left', () => {
  const arena = new Arena({ rows: ['.....', '.....'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 1, y: 0 })
  const target = Robot.spawn('target', { x: 3, y: 0 })
  const board = [robot, target]

  assert.deepEqual(selector.select(arena, board, robot, defensive, {
    beat: 2, movement: { roundBeatsLeft: 1, movedThisRound: false, attacksInPlace: 0, previousTile: { x: 0, y: 0 } },
  }), { type: 'move', to: { x: 1, y: 1 } })
})

test('a robot with no legal step can still fire on its movement beat', () => {
  const arena = new Arena({ rows: ['..'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 0, y: 0 })
  const target = Robot.spawn('target', { x: 1, y: 0 })

  assert.deepEqual(selector.select(arena, [robot, target], robot, defensive, {
    beat: 2, movement: { roundBeatsLeft: 1, movedThisRound: false, attacksInPlace: 2 },
  }), { type: 'attack', targetId: 'target', weapon: 'laser' })
})

test('a sniper without a round move repositions before starting a late charge', () => {
  const arena = new Arena({ rows: ['......', '......'], spawnPositions: [] })
  const robot = Robot.spawn('robot', { x: 1, y: 0 })
  const target = Robot.spawn('target', { x: 5, y: 0 })
  const plan = planner.plan({ ...DEFAULT_STRATEGY, preferredWeapon: 'sniper' })
  const movement = { roundBeatsLeft: 2, movedThisRound: false, attacksInPlace: 0 }

  assert.deepEqual(selector.select(arena, [robot, target], robot, plan, { beat: 1, movement }), {
    type: 'move', to: { x: 1, y: 1 },
  })
  const aiming = robot.withAim('target')
  assert.deepEqual(selector.select(arena, [aiming, target], aiming, plan, { beat: 1, movement }), {
    type: 'attack', targetId: 'target', weapon: 'sniper',
  })
})
