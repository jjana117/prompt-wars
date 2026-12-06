import { useEffect, useRef } from 'react'
import { CANVAS, Game, Scale } from 'phaser'
import { BattleScene } from './BattleScene.ts'
import { ARENA_HEIGHT, ARENA_WIDTH } from './arenaProjection.ts'
import type { BattleFrame } from './battleView.ts'

interface BattleCanvasProps {
  readonly rows: readonly string[]
  readonly mapName: string
  readonly frame: BattleFrame
}

export function BattleCanvas({ rows, mapName, frame }: BattleCanvasProps) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<BattleScene | null>(null)

  useEffect(() => {
    const parent = host.current
    if (!parent) return

    const battle = new BattleScene(rows, mapName, window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    scene.current = battle
    let game: Game | undefined
    const startup = requestAnimationFrame(() => {
      game = new Game({
        type: CANVAS,
        parent,
        width: ARENA_WIDTH,
        height: ARENA_HEIGHT,
        scene: battle,
        transparent: true,
        banner: false,
        audio: { noAudio: true },
        scale: { mode: Scale.FIT, autoCenter: Scale.CENTER_BOTH, expandParent: false },
      })
    })

    return () => {
      cancelAnimationFrame(startup)
      scene.current = null
      game?.destroy(true)
    }
  }, [rows, mapName])

  useEffect(() => {
    scene.current?.show(frame)
  }, [frame, rows])

  return <div ref={host} className="battle-canvas" style={{ aspectRatio: `${ARENA_WIDTH} / ${ARENA_HEIGHT}` }} aria-hidden="true" />
}
