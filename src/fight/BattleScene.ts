import { Scene, type GameObjects, type Time } from 'phaser'
import { createArenaProjection, type ArenaProjection } from './arenaProjection.ts'
import { drawArena, drawRobot } from './arenaArt.ts'
import { arenaTheme } from './arenaTheme.ts'
import type { BattleFrame } from './battleView.ts'
import { WEAPON_EFFECTS, drawSlingshot, drawWeaponImpact, drawWeaponProp } from './weaponArt.ts'
import type { WeaponId } from '../../server/fight/domain/combatRules.ts'
import type { Position } from '../../server/fight/domain/combatTypes.ts'

const MOVE_DURATION = 250
const EFFECT_DEPTH = 800

interface RobotSprite {
  readonly container: GameObjects.Container
  readonly body: GameObjects.Graphics
  /** The player's mascot image, once its texture has loaded. */
  portrait?: GameObjects.Image
}

const PORTRAIT_Y = -30

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  readonly life: number
  readonly size: number
  readonly color: number
}

export class BattleScene extends Scene {
  readonly #rows: readonly string[]
  readonly #mapName: string
  readonly #reducedMotion: boolean
  readonly #project: ArenaProjection
  readonly #sprites = new Map<string, RobotSprite>()
  readonly #transientEffects = new Set<GameObjects.GameObject>()
  #particles: Particle[] = []
  #frame?: BattleFrame
  #effects?: GameObjects.Graphics
  #air?: GameObjects.Graphics
  #sparks?: GameObjects.Graphics
  #effectTimer?: Time.TimerEvent

  constructor(rows: readonly string[], mapName: string, reducedMotion: boolean) {
    super('battle')
    this.#rows = rows
    this.#mapName = mapName
    this.#reducedMotion = reducedMotion
    this.#project = createArenaProjection(rows)
  }

