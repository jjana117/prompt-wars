import type { PublicPlayer, RoomState } from '../../shared/protocol.ts'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { RobotCustomizer } from '../lobby/RobotCustomizer.tsx'
import { startBlocker } from '../lobby/startBlocker.ts'
import type { Lobby } from '../lobby/useLobby.ts'

/** Phone before the match: customize your mascot, get ready, and start once everyone is ready. */
export function PlayerLobbyScreen({ lobby, room, me }: { lobby: Lobby; room: RoomState; me: PublicPlayer }) {
  const blocker = startBlocker(room)

  return (
    <main className="screen lobby">
      <header className="lobby-header">
        <div>
          <span className="eyebrow">Room</span>
          <div className="room-code mono">{room.code}</div>
        </div>
        <button className="btn btn-ghost btn-small" onClick={lobby.leaveRoom}>
          Leave
        </button>
      </header>

      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <section className="card">
        <h2>
          Your mascot {me.ready && <span className="hint">— tap “Not ready” to change it</span>}
        </h2>
        <RobotCustomizer look={me.look} onChange={lobby.updateLook} disabled={me.ready || !lobby.connected} />
      </section>

      <section className="card">
        <h2>
          In this room{' '}
          <span className="hint">
            {room.players.length}/{room.maxPlayers}
          </span>
        </h2>
        <ul className="mini-players">
          {room.players.map((p) => (
            <li key={p.id} className={`${p.ready ? 'is-ready' : ''}${p.connected ? '' : ' offline'}`}>
              <RobotAvatar look={p.look} size={48} />
              <span className="player-name">
                {p.nickname}
                {p.id === me.id && <span className="hint"> (you)</span>}
              </span>
              <span className="pill">{p.ready ? 'Ready' : '…'}</span>
            </li>
          ))}
        </ul>
      </section>

      <footer className="action-bar">
        {!me.ready ? (
          <>
            <p className="hint">Customize your mascot, then get ready!</p>
            <button className="btn btn-primary" disabled={!lobby.connected} onClick={() => lobby.setReady(true)}>
              I'm ready!
            </button>
          </>
        ) : blocker ? (
          <>
            <p className="hint">{blocker}</p>
            <button className="btn btn-secondary" disabled={!lobby.connected} onClick={() => lobby.setReady(false)}>
              Not ready
            </button>
          </>
        ) : (
          <>
            <p className="hint">Everyone is ready!</p>
            <button className="btn btn-primary" disabled={lobby.busy || !lobby.connected} onClick={lobby.startGame}>
              Start game
            </button>
            <button className="btn btn-link" onClick={() => lobby.setReady(false)}>
              Not ready
            </button>
          </>
        )}
      </footer>
    </main>
  )
}
