import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Arena } from '../../server/fight/domain/Arena.ts'
import type { Position } from '../../server/fight/domain/combatTypes.ts'
import { tileDistance, tileKey } from '../../server/fight/domain/grid.ts'
import { WEAPON_STATS } from '../../server/fight/domain/combatRules.ts'
import { MAPS, MAX_MAP_PLAYERS, MIN_MAP_PLAYERS, mapsForPlayers, pickMap } from '../../server/fight/maps.ts'

/** Walking distance (in steps) from a tile to every reachable tile. */
function stepsFrom(arena: Arena, start: Position): Map<string, number> {
  const steps = new Map([[tileKey(start), 0]])
  const queue = [start]
  for (let tile = queue.shift(); tile; tile = queue.shift()) {
    for (const neighbor of arena.getWalkableNeighbors(tile)) {
      if (steps.has(tileKey(neighbor))) continue
      steps.set(tileKey(neighbor), steps.get(tileKey(tile))! + 1)
      queue.push(neighbor)
    }
  }
  return steps
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values)

/** Sizes of the groups of gap tiles that don't touch the map's edge (holes in the floor). */
function holeSizes(rows: readonly string[]): number[] {
  const seen = new Set<string>()
  const sizes: number[] = []
  rows.forEach((row, y) => [...row].forEach((tile, x) => {
    if (tile !== '~' || seen.has(tileKey({ x, y }))) return
    let size = 0
    let touchesEdge = false
    const stack = [{ x, y }]
    seen.add(tileKey({ x, y }))
    for (let gap = stack.pop(); gap; gap = stack.pop()) {
      size++
      if (gap.x === 0 || gap.y === 0 || gap.x === row.length - 1 || gap.y === rows.length - 1) touchesEdge = true
      for (const next of [{ x: gap.x + 1, y: gap.y }, { x: gap.x - 1, y: gap.y }, { x: gap.x, y: gap.y + 1 }, { x: gap.x, y: gap.y - 1 }]) {
        if (rows[next.y]?.[next.x] !== '~' || seen.has(tileKey(next))) continue
        seen.add(tileKey(next))
        stack.push(next)
      }
    }
    if (!touchesEdge) sizes.push(size)
  }))
  return sizes
}

test('each player count has its own set of maps', () => {
  assert.equal(mapsForPlayers(2).length, 2)
  assert.equal(mapsForPlayers(3).length, 3)
  assert.equal(mapsForPlayers(4).length, 3)
  assert.equal(mapsForPlayers(5).length, 3)
  assert.equal(mapsForPlayers(6).length, 3)
  assert.deepEqual(mapsForPlayers(3), mapsForPlayers(4))
  assert.deepEqual(mapsForPlayers(5), mapsForPlayers(6))
  assert.equal(mapsForPlayers(MIN_MAP_PLAYERS - 1).length, 0)
  assert.equal(mapsForPlayers(MAX_MAP_PLAYERS + 1).length, 0)
  assert.equal(new Set(MAPS.map((map) => map.name)).size, MAPS.length)
})

for (const map of MAPS) {
  test(`${map.name} is small, fully connected and has fair starts`, () => {
    const { rows } = map
    const arena = new Arena({ rows, spawnPositions: [] })
    const floor = rows.flatMap((row, y) => [...row].flatMap((tile, x) => (tile === '.' ? [{ x, y }] : [])))
    assert.ok(arena.width <= 11 && arena.height <= 9, 'maps stay small so fights start quickly')
    assert.equal(stepsFrom(arena, floor[0]).size, floor.length, 'every floor tile should be reachable')
    assert.ok(holeSizes(rows).every((size) => size <= 3), 'no big holes in the middle of the map')

    for (const [count, spawns] of Object.entries(map.spawns)) {
      const label = `${map.name} ${count}p`
      assert.equal(spawns!.length, Number(count))
      new Arena({ rows, spawnPositions: spawns! }) // throws on walls, gaps and duplicates

      const enemySteps = spawns!.map((from) => {
        const steps = stepsFrom(arena, from)
        return spawns!.filter((to) => to !== from).map((to) => steps.get(tileKey(to))!).sort((a, b) => a - b)
      })
      const nearest = enemySteps.map((steps) => steps[0])
      // Fights start within a few beats, and nobody is closer to an enemy than anyone else.
      assert.ok(Math.min(...nearest) >= 5 && Math.max(...nearest) <= 6, `${label}: nearest enemy is ${nearest}`)
      assert.equal(spread(nearest), 0, `${label}: nearest enemy is ${nearest}`)
      if (Number(count) > 2) {
        const second = enemySteps.map((steps) => steps[1])
        assert.ok(spread(second) <= 3, `${label}: second-nearest enemy is ${second}`)
      }

      for (const [i, a] of spawns!.entries()) {
        for (const b of spawns!.slice(i + 1)) {
          // Nobody can be shot before taking a step.
          const distance = tileDistance(a, b)
          const exposed = distance <= WEAPON_STATS['paper-plane'].range && arena.hasLineOfSight(a, b)
          assert.ok(distance > WEAPON_STATS.slingshot.range && !exposed, `${label}: spawns ${tileKey(a)} and ${tileKey(b)} start in range`)
        }
      }
    }
  })
}

test('pickMap picks a map for the player count and uses all of its spawns', () => {
  for (let players = MIN_MAP_PLAYERS; players <= MAX_MAP_PLAYERS; players++) {
    const names = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const chosen = pickMap(players)
      names.add(chosen.name)
      const map = MAPS.find((candidate) => candidate.name === chosen.name)!
      assert.equal(chosen.rows, map.rows)
      assert.deepEqual(
        [...chosen.spawnPositions].map(tileKey).sort(),
        map.spawns[players]!.map(tileKey).sort(),
      )
    }
    assert.equal(names.size, mapsForPlayers(players).length, `every ${players}-player map should come up`)
  }
  assert.throws(() => pickMap(7), /no arena for 7 players/)
})

test('pickMap is driven by the random source', () => {
  assert.equal(pickMap(2, () => 0).name, 'Scrapyard')
  assert.equal(pickMap(2, () => 0.99).name, 'Ruins')
})