  create() {
    drawArena(this, this.#rows, this.#project, arenaTheme(this.#mapName))
    this.#air = this.add.graphics().setDepth(EFFECT_DEPTH - 2)
    this.#effects = this.add.graphics().setDepth(EFFECT_DEPTH)
    this.#sparks = this.add.graphics().setDepth(EFFECT_DEPTH + 1)
    if (this.#frame) this.#render(this.#frame, false)
  }

  show(frame: BattleFrame) {
    const nextBeat = this.#frame?.beat !== frame.beat
    const changed = nextBeat || this.#frame?.events !== frame.events
    this.#frame = frame
    if (this.#effects && changed) this.#render(frame, nextBeat && frame.beat > 0 && !this.#reducedMotion)
  }

  update(time: number, delta: number) {
    const air = this.#air
    const sparks = this.#sparks
    if (!air || !sparks || this.#reducedMotion) return

    const seconds = Math.min(delta, 50) / 1000
    air.clear()
    for (let i = 0; i < 34; i++) {
      const x = 14 + ((i * 131 + time * (0.007 + i % 3 * 0.003)) % 872)
      const y = 23 + (i * 67) % 470 + Math.sin(time / 1700 + i) * 11
      const opacity = 0.09 + (1 + Math.sin(time / 600 + i)) * 0.14
      air.fillStyle(i % 3 ? 0xc5c2f7 : 0x91dbe7, opacity).fillCircle(x, y, i % 5 ? 1.1 : 1.7)
    }

    let index = 0
    for (const sprite of this.#sprites.values()) {
      const bob = Math.sin(time / 490 + index * 2) * 1.65
      sprite.body.y = bob
      if (sprite.portrait) sprite.portrait.y = PORTRAIT_Y + bob * 1.6
      index++
    }

    sparks.clear()
    this.#particles = this.#particles.filter((particle) => {
      particle.age += seconds
      if (particle.age >= particle.life) return false

      particle.x += particle.vx * seconds
      particle.y += particle.vy * seconds
      particle.vy += seconds * 106
      const alpha = (1 - particle.age / particle.life) ** 2
      sparks.fillStyle(particle.color, alpha * 0.23).fillCircle(particle.x, particle.y, particle.size * 2.3)
      sparks.fillStyle(particle.color, alpha).fillRect(particle.x, particle.y, particle.size, particle.size)
      return true
    })
  }

  #render(frame: BattleFrame, animate: boolean) {
    const effects = this.#effects
    if (!effects) return

    this.#effectTimer?.remove()
    this.tweens.killTweensOf(effects)
    effects.clear().setAlpha(1)
    if (frame.beat === 0) this.#clearTransientEffects()

    let moved = false
    for (const robot of frame.robots) {
      const { x, y } = this.#project(robot.position)
      let sprite = this.#sprites.get(robot.id)
      if (!sprite) {
        const body = this.add.graphics()
        sprite = { body, container: this.add.container(x, y, [body]).setDepth(y + 0.5) }
        this.#sprites.set(robot.id, sprite)
        if (robot.portrait) this.#loadPortrait(robot.id, robot.portrait, sprite)
      }

      const { container, body } = sprite
      this.tweens.killTweensOf(container)
      drawRobot(body, robot, Boolean(sprite.portrait))
      container.setAlpha(robot.hp > 0 ? 1 : 0.34)
      if (animate && (container.x !== x || container.y !== y)) {
        moved = true
        this.#burst(container.x, container.y - 5, robot.color, 9, 66)
        this.tweens.add({
          targets: container, x, y, duration: MOVE_DURATION, ease: 'Cubic.easeOut',
          onUpdate: () => container.setDepth(container.y + 0.5),
        })
      } else {
        container.setPosition(x, y).setDepth(y + 0.5)
      }
    }

    if (moved) {
      this.#effectTimer = this.time.delayedCall(MOVE_DURATION, () => this.#drawBeat(effects, frame, animate))
    } else {
      this.#drawBeat(effects, frame, animate)
    }
  }

  /** Shows the mascot image instead of the default robot body once its texture is ready. */
  #loadPortrait(robotId: string, dataUrl: string, sprite: RobotSprite) {
    const key = `portrait-${robotId}`
    const attach = () => {
      if (sprite.portrait || !this.#sprites.has(robotId)) return
      sprite.portrait = this.add.image(0, PORTRAIT_Y, key).setDisplaySize(54, 63)
      sprite.container.add(sprite.portrait)
      if (this.#frame) this.#render(this.#frame, false)
    }
    if (this.textures.exists(key)) {
      attach()
      return
    }
    this.textures.once(`addtexture-${key}`, attach)
    this.textures.addBase64(key, dataUrl)
  }

  #drawBeat(effects: GameObjects.Graphics, frame: BattleFrame, animate: boolean) {
    let shake = false
    const impactTimes = new Map<string, number>()
    for (const event of frame.events) {
      if (event.type !== 'attack' || event.outcome !== 'hit') continue
      const duration = WEAPON_EFFECTS[event.weapon].duration
      impactTimes.set(event.targetId, Math.max(impactTimes.get(event.targetId) ?? 0, duration))
    }
    for (const event of frame.events) {
      const sprite = this.#sprites.get(event.robotId)?.container
      if (!sprite) continue
      const color = frame.robots.find((robot) => robot.id === event.robotId)?.color ?? 0xffffff

      switch (event.type) {
        case 'shielded':
          effects.fillStyle(0x72e7ff, 0.13).fillEllipse(sprite.x, sprite.y - 25, 77, 91)
          effects.lineStyle(2, 0x9af4ff, 0.9).strokeEllipse(sprite.x, sprite.y - 25, 77, 91)
          effects.lineStyle(2, 0x70d7fd, 0.48).strokeEllipse(sprite.x, sprite.y - 5, 86, 36)
          if (animate) this.#burst(sprite.x, sprite.y - 20, 0x92edff, 15, 77)
          break
        case 'attack': {
          const { weapon, outcome, impact } = event
          const target = this.#sprites.get(event.targetId)?.container
          const hit = outcome === 'hit'
          const from = { x: sprite.x, y: sprite.y - 31 }
          const to = hit && target ? { x: target.x, y: target.y - 28 } : impact && this.#project(impact)
          if (!to) {
            if (animate) this.#burst(from.x, from.y, WEAPON_EFFECTS[weapon].color, 6, 55)
            break
          }

          const direction = from.x <= to.x ? 1 : -1
          if (weapon === 'slingshot') drawSlingshot(effects, { x: from.x + 21 * direction, y: from.y }, direction)
          if (animate) {
            this.#animateWeapon(weapon, from, to, hit)
          } else {
            drawWeaponProp(effects, weapon, { x: to.x - 12 * direction, y: to.y - 8 })
            drawWeaponImpact(effects, weapon, to, hit)
          }
          break
        }
        case 'damaged':
          if (animate) this.#showDamage(sprite.x, sprite.y - 54, event.amount, impactTimes.get(event.robotId) ?? 0)
          break
        case 'knocked-out':
          effects.fillStyle(color, 0.19).fillCircle(sprite.x, sprite.y - 27, 34)
          if (animate) this.#burst(sprite.x, sprite.y - 29, color, 34, 170)
          shake = true
          break
      }
    }

    if (animate) {
      if (shake) this.cameras.main.shake(125, 0.0024)
      this.tweens.add({ targets: effects, alpha: 0, delay: 150, duration: 335, ease: 'Quad.easeOut' })
    }
  }

  #animateWeapon(weapon: WeaponId, from: Position, to: Position, hit: boolean) {
    const { color, duration } = WEAPON_EFFECTS[weapon]
    const deltaX = to.x - from.x
    const deltaY = to.y - from.y
    const direction = deltaX < 0 ? -1 : 1
    const angle = Math.atan2(deltaY, deltaX)
    const prop = Object.assign(this.add.graphics().setDepth(EFFECT_DEPTH + 1), { flightProgress: 0 })
    drawWeaponProp(prop, weapon)
    this.#transientEffects.add(prop)

    const place = (progress: number) => {
      const arc = Math.sin(Math.PI * progress)
      const x = from.x + deltaX * progress
      const y = from.y + deltaY * progress
      switch (weapon) {
        case 'pan':
          prop.setPosition(x - 18 * (1 - progress) * direction, y - 36 * arc)
          prop.setRotation(angle + direction * (progress - 1) * 2.1)
          break
        case 'slingshot':
          prop.setPosition(x + (1 - progress) * 21 * direction, y - 7 * arc)
          prop.setRotation(angle)
          break
        case 'paper-plane':
          prop.setPosition(x, y - 66 * arc)
          prop.setRotation(angle - direction * Math.cos(Math.PI * progress) * 0.58)
          break
      }
    }

    place(0)
    this.tweens.add({
      targets: prop, flightProgress: 1, duration,
      onUpdate: () => place(prop.flightProgress),
      onComplete: () => {
        this.#destroyEffect(prop)
        const impact = this.add.graphics().setDepth(EFFECT_DEPTH + 1)
        drawWeaponImpact(impact, weapon, to, hit)
        this.#transientEffects.add(impact)
        this.tweens.add({ targets: impact, alpha: 0, duration: 260, onComplete: () => this.#destroyEffect(impact) })
        if (weapon === 'pan') this.cameras.main.shake(125, 0.0024)
        if (hit) this.#burst(to.x, to.y, color, weapon === 'pan' ? 21 : 8, weapon === 'pan' ? 145 : 76)
      },
    })
  }

  #showDamage(x: number, y: number, amount: number, delay: number) {
    const label = this.add.text(x, y, `−${amount}`, {
      color: '#fff1fb', fontFamily: 'monospace', fontSize: '22px', fontStyle: 'bold',
      stroke: '#161123', strokeThickness: 5,
    }).setOrigin(0.5).setDepth(EFFECT_DEPTH + 2).setVisible(!delay)
    this.#transientEffects.add(label)
    this.tweens.add({
      targets: label, y: y - 33, alpha: 0, duration: 710, delay, ease: 'Cubic.easeOut',
      onStart: () => label.setVisible(true),
      onComplete: () => this.#destroyEffect(label),
    })
  }

  #burst(x: number, y: number, color: number, count: number, speed: number) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * 2 * Math.PI
      const velocity = (0.35 + Math.random() * 0.65) * speed
      this.#particles.push({
        x, y, color, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity - 23,
        age: 0, life: 0.27 + Math.random() * 0.43, size: 1 + Math.random() * 2.9,
      })
    }
    this.#particles = this.#particles.slice(-180)
  }

  #destroyEffect(effect: GameObjects.GameObject) {
    this.#transientEffects.delete(effect)
    effect.destroy()
  }

  #clearTransientEffects() {
    this.#particles = []
    for (const effect of this.#transientEffects) {
      this.tweens.killTweensOf(effect)
      effect.destroy()
    }
    this.#transientEffects.clear()
  }
}
