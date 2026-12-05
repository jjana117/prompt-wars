import { VOID_TILE, type Position } from '../../server/fight/domain/combatTypes.ts'

export const ARENA_WIDTH = 900
export const ARENA_HEIGHT = 555

export function createArenaProjection(rows: readonly string[]) {
  const tiles = rows.flatMap((row, y) => Array.from(row).flatMap((tile, x) =>
    tile === VOID_TILE ? [] : [{ x, y }],
  ))
  const horizontal = tiles.length ? tiles.map(({ x, y }) => x - y * 0.63) : [0]
  const vertical = tiles.length ? tiles.map(({ x, y }) => x * 0.25 + y * 0.62) : [0]
  const left = Math.min(...horizontal)
  const right = Math.max(...horizontal)
  const back = Math.min(...vertical)
  const front = Math.max(...vertical)
  const scale = Math.min(78, (ARENA_WIDTH - 45) / (right - left + 1.63),
    (ARENA_HEIGHT - 104) / (front - back + 0.87))
  const originX = ARENA_WIDTH / 2 - (left + right) * scale / 2
  const originY = ARENA_HEIGHT / 2 + 16 - (back + front) * scale / 2

  return ({ x, y }: Position): Position => ({
    x: originX + (x - y * 0.63) * scale,
    y: originY + (x * 0.25 + y * 0.62) * scale,
  })
}

export type ArenaProjection = ReturnType<typeof createArenaProjection>
