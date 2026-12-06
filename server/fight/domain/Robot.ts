import { STARTING_HP } from './combatRules.ts'
import type { Position } from './combatTypes.ts'

export class Robot {
  readonly id: string
  readonly position: Position
  readonly hp: number

  private constructor(id: string, position: Position, hp: number) {
    this.id = id
    this.position = Object.freeze({ ...position })
    this.hp = hp
  }

  static spawn(id: string, position: Position): Robot {
    return new Robot(id, position, STARTING_HP)
  }

  get isAlive(): boolean {
    return this.hp > 0
  }

  moveTo(position: Position): Robot {
    return new Robot(this.id, position, this.hp)
  }

  takeDamage(amount: number): Robot {
    if (!Number.isInteger(amount) || amount < 0) {
      throw new RangeError('Damage must be a nonnegative whole number')
    }

    const hp = Math.max(0, this.hp - amount)
    return new Robot(this.id, this.position, hp)
  }

  /** Restores HP (e.g. a quiz reward), never above the starting HP. Knocked-out robots stay down. */
  heal(amount: number): Robot {
    if (!Number.isInteger(amount) || amount < 0) {
      throw new RangeError('Healing must be a nonnegative whole number')
    }
    if (!this.isAlive) return this

    return new Robot(this.id, this.position, Math.min(STARTING_HP, this.hp + amount))
  }
}
