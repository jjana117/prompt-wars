import type { RoomState } from '../../shared/protocol.ts'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import type { Lobby } from './useLobby.ts'

// TODO(game-logic): replace with the battle arena / prompt builder once the match flow exists.
export function MatchPlaceholder({ lobby, room }: { lobby: Lobby; room: RoomState }) {
  return (
    <main className="screen center">
      <h1 className="logo">Match started!</h1>
      <div className="robot-lineup">
        {room.players.map((p) => (
          <figure key={p.id}>
            <RobotAvatar look={p.look} size={88} className="bob" />
            <figcaption>{p.nickname}</figcaption>
          </figure>
        ))}
      </div>
      <p className="hint">The battle arena isn't built yet. This is where the match will happen.</p>
      <button className="btn btn-ghost btn-small" onClick={lobby.leaveRoom}>
        Leave match
      </button>
    </main>
  )
}
