import type { GameObjects } from 'phaser'
import type { Position } from '../../server/fight/domain/combatTypes.ts'
import type { WeaponId } from '../../server/fight/domain/combatRules.ts'

export const WEAPON_EFFECT_COLOR: Record<WeaponId, number> = {
  bomb: 0xffa568,
  laser: 0xb787ff,
  sniper: 0xb2efff,
}

export function drawSniperAim(art: GameObjects.Graphics, from: Position, to: Position) {
  const color = WEAPON_EFFECT_COLOR.sniper
  art.lineStyle(1, color, 0.4).lineBetween(from.x, from.y, to.x, to.y)
  art.lineStyle(2, color, 0.9).strokeCircle(to.x, to.y, 19)
  art.strokeCircle(to.x, to.y, 11)
  art.lineBetween(to.x - 25, to.y, to.x - 14, to.y)
  art.lineBetween(to.x + 14, to.y, to.x + 25, to.y)
  art.lineBetween(to.x, to.y - 25, to.x, to.y - 14)
  art.lineBetween(to.x, to.y + 14, to.x, to.y + 25)
}

export function drawWeaponHit(art: GameObjects.Graphics, weapon: WeaponId, from: Position, to: Position) {
  const color = WEAPON_EFFECT_COLOR[weapon]

  switch (weapon) {
    case 'bomb': {
      art.fillStyle(color, 0.46).fillEllipse(to.x, to.y - 11, 66, 52)
      art.fillStyle(0xff6e36, 0.87).fillCircle(to.x + 17, to.y - 17, 15)
      art.fillStyle(0xffc271, 0.94).fillCircle(to.x - 12, to.y - 26, 18)
      art.fillStyle(0xfff4cb, 0.96).fillCircle(to.x + 1, to.y - 15, 10)
      break
    }
    case 'laser':
      art.lineStyle(19, color, 0.18).lineBetween(from.x, from.y, to.x, to.y)
      art.lineStyle(8, color, 0.92).lineBetween(from.x, from.y, to.x, to.y)
      art.lineStyle(2, 0xf8ebff, 0.98).lineBetween(from.x, from.y, to.x, to.y)
      art.fillStyle(color, 0.7).fillRoundedRect(to.x - 6, to.y - 11, 12, 22, 2)
      break
    case 'sniper': {
      const dx = to.x - from.x
      const dy = to.y - from.y
      for (let step = 0; step < 1; step += 0.14) {
        const end = Math.min(1, step + 0.07)
        art.lineStyle(1.5, color, 0.65).lineBetween(from.x + dx * step, from.y + dy * step,
          from.x + dx * end, from.y + dy * end)
      }
      art.fillStyle(0xeaffff).fillCircle(to.x, to.y, 4)
      art.lineStyle(1, color, 0.8).strokeCircle(to.x, to.y, 10)
      break
    }
  }
}
