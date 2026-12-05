import type { ArenaDefinition } from './domain/Arena.ts'

/**
 * The multiplayer arena: '.' floor, '#' wall (blocks movement and sight), '~' gap.
 * The first two spawns match the combat preview, so 1v1 fights play like the tuned preview.
 */
export const SWITCHYARD: ArenaDefinition = {
  rows: [
    '~~~~.....~~',
    '~~....#....',
    '.......~...',
    '.#...~~~#..',
    '....#~~....',
    '~...~......',
    '~~.....~~~.',
  ],
  spawnPositions: [
    { x: 3, y: 3 },
    { x: 6, y: 2 },
    { x: 2, y: 5 },
    { x: 9, y: 1 },
  ],
}
