import type { Position } from './combatTypes.ts'
import { tileKey } from './grid.ts'

export interface ArenaDefinition {
  /** Rows from top to bottom, with '.' for floor, '#' for walls, and '~' for gaps. */
  readonly rows: readonly string[]
  readonly spawnPositions: readonly Position[]
}

export class Arena {
  readonly width: number
  readonly height: number
  readonly spawnPositions: readonly Position[]
  readonly #rows: readonly string[]

  constructor({ rows, spawnPositions }: ArenaDefinition) {
    const width = rows[0]?.length ?? 0
    if (!width || rows.some((row) => row.length !== width || /[^.#~]/.test(row))) {
      throw new RangeError('Arena rows must form a nonempty rectangle of floor and wall tiles with optional gaps')
    }

    this.#rows = [...rows]
    this.width = width
    this.height = rows.length

    const occupiedSpawns = new Set<string>()
    this.spawnPositions = Object.freeze(spawnPositions.map(({ x, y }) => {
      if (!this.isWalkable({ x, y })) {
        throw new RangeError(`Arena spawn (${x}, ${y}) must be on a floor tile`)
      }

      const key = tileKey({ x, y })
      if (occupiedSpawns.has(key)) {
        throw new RangeError(`Arena spawn (${x}, ${y}) appears more than once`)
      }

      occupiedSpawns.add(key)
      return Object.freeze({ x, y })
    }))
  }

  isInBounds({ x, y }: Position): boolean {
    return Number.isInteger(x) && x >= 0 && x < this.width
      && Number.isInteger(y) && y >= 0 && y < this.height
  }

  isWalkable(position: Position): boolean {
    return this.isInBounds(position) && this.#rows[position.y][position.x] === '.'
  }

  private blocksSight(position: Position): boolean {
    return !this.isInBounds(position) || this.#rows[position.y][position.x] === '#'
  }

  hasLineOfSight(from: Position, to: Position): boolean {
    if (!this.isWalkable(from) || !this.isWalkable(to)) return false

    const distanceX = Math.abs(to.x - from.x)
    const distanceY = Math.abs(to.y - from.y)
    const stepX = Math.sign(to.x - from.x)
    const stepY = Math.sign(to.y - from.y)
    let { x, y } = from
    let crossedColumns = 0
    let crossedRows = 0

    while (x !== to.x || y !== to.y) {
      // Compare the next grid crossings using integer arithmetic.
      const nextColumn = (2 * crossedColumns + 1) * distanceY
      const nextRow = (2 * crossedRows + 1) * distanceX

      if (nextColumn === nextRow) {
        // A ray through a corner needs both tiles beside the corner to be clear.
        if (this.blocksSight({ x: x + stepX, y }) || this.blocksSight({ x, y: y + stepY })) {
          return false
        }
      }

      if (nextColumn <= nextRow) {
        x += stepX
        crossedColumns++
      }
      if (nextRow <= nextColumn) {
        y += stepY
        crossedRows++
      }
      if (this.blocksSight({ x, y })) return false
    }

    return true
  }

  getWalkableNeighbors(position: Position): Position[] {
    if (!this.isWalkable(position)) return []

    const { x, y } = position
    const neighbors = [
      { x, y: y - 1 },
      { x: x + 1, y },
      { x, y: y + 1 },
      { x: x - 1, y },
    ]

    return neighbors.filter((neighbor) => this.isWalkable(neighbor))
  }
}
