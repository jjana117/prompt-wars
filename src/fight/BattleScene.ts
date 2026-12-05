import { Scene, type GameObjects, type Time } from 'phaser'
import { createArenaProjection, type ArenaProjection } from './arenaProjection.ts'
import { drawArena, drawRobot } from './arenaArt.ts'
import type { BattleFrame } from './battleView.ts'
import { WEAPON_EFFECT_COLOR, drawSniperAim, drawWeaponHit } from './weaponArt.ts'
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

  constructor(rows: readonly string[], reducedMotion: boolean) {
    super('battle')
    this.#rows = rows
    this.#reducedMotion = reducedMotion
    this.#project = createArenaProjection(rows)
  }

  create() {
    drawArena(this, this.#rows, this.#project)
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
    const lobbedBomb = frame.events.some((event) => event.type === 'attack' && event.weapon === 'bomb' && event.impact)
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
          const target = this.#sprites.get(event.targetId)?.container
          const weaponColor = WEAPON_EFFECT_COLOR[event.weapon]
          if (event.weapon === 'bomb' && event.impact) {
            const from = { x: sprite.x, y: sprite.y - 29 }
            const to = this.#project(event.impact)
            if (animate) this.#tossBomb(from, to, weaponColor)
            else drawWeaponHit(effects, 'bomb', from, to)
          } else if (event.outcome === 'charging' && target) {
            drawSniperAim(effects, { x: sprite.x, y: sprite.y - 36 }, { x: target.x, y: target.y - 32 })
            if (animate) this.#burst(sprite.x, sprite.y - 36, weaponColor, 6, 36)
          } else if (event.outcome === 'hit' && target) {
            const offset = sprite.x < target.x ? -6 : 6
            const from = { x: sprite.x, y: sprite.y - 31 + offset }
            const to = { x: target.x, y: target.y - 28 + offset }
            drawWeaponHit(effects, event.weapon, from, to)
            if (animate) {
              if (event.weapon === 'laser') {
                this.#burst(to.x, to.y, weaponColor, 15, 110)
                for (const id of event.piercedIds ?? []) {
                  const pierced = this.#sprites.get(id)?.container
                  if (pierced) this.#burst(pierced.x, pierced.y - 30, weaponColor, 12, 100)
                }
              } else if (event.weapon === 'sniper') {
                this.#tracer(from, to, weaponColor)
              }
            }
          } else if (animate) {
            this.#burst(sprite.x, sprite.y - 32, weaponColor, 8, 66)
          }
          break
        }
        case 'damaged':
          if (animate) this.#showDamage(sprite.x, sprite.y - 54, event.amount, lobbedBomb ? 260 : 0)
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

  #tossBomb(from: Position, to: Position, color: number) {
    const bomb = this.add.graphics().setDepth(EFFECT_DEPTH + 1).setPosition(from.x, from.y)
    bomb.fillStyle(color, 0.29).fillCircle(0, 0, 14)
    bomb.fillStyle(0x211333).fillCircle(0, 0, 9)
    bomb.lineStyle(2, color, 1).strokeCircle(0, 0, 9)
    bomb.fillStyle(0xfff3d0).fillCircle(-3, -3, 2.5)
    this.#transientEffects.add(bomb)
    this.tweens.add({
      targets: bomb, x: to.x, y: to.y, duration: 260,
      onUpdate: (tween) => {
        const progress = tween.progress
        bomb.y = from.y + (to.y - from.y) * progress - Math.sin(progress * Math.PI) * 66
      },
      onComplete: () => {
        this.#destroyEffect(bomb)
        const explosion = this.add.graphics().setDepth(EFFECT_DEPTH + 1)
        drawWeaponHit(explosion, 'bomb', from, to)
        this.#transientEffects.add(explosion)
        this.tweens.add({ targets: explosion, alpha: 0, duration: 220, onComplete: () => this.#destroyEffect(explosion) })
        this.#shockwave(to, color)
        this.#burst(to.x, to.y - 10, color, 28, 164)
        this.cameras.main.shake(120, 0.0025)
      },
    })
  }

  #shockwave(at: Position, color: number) {
    const ring = this.add.graphics().setDepth(EFFECT_DEPTH + 1).setPosition(at.x, at.y).setScale(0.35)
    ring.lineStyle(3, color, 0.9).strokeEllipse(0, 0, 84, 61)
    this.#transientEffects.add(ring)
    this.tweens.add({
      targets: ring, scaleX: 1.1, scaleY: 1.1, alpha: 0, duration: 280, ease: 'Cubic.easeOut',
      onComplete: () => this.#destroyEffect(ring),
    })
  }

  #tracer(from: Position, to: Position, color: number) {
    const pulse = this.add.graphics().setDepth(EFFECT_DEPTH + 1).setPosition(from.x, from.y)
    pulse.setRotation(Math.atan2(to.y - from.y, to.x - from.x))
    pulse.fillStyle(color, 0.46).fillRoundedRect(-20, -3, 27, 6, 2)
    pulse.fillStyle(0xeaffff).fillRoundedRect(-5, -2, 12, 4, 2)
    this.#transientEffects.add(pulse)
    this.tweens.add({
      targets: pulse, x: to.x, y: to.y, duration: 125,
      onComplete: () => {
        this.#burst(to.x, to.y, color, 9, 120)
        this.#destroyEffect(pulse)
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
