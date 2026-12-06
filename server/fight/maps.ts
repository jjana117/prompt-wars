import type { ArenaDefinition } from './domain/Arena.ts'
import type { Position } from './domain/combatTypes.ts'

/**
 * Multiplayer arenas: '.' floor, '#' wall (blocks movement and sight), '~' gap (blocks movement only).
 * Maps are small and deliberately irregular, without big holes in the middle. Fairness comes from the
 * spawns instead of symmetry: in every layout each robot is the same number of steps from its nearest
 * enemy (see tests/fight/maps.test.ts), and each map lists a spawn layout per player count it supports.
 */
export interface BattleMap {
  readonly name: string
  readonly rows: readonly string[]
  /** Spawn layouts keyed by player count. */
  readonly spawns: Readonly<Partial<Record<number, readonly Position[]>>>
}

export interface ChosenMap extends ArenaDefinition {
  readonly name: string
}

export const MIN_MAP_PLAYERS = 2
export const MAX_MAP_PLAYERS = 6

const at = (x: number, y: number): Position => ({ x, y })

// ---- 1v1 ----------------------------------------------------------------------------------------------

/** A cramped pile of scrap with holes punched through the floor. */
const SCRAPYARD: BattleMap = {
  name: 'Scrapyard',
  rows: [
    '..~..',
    '.#...',
    '...~.',
    '.~#..',
    '....#',
  ],
  spawns: { 2: [at(2, 1), at(3, 4)] },
}

/** Crumbling temple walls around a sunken floor. */
const RUINS: BattleMap = {
  name: 'Ruins',
  rows: [
    '....',
    '..#.',
    '.~~.',
    '.~..',
    '.#..',
  ],
  spawns: { 2: [at(2, 0), at(2, 4)] },
}

// ---- 3-4 players --------------------------------------------------------------------------------------

/** Machines scattered across a workshop floor, with a few broken floor panels. */
const WORKSHOP: BattleMap = {
  name: 'Workshop',
  rows: [
    '.~.....',
    '...##..',
    '.#...~.',
    '....#..',
    '##.....',
    '...#.~~',
    '~.....~',
    '~~..#..',
  ],
  spawns: {
    3: [at(1, 3), at(5, 3), at(4, 0)],
    4: [at(0, 2), at(5, 3), at(3, 0), at(3, 6)],
  },
}

/** Market stalls along little canals; the stalls give cover, the canals only block walking. */
const MARKET: BattleMap = {
  name: 'Market',
  rows: [
    '.~~...',
    '....#.',
    '.#.~~.',
    '..~...',
    '~...#.',
    '~.#...',
    '...~~~',
  ],
  spawns: {
    3: [at(1, 1), at(2, 4), at(5, 1)],
    4: [at(4, 5), at(0, 1), at(5, 0), at(1, 6)],
  },
}

/** Parked wagons split the yard into long lanes, good for long-range attacks, with gaps between the tracks. */
const TRAIN_YARD: BattleMap = {
  name: 'Train Yard',
  rows: [
    '...........',
    '.###..##.#.',
    '...........',
    '~~.#.~~..#.',
    '...........',
  ],
  spawns: {
    3: [at(7, 0), at(1, 0), at(4, 3)],
    4: [at(9, 2), at(6, 0), at(5, 4), at(2, 2)],
  },
}

// ---- 5-6 players: bigger versions of the 3-4 player maps -----------------------------------------------

/** The whole workshop floor. */
const BIG_WORKSHOP: BattleMap = {
  name: 'Big Workshop',
  rows: [
    '...~.....',
    '.#...##..',
    '...#...~.',
    '~.....#..',
    '..##.....',
    '.....#.~~',
    '.#~.....~',
    '...~..#..',
  ],
  spawns: {
    5: [at(8, 3), at(1, 5), at(5, 7), at(6, 0), at(4, 3)],
    6: [at(2, 2), at(7, 7), at(4, 5), at(5, 0), at(8, 2), at(0, 6)],
  },
}

/** The whole market, with more stalls and canals. */
const BIG_MARKET: BattleMap = {
  name: 'Big Market',
  rows: [
    '~...~~...',
    '..#....#.',
    '.~~.#.~~.',
    '.....~...',
    '.#.~...#.',
    '...~.#...',
    '~.....~~~',
  ],
  spawns: {
    5: [at(6, 1), at(3, 3), at(1, 0), at(5, 6), at(0, 5)],
    6: [at(3, 6), at(1, 3), at(8, 1), at(5, 2), at(2, 0), at(7, 5)],
  },
}

/** The whole train yard: four lanes of wagons. */
const BIG_TRAIN_YARD: BattleMap = {
  name: 'Big Train Yard',
  rows: [
    '...........',
    '.###..##.#.',
    '...........',
    '~~.#.~~..#.',
    '...........',
    '.#..###..#~',
    '...........',
    '.##.~..##..',
    '~..........',
  ],
  spawns: {
    5: [at(4, 1), at(8, 0), at(10, 3), at(7, 6), at(3, 5)],
    6: [at(3, 0), at(8, 2), at(9, 6), at(4, 8), at(1, 6), at(0, 2)],
  },
}

export const MAPS: readonly BattleMap[] = [
  SCRAPYARD, RUINS,
  WORKSHOP, MARKET, TRAIN_YARD,
  BIG_WORKSHOP, BIG_MARKET, BIG_TRAIN_YARD,
]

export function mapsForPlayers(playerCount: number): BattleMap[] {
  return MAPS.filter((map) => map.spawns[playerCount])
}

/** Picks a random map that fits the player count, and shuffles who starts where. */
export function pickMap(playerCount: number, random: () => number = Math.random): ChosenMap {
  const options = mapsForPlayers(playerCount)
  if (options.length === 0) throw new RangeError(`There is no arena for ${playerCount} players`)

  const map = options[Math.floor(random() * options.length)]
  const spawnPositions = [...map.spawns[playerCount]!]
  for (let i = spawnPositions.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[spawnPositions[i], spawnPositions[j]] = [spawnPositions[j], spawnPositions[i]]
  }
  return { name: map.name, rows: map.rows, spawnPositions }
}
