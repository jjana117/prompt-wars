import type { PublicFighter, PublicPlayer } from '../../shared/protocol.ts'
import { HealthBar } from '../components/HealthBar.tsx'
import { MascotModel } from '../components/MascotModel.tsx'

// TODO(game-logic): placeholder map and static positions. Replace with the real maps and robot positions
// from the battle engine.
const MAP = [
  '...........',
  '.#.......#.',
  '...##.##...',
  '.....#.....',
  '.#..###..#.',
  '.....#.....',
  '...##.##...',
  '.#.......#.',
  '...........',
]
const SPAWNS = [
  [0, 0],
  [10, 8],
  [10, 0],
  [0, 8],
] as const

interface Props {
  players: PublicPlayer[]
  fighters: PublicFighter[]
  fighting: boolean
}

export function Arena({ players, fighters, fighting }: Props) {
  const width = MAP[0].length
  const height = MAP.length
  return (
    <div className="arena" style={{ aspectRatio: `${width} / ${height}` }}>
      <div className="arena-grid" style={{ gridTemplateColumns: `repeat(${width}, 1fr)` }}>
        {MAP.flatMap((row, y) =>
          [...row].map((tile, x) => <div key={`${x},${y}`} className={tile === '#' ? 'tile wall' : 'tile'} />),
        )}
      </div>
      {fighters.map((fighter, i) => {
        const player = players.find((p) => p.id === fighter.playerId)
        const [x, y] = SPAWNS[i % SPAWNS.length]
        if (!player) return null
        return (
          <div
            key={fighter.playerId}
            className={`arena-fighter${fighting ? ' bob' : ''}${fighter.hp <= 0 ? ' knocked-out' : ''}`}
            style={{ left: `${((x + 0.5) / width) * 100}%`, top: `${((y + 0.5) / height) * 100}%` }}
          >
            <HealthBar hp={fighter.hp} maxHp={fighter.maxHp} />
            <MascotModel look={player.look} size={64} yaw={x < width / 2 ? -.43 : .43} />
            <span className="arena-name">{player.nickname}</span>
          </div>
        )
      })}
    </div>
  )
}
