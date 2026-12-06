import type { GameObjects } from 'phaser'
import type { Position } from '../../server/fight/domain/combatTypes.ts'
import type { WeaponId } from '../../server/fight/domain/combatRules.ts'

export const WEAPON_EFFECTS = {
  pan: { color: 0xffbd67, duration: 220 },
  slingshot: { color: 0xbfa2ff, duration: 235 },
  'paper-plane': { color: 0xc6f4ff, duration: 480 },
} as const satisfies Record<WeaponId, { color: number; duration: number }>

export function drawWeaponProp(art: GameObjects.Graphics, weapon: WeaponId, { x, y }: Position = { x: 0, y: 0 }) {
  const { color } = WEAPON_EFFECTS[weapon]
  switch (weapon) {
    case 'pan':
      art.fillStyle(0x322438).fillRoundedRect(x - 30, y - 3, 21, 6, 3)
      art.lineStyle(1.5, color).strokeRoundedRect(x - 30, y - 3, 21, 6, 3)
      art.fillStyle(0x393948).fillCircle(x, y, 13)
      art.lineStyle(2, 0xffe6b5).strokeCircle(x, y, 13)
      art.fillStyle(0x61657b).fillEllipse(x - 3, y - 5, 12, 4)
      break
    case 'slingshot':
      art.lineStyle(2, color, 0.4).lineBetween(x - 19, y, x - 4, y)
      art.fillStyle(0xce9eff, 0.4).fillCircle(x, y, 8)
      art.fillStyle(0xf7e8ff).fillCircle(x, y, 4.5)
      break
    case 'paper-plane':
      art.fillStyle(0xf6fdff).fillTriangle(x + 19, y, x - 15, y - 13, x - 7, y)
      art.fillStyle(color).fillTriangle(x + 19, y, x - 14, y + 10, x - 7, y)
      art.fillStyle(0x76adce).fillTriangle(x + 19, y, x - 7, y, x - 2, y + 7)
      art.lineStyle(1.3, 0x4d7597).lineBetween(x - 7, y, x + 19, y)
      break
  }
}

export function drawSlingshot(art: GameObjects.Graphics, { x, y }: Position, direction: number) {
  art.lineStyle(5, 0xf2ae73).lineBetween(x - 13 * direction, y, x, y)
  art.lineBetween(x, y, x + 9 * direction, y - 9)
  art.lineBetween(x, y, x + 9 * direction, y + 9)
  art.lineStyle(2, 0xe1bbff).lineBetween(x + 9 * direction, y - 9, x - 7 * direction, y)
  art.lineBetween(x - 7 * direction, y, x + 9 * direction, y + 9)
}

export function drawWeaponImpact(art: GameObjects.Graphics, weapon: WeaponId, { x, y }: Position, hit: boolean) {
  const { color } = WEAPON_EFFECTS[weapon]
  if (weapon === 'pan') {
    art.fillStyle(color, 0.22).fillCircle(x, y, 27)
    for (let ray = 0; ray < 6; ray++) {
      const angle = ray * Math.PI / 3 + 0.2
      art.lineStyle(3, color, 0.95).lineBetween(
        x + Math.cos(angle) * 15, y + Math.sin(angle) * 15,
        x + Math.cos(angle) * 28, y + Math.sin(angle) * 28,
      )
    }
  } else if (weapon === 'slingshot') {
    art.fillStyle(0xffe3ff, 0.94).fillCircle(x, y, 5)
    art.lineStyle(2, color, 0.8).strokeCircle(x, y, 11)
  } else {
    art.lineStyle(1.6, color, 0.65).strokeEllipse(x, y, 25, 12)
    if (hit) art.fillStyle(0xf6fdff, 0.9).fillTriangle(x - 4, y - 6, x + 8, y, x - 4, y + 5)
  }
}
