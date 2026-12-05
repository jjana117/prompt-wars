import type { Position } from './combatTypes.ts'

export function tileDistance(from: Position, to: Position): number {
  return Math.abs(from.x - to.x) + Math.abs(from.y - to.y)
}

export function tileKey({ x, y }: Position): string {
  return `${x},${y}`
}

export function isBetween(from: Position, to: Position, point: Position): boolean {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const px = point.x - from.x
  const py = point.y - from.y
  const dot = dx * px + dy * py
  return dx * py === dy * px && dot > 0 && dot < dx * dx + dy * dy
}
