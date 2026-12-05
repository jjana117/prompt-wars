import { useState } from 'react'
import type { PublicPlayer, RoomState } from '../../shared/protocol.ts'
import { QrCode } from '../components/QrCode.tsx'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { RobotCustomizer } from './RobotCustomizer.tsx'
import { isLocalhost, useJoinUrl } from './useJoinUrl.ts'
import type { Lobby } from './useLobby.ts'

interface Props {
  lobby: Lobby
  room: RoomState
  me: PublicPlayer
}

export function LobbyScreen({ lobby, room, me }: Props) {
  const isHost = room.hostId === me.id
  const editingLocked = me.ready && !isHost

  return (
    <main className="screen lobby">
      <header className="lobby-header">
        <div>
          <span className="eyebrow">Room code</span>
          <div className="room-code mono">{room.code}</div>
        </div>
        <button className="btn btn-ghost btn-small" onClick={lobby.leaveRoom}>
          Leave
        </button>
      </header>

      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <div className="lobby-grid">
        <div className="stack">
          <InviteCard code={room.code} open={isHost} />
          <PlayerList lobby={lobby} room={room} me={me} />
        </div>

        <section className="card">
          <h2>
            Your mascot {editingLocked && <span className="hint">— tap “Not ready” to change it</span>}
          </h2>
          <RobotCustomizer look={me.look} onChange={lobby.updateLook} disabled={editingLocked || !lobby.connected} />
        </section>
      </div>

      <footer className="action-bar">
        {isHost ? <HostActions lobby={lobby} room={room} /> : <ReadyButton lobby={lobby} me={me} />}
      </footer>
    </main>
  )
}

function InviteCard({ code, open }: { code: string; open: boolean }) {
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
    <details className="card invite" open={open}>
      <summary>
        <h2>Invite players</h2>
      </summary>
      <div className="invite-body">
        <QrCode value={joinUrl} size={180} />
        <div className="stack">
          <p>
            Scan the QR code, or open <span className="mono break">{joinUrl.replace(/\/\?room=.*$/, '')}</span> and enter
            code <strong className="mono">{code}</strong>.
          </p>
          {isLocalhost(joinUrl) && (
            <p className="warning">
              This link only works on this computer. Set <code>PUBLIC_URL</code> or connect to a network so phones can
              join.
            </p>
          )}
          <button className="btn btn-ghost btn-small" onClick={copy}>
            {copied === 'yes' ? 'Copied!' : copied === 'failed' ? 'Copy failed' : 'Copy invite link'}
          </button>
        </div>
      </div>
    </details>
  )
}

function PlayerList({ lobby, room, me }: Props) {
  const isHost = room.hostId === me.id
  const emptySlots = Math.max(0, room.maxPlayers - room.players.length)

  return (
    <section className="card">
      <h2>
        Players{' '}
        <span className="hint">
          {room.players.length}/{room.maxPlayers}
        </span>
      </h2>
      <ul className="player-grid">
        {room.players.map((p) => {
          const pIsHost = p.id === room.hostId
          const status = !p.connected ? 'Reconnecting…' : pIsHost ? 'Host' : p.ready ? 'Ready' : 'Not ready'
          return (
            <li key={p.id} className={`player${p.connected ? '' : ' offline'}${p.ready || pIsHost ? ' is-ready' : ''}`}>
              <RobotAvatar look={p.look} size={64} />
              <div className="player-info">
                <span className="player-name">
                  {pIsHost && <span aria-label="Host">👑 </span>}
                  {p.nickname}
                  {p.id === me.id && <span className="hint"> (you)</span>}
                </span>
                <span className="pill">{status}</span>
              </div>
              {isHost && p.id !== me.id && (
                <button
                  className="kick"
                  title={`Remove ${p.nickname}`}
                  aria-label={`Remove ${p.nickname}`}
                  onClick={() => confirm(`Remove ${p.nickname} from the room?`) && lobby.kick(p.id)}
                >
                  ✕
                </button>
              )}
            </li>
          )
        })}
        {Array.from({ length: emptySlots }, (_, i) => (
          <li key={`empty-${i}`} className="player empty">
            Waiting for player…
          </li>
        ))}
      </ul>
    </section>
  )
}

function ReadyButton({ lobby, me }: { lobby: Lobby; me: PublicPlayer }) {
  return (
    <>
      <p className="hint">{me.ready ? 'Waiting for the host to start…' : 'Customize your mascot, then get ready!'}</p>
      <button
        className={`btn ${me.ready ? 'btn-secondary' : 'btn-primary'}`}
        disabled={!lobby.connected}
        onClick={() => lobby.setReady(!me.ready)}
      >
        {me.ready ? 'Not ready' : "I'm ready!"}
      </button>
    </>
  )
}

function HostActions({ lobby, room }: { lobby: Lobby; room: RoomState }) {
  const blocker = startBlocker(room)
  return (
    <>
      <p className="hint">{blocker ?? 'Everyone is ready!'}</p>
      <button className="btn btn-primary" disabled={!!blocker || lobby.busy || !lobby.connected} onClick={lobby.startGame}>
        Start match
      </button>
    </>
  )
}

/** Mirrors RoomManager.startBlocker on the server (which has the final say). */
function startBlocker(room: RoomState): string | null {
  if (room.players.length < room.minPlayers) return `Need at least ${room.minPlayers} players.`
  const offline = room.players.filter((p) => !p.connected)
  if (offline.length) return `Waiting for ${offline.map((p) => p.nickname).join(', ')} to reconnect.`
  const notReady = room.players.filter((p) => p.id !== room.hostId && !p.ready)
  if (notReady.length) return `Waiting for ${notReady.map((p) => p.nickname).join(', ')} to be ready.`
  return null
}
