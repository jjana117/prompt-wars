// Dev page (/maps-preview.html): every arena drawn with the real battle renderer, plus a "watch a game" mode with bots.
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { MAPS, type BattleMap } from '../server/fight/maps.ts'
import { PALETTES, randomLook } from '../shared/robots.ts'
import { robotDataUrl } from '../shared/robotSvg.ts'
import { BattleCanvas } from './fight/BattleCanvas.tsx'
import { arenaSurfaceStyle } from './fight/arenaTheme.ts'
import type { BattleFrame } from './fight/battleView.ts'
import { gameSeconds, RULES, simulationFrame, startSimulation, stepSimulation } from './simulation.ts'

const params = new URLSearchParams(location.search)
const COLORS = PALETTES.map((palette) => Number.parseInt(palette.from.slice(1), 16))
const watchLink = (map: BattleMap, players: number | string) =>
  `?watch=${encodeURIComponent(map.name)}&players=${players}`

function frameFor(spawns: readonly { x: number; y: number }[]): BattleFrame {
  return {
    beat: 0,
    events: [],
    robots: spawns.map((position, i) => ({
      id: `p${i}`,
      name: `Player ${i + 1}`,
      color: COLORS[i],
      position,
      hp: 10,
      maxHp: 10,
      preferredWeapon: 'slingshot',
      lastWeapon: undefined,
      portrait: robotDataUrl({ ...randomLook(), palette: PALETTES[i].id }),
    })),
  }
}

export function Gallery() {
  const only = params.get('map')
  return (
    <main style={{ padding: 24, display: 'grid', gap: 32 }}>
      {MAPS.filter((map) => !only || map.name === only).flatMap((map) =>
        Object.entries(map.spawns).map(([players, spawns]) => (
          <section key={`${map.name}-${players}`} className="arena-surface" style={{ ...arenaSurfaceStyle(map.name), borderRadius: 16, padding: 12, width: 900 }}>
            <h2 style={{ margin: '4px 8px', display: 'flex', justifyContent: 'space-between' }}>
              <span>
                {map.name} · {players} players
              </span>
              <a className="btn btn-primary btn-small" href={watchLink(map, players)}>
                ▶ Watch a game
              </a>
            </h2>
            <BattleCanvas rows={map.rows} mapName={map.name} frame={frameFor(spawns!)} />
          </section>
        )),
      )}
    </main>
  )
}

const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export function Watch({ map, players }: { map: BattleMap; players: number }) {
  const [game, setGame] = useState(0)
  return <Game key={game} map={map} players={players} onNewGame={() => setGame((g) => g + 1)} />
}

function Game({ map, players, onNewGame }: { map: BattleMap; players: number; onNewGame: () => void }) {
  const [speed, setSpeed] = useState(1)
  const [sim] = useState(() => startSimulation(map, players))
  const [portraits] = useState(() => sim.ids.map((_, i) => robotDataUrl({ ...randomLook(), palette: PALETTES[i].id })))
  const [frame, setFrame] = useState(() => simulationFrame(sim, COLORS, portraits))
  const [result, setResult] = useState<ReturnType<typeof stepSimulation>>(null)
  const [quiz, setQuiz] = useState(false)

  useEffect(() => {
    if (result) return
    let timer: ReturnType<typeof setTimeout>
    const beat = () => {
      const quizzesBefore = sim.quizzes
      const outcome = stepSimulation(sim)
      setFrame(simulationFrame(sim, COLORS, portraits))
      if (outcome) return setResult(outcome)
      const quizBreak = sim.quizzes > quizzesBefore
      setQuiz(quizBreak)
      // Quiz breaks are shortened to 2 s here; the real game waits for the answers (up to 10 s).
      timer = setTimeout(beat, (quizBreak ? 2_000 : RULES.beatMs) / speed)
    }
    timer = setTimeout(beat, (sim.battle.beat === 0 ? 1_500 : RULES.beatMs) / speed)
    return () => clearTimeout(timer)
  }, [sim, portraits, speed, result])

  const status = result
    ? result.winnerId
      ? `${result.winnerId} wins${result.reason === 'beat-limit' ? ' on HP (time limit)' : ' by knockout'}!`
      : 'Draw!'
    : quiz
      ? 'Brain Boost quiz break…'
      : `Beat ${frame.beat}`

  return (
    <main style={{ padding: 24, display: 'grid', gridTemplateColumns: '900px 380px', gap: 24, alignItems: 'start' }}>
      <section className="arena-surface" style={{ ...arenaSurfaceStyle(map.name), borderRadius: 16, padding: 12 }}>
        <h2 style={{ margin: '4px 8px', display: 'flex', justifyContent: 'space-between' }}>
          <span>
            {map.name} · {players} players
          </span>
          <span className="mono">{status}</span>
        </h2>
        <BattleCanvas rows={map.rows} mapName={map.name} frame={frame} />
      </section>
      <aside className="card" style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-small" onClick={onNewGame}>
            New game
          </button>
          {[1, 2, 4].map((s) => (
            <button key={s} className={`btn btn-small ${speed === s ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
          <a className="btn btn-ghost btn-small" href="?">
            All maps
          </a>
        </div>
        <p className="hint">
          Game time so far: <strong>{formatTime(gameSeconds(sim))}</strong> (15 s prompting + beats + quiz breaks)
        </p>
        {sim.ids.map((id, i) => {
          const robot = frame.robots.find((r) => r.id === id)
          return (
            <div key={id} style={{ opacity: robot && robot.hp > 0 ? 1 : 0.45 }}>
              <strong style={{ color: PALETTES[i].from }}>{id}</strong> · {robot?.hp ?? 0}/10 HP
              {robot && robot.hp <= 0 && ' · knocked out'}
              <div className="hint" style={{ fontSize: 13 }}>
                {sim.prompts.get(id)}
              </div>
            </div>
          )
        })}
        <p className="hint" style={{ fontSize: 13 }}>
          Other maps:{' '}
          {MAPS.flatMap((m) => Object.keys(m.spawns).map((n) => (
            <a key={`${m.name}${n}`} href={watchLink(m, n)} style={{ marginRight: 8 }}>
              {m.name} ({n}p)
            </a>
          )))}
        </p>
      </aside>
    </main>
  )
}

const watched = MAPS.find((map) => map.name === params.get('watch'))
const players = Number(params.get('players'))
createRoot(document.getElementById('root')!).render(
  watched && watched.spawns[players] ? <Watch map={watched} players={players} /> : <Gallery />,
)
