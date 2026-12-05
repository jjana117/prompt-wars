import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Arena, type ArenaDefinition } from '../../server/fight/domain/Arena.ts'
import { Robot } from '../../server/fight/domain/Robot.ts'

const testMap: ArenaDefinition = {
  rows: ['.....', '..#..', '.....'],
  spawnPositions: [{ x: 1, y: 1 }, { x: 3, y: 1 }],
}

test('robots spawn on distinct floor tiles with equal health', () => {
  const arena = new Arena(testMap)
  const left = Robot.spawn('left', arena.spawnPositions[0])
  const right = Robot.spawn('right', arena.spawnPositions[1])

  assert.notDeepEqual(left.position, right.position)
  assert.ok(arena.isWalkable(left.position))
  assert.ok(arena.isWalkable(right.position))
  assert.equal(left.hp, 10)
  assert.equal(right.hp, 10)
})

test('movement candidates are cardinal neighbors on floor within the arena', () => {
  const arena = new Arena(testMap)

  assert.deepEqual(arena.getWalkableNeighbors({ x: 1, y: 1 }), [
    { x: 1, y: 0 },
    { x: 1, y: 2 },
    { x: 0, y: 1 },
  ])
  assert.deepEqual(arena.getWalkableNeighbors({ x: 0, y: 0 }), [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ])
  assert.deepEqual(arena.getWalkableNeighbors({ x: 2, y: 1 }), [])
  assert.equal(arena.isInBounds({ x: 1.5, y: 1 }), false)
})

test('arena rejects malformed maps and invalid spawn tiles', () => {
  assert.throws(() => new Arena({ ...testMap, rows: ['..', '.'] }), RangeError)
  assert.throws(() => new Arena({ ...testMap, rows: ['..x..'] }), /floor and wall/)
  assert.throws(() => new Arena({ ...testMap, spawnPositions: [{ x: 2, y: 1 }] }), /floor tile/)
  assert.throws(() => new Arena({ ...testMap, spawnPositions: [{ x: 5, y: 0 }] }), /floor tile/)
  assert.throws(() => new Arena({ ...testMap, spawnPositions: [{ x: 1, y: 1 }, { x: 1, y: 1 }] }), /more than once/)
})

test('damage preserves the previous robot state and clamps health at zero', () => {
  const robot = Robot.spawn('left', testMap.spawnPositions[0])
  const injured = robot.takeDamage(3)
  const eliminated = injured.takeDamage(20)

  assert.equal(robot.hp, 10)
  assert.equal(injured.hp, 7)
  assert.equal(injured.id, robot.id)
  assert.deepEqual(injured.position, robot.position)
  assert.equal(injured.isAlive, true)
  assert.equal(eliminated.hp, 0)
  assert.equal(eliminated.isAlive, false)
  assert.throws(() => robot.takeDamage(-1), RangeError)
})
