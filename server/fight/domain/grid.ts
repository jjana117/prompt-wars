import type { Position } from './combatTypes.ts'

export function tileDistance(from: Position, to: Position): number {
  return Math.abs(from.x - to.x) + Math.abs(from.y - to.y)
}

export function tileKey({ x, y }: Position): string {
  return `${x},${y}`
}
