import type { GameObjects, Scene } from 'phaser'
import { VOID_TILE, type Position } from '../../server/fight/domain/combatTypes.ts'
import type { ArenaProjection } from './arenaProjection.ts'
import type { FighterView } from './battleView.ts'

type Graphics = GameObjects.Graphics

function shape(graphics: Graphics, color: number, points: readonly Position[], alpha = 1) {
  graphics.fillStyle(color, alpha)
  graphics.beginPath()
  graphics.moveTo(points[0].x, points[0].y)
  for (const point of points.slice(1)) graphics.lineTo(point.x, point.y)
  graphics.closePath().fillPath()
}

function edge(graphics: Graphics, color: number, a: Position, b: Position, width = 1, alpha = 1) {
  graphics.lineStyle(width, color, alpha).lineBetween(a.x, a.y, b.x, b.y)
}

function shift(point: Position, y: number): Position {
  return { x: point.x, y: point.y + y }
}

function corners(project: ArenaProjection, left: number, top: number, right: number, bottom: number) {
  return [project({ x: left, y: top }), project({ x: right, y: top }),
    project({ x: right, y: bottom }), project({ x: left, y: bottom })] as const
}

export function drawArena(scene: Scene, rows: readonly string[], project: ArenaProjection) {
  const floor = scene.add.graphics()
  const empty = (x: number, y: number) => (rows[y]?.[x] ?? VOID_TILE) === VOID_TILE

  rows.forEach((row, y) => {
    for (let x = 1; x < row.length - 1; x++) {
      if (row[x] !== VOID_TILE) continue
      const insideRow = Array.from(row.slice(0, x)).some((tile) => tile !== VOID_TILE)
        && Array.from(row.slice(x + 1)).some((tile) => tile !== VOID_TILE)
      const insideColumn = rows.slice(0, y).some((_, rowIndex) => !empty(x, rowIndex))
        && rows.slice(y + 1).some((_, rowIndex) => !empty(x, y + 1 + rowIndex))
      if (!insideRow || !insideColumn) continue

      const glow = project({ x, y })
      floor.fillStyle(0xaf1df5, 0.12).fillEllipse(glow.x, glow.y + 8, 84, 41)
      const from = project({ x: x - 0.2, y: y + 0.3 })
      const to = project({ x: x + 0.24, y: y + 0.3 })
      edge(floor, 0x07c3f2, shift(from, 9), shift(to, 9), 2, 0.38)
    }
  })

  rows.forEach((row, y) => {
    Array.from(row).forEach((tile, x) => {
      if (tile === VOID_TILE) return

      const tileCorners = corners(project, x - 0.49, y - 0.49, x + 0.49, y + 0.49)
      const [top, right, front, left] = tileCorners
      if (empty(x + 1, y)) shape(floor, 0x42335b, [right, front, shift(front, 23), shift(right, 23)])
      if (empty(x, y + 1)) shape(floor, 0x302346, [front, left, shift(left, 23), shift(front, 23)])

      const metal = (x * 7 + y * 11) % 9
      const inUpperLane = y < 2 && x > 5
      const inLowerLane = (y === 5 && x >= 5) || (y === 6 && x >= 3)
      const color = inUpperLane ? 0x7a6fc8 : inLowerLane ? 0x925a84 : metal < 3 ? 0xb4b8d4 : 0x929ab7
      shape(floor, color, tileCorners)
      if (!empty(x, y - 1)) edge(floor, 0xdde3ff, top, right, 1, 0.5)
      if (!empty(x - 1, y)) edge(floor, 0xdde3ff, top, left, 1, 0.5)

      const center = project({ x, y })
      if (tile === '.' && metal < 2) {
        const a = project({ x: x - 0.22, y: y + 0.28 })
        const b = project({ x: x + 0.18, y: y + 0.28 })
        edge(floor, inLowerLane ? 0xffa6cc : inUpperLane ? 0xaee9ff : 0xedeffe, a, b, 3, 0.9)
      } else {
        floor.fillStyle(0x526483, 0.3).fillEllipse(center.x, center.y, 4, 2)
      }

      if (tile === '#') drawWall(scene, project, x, y)
    })
  })
}

