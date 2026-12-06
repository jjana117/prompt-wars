import { useState } from 'react'
import type { RoomState } from '../../shared/protocol.ts'
import { QrCode } from '../components/QrCode.tsx'
import { Icon } from '../components/Icon.tsx'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { startBlocker } from '../lobby/startBlocker.ts'
import { isLocalhost, useJoinUrl } from '../lobby/useJoinUrl.ts'
import type { Lobby } from '../lobby/useLobby.ts'

/** The big screen (laptop) before the match: QR code, room code and who has joined. The host is not a player. */
export function HostLobbyScreen({ lobby, room }: { lobby: Lobby; room: RoomState }) {
  const blocker = startBlocker(room)
  const emptySlots = Math.max(0, room.maxPlayers - room.players.length)

  return (
    <main className="host-screen">
      <header className="host-header">
        <h1 className="logo logo-small">JetBrains Prompt Wars</h1>
        <button
          className="btn btn-ghost btn-small"
          onClick={() => confirm('Close this room? All players will be disconnected.') && lobby.leaveRoom()}
        >
          Close room
        </button>
      </header>

      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <div className="host-lobby">
        <JoinPanel code={room.code} />

        <section className="card host-players">
          <h2>
            Players{' '}
            <span className="hint">
              {room.players.length}/{room.maxPlayers}
            </span>
          </h2>
          <ul className="host-player-grid">
            {room.players.map((p) => (
              <li key={p.id} className={`host-player${p.ready ? ' is-ready' : ''}${p.connected ? '' : ' offline'}`}>
                <RobotAvatar look={p.look} size={110} className="bob" />
                <span className="player-name">{p.nickname}</span>
                <span className="pill">{!p.connected ? 'Reconnecting…' : p.ready ? 'Ready' : 'Customizing…'}</span>
                <button
                  className="kick"
                  title={`Remove ${p.nickname}`}
                  aria-label={`Remove ${p.nickname}`}
                  onClick={() => confirm(`Remove ${p.nickname} from the room?`) && lobby.kick(p.id)}
                >
                  <Icon name="close" size={16} />
                </button>
              </li>
            ))}
            {Array.from({ length: emptySlots }, (_, i) => (
              <li key={`empty-${i}`} className="host-player empty">
                Waiting for player…
              </li>
            ))}
          </ul>
          <p className={`host-status${blocker ? '' : ' go'}`}>
            {blocker ?? 'Everyone is ready! Start the game from any phone.'}
          </p>
        </section>
      </div>
    </main>
  )
}

function JoinPanel({ code }: { code: string }) {
  const joinUrl = useJoinUrl(code)
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl)
      setCopied('yes')
    } catch {
      setCopied('failed')
    }
    setTimeout(() => setCopied(null), 2000)
  }

  return (
    <section className="card join-panel">
      <span className="eyebrow">Scan to join</span>
      <QrCode value={joinUrl} size={260} />
      <p>
        or open <span className="mono break">{joinUrl.replace(/\/\?room=.*$/, '')}</span> and enter
      </p>
      <div className="room-code room-code-huge mono">{code}</div>
      {isLocalhost(joinUrl) && (
        <p className="warning">
          This link only works on this computer. Set <code>PUBLIC_URL</code> or connect to a network so phones can join.
        </p>
      )}
      <button className="btn btn-ghost btn-small" onClick={copy}>
        {copied === 'yes' ? 'Copied!' : copied === 'failed' ? 'Copy failed' : 'Copy invite link'}
      </button>
    </section>
  )
}