function drawWall(scene: Scene, project: ArenaProjection, x: number, y: number) {
  const center = project({ x, y })
  const wall = scene.add.graphics().setDepth(center.y)
  const [back, right, front, left] = corners(project, x - 0.31, y - 0.31, x + 0.31, y + 0.31)
  const height = (x + y) % 3 === 1 ? 49 : 31
  const rim = [back, right, front, left].map((point) => shift(point, -height))
  const [backTop, rightTop, frontTop, leftTop] = rim

  wall.fillStyle(0x0d1320, 0.63).fillEllipse(center.x + 3, center.y + 6, 69, 31)
  shape(wall, 0x201131, [leftTop, frontTop, front, left])
  shape(wall, 0x3c2254, [frontTop, rightTop, right, front])
  shape(wall, 0x463569, rim)
  edge(wall, 0xfe2857, leftTop, frontTop, 2)
  edge(wall, 0xfc801d, frontTop, rightTop, 2)
  edge(wall, 0x7c65a5, backTop, leftTop)
  if (height > 31) edge(wall, 0xfc801d, shift(front, -14), shift(right, -14), 2, 0.72)

  for (let stripe = -1; stripe <= 1; stripe++) {
    const start = project({ x: x + stripe * 0.12 - 0.1, y: y + 0.16 })
    const end = project({ x: x + stripe * 0.12 - 0.1, y: y - 0.16 })
    edge(wall, 0xc891bf, shift(start, -height), shift(end, -height), 2, 0.82)
  }
}

/** Draws a robot's base, health bar and sniper aim. With `portrait`, the body is left out (an image is shown instead). */
export function drawRobot(sprite: Graphics, { color, hp, maxHp, aimedAt }: FighterView, portrait = false) {
  sprite.clear()

  sprite.fillStyle(0x080a13, 0.71).fillEllipse(0, -3, 52, 22)
  sprite.lineStyle(2, color, 0.67).strokeEllipse(0, -3, 55, 25)
  sprite.fillStyle(0x141624).fillRoundedRect(-22, -19, 44, 17, 5)
  sprite.fillStyle(0x493654).fillRoundedRect(-20, -23, 40, 15, 4)
  sprite.fillStyle(color, 0.68).fillRoundedRect(-19, -12, 8, 3, 1)
  sprite.fillRoundedRect(12, -12, 7, 3, 1)

  if (!portrait) {
    shape(sprite, color, [{ x: -25, y: -46 }, { x: -3, y: -57 }, { x: 26, y: -47 }, { x: 4, y: -35 }])
    shape(sprite, 0x392548, [{ x: -25, y: -46 }, { x: 4, y: -35 }, { x: 4, y: -15 }, { x: -25, y: -25 }])
    shape(sprite, 0xeee5f4, [{ x: 4, y: -35 }, { x: 26, y: -47 }, { x: 26, y: -27 }, { x: 4, y: -15 }])
    edge(sprite, color, { x: -25, y: -46 }, { x: 4, y: -35 }, 2)
    edge(sprite, color, { x: 4, y: -35 }, { x: 26, y: -47 }, 2, 0.8)

    shape(sprite, 0x111323, [{ x: -20, y: -39 }, { x: -1, y: -32 }, { x: -1, y: -23 }, { x: -20, y: -29 }])
    edge(sprite, color, { x: -16, y: -33 }, { x: -7, y: -30 }, 3)
    edge(sprite, 0x503964, { x: 10, y: -31 }, { x: 19, y: -36 }, 2, 0.9)
  }
  if (aimedAt) {
    sprite.fillStyle(0x07c3f2, 0.35).fillCircle(3, -55, 10)
    sprite.fillStyle(0xb2efff).fillCircle(3, -55, 4)
  }

  sprite.fillStyle(0x0a0c16).fillRoundedRect(-23, 10, 46, 6, 2)
  if (hp > 0) sprite.fillStyle(color).fillRoundedRect(-22, 11, 44 * hp / maxHp, 4, 2)
}
