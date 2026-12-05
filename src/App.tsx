import { lazy, Suspense, useEffect, useState } from 'react'
import { normalizeRoomCode } from '../shared/protocol.ts'
import { HostLobbyScreen } from './host/HostLobbyScreen.tsx'
import { HomeScreen } from './lobby/HomeScreen.tsx'
import { useLobby } from './lobby/useLobby.ts'
import { PlayerLobbyScreen } from './player/PlayerLobbyScreen.tsx'
import { PlayerMatchScreen } from './player/PlayerMatchScreen.tsx'

// The battle screen pulls in Phaser (several MB). Only the host screen needs it, so phones never download it.
const HostMatchScreen = lazy(() => import('./host/HostMatchScreen.tsx').then((m) => ({ default: m.HostMatchScreen })))

const readInviteCode = () => normalizeRoomCode(new URLSearchParams(location.search).get('room'))

export default function App() {
  const lobby = useLobby()
  const [inviteCode, setInviteCode] = useState(readInviteCode)
  const room = lobby.room

  // Drop ?room=… from the address bar once used, so leaving doesn't re-offer the same invite.
  const consumeInvite = () => {
    if (location.search) history.replaceState(null, '', location.pathname)
    setInviteCode(null)
  }

  let screen
  if (lobby.restoring) {
    screen = (
      <main className="screen center">
        <div className="spinner" />
        <p>Reconnecting to your game…</p>
        <button className="btn btn-ghost btn-small" onClick={lobby.leaveRoom}>
          Cancel
        </button>
      </main>
    )
  } else if (room && lobby.role === 'host') {
    // The big screen (laptop/TV): QR code + players, then the arena.
    screen = room.match ? (
      <Suspense
        fallback={
          <main className="screen center">
            <div className="spinner" />
            <p>Loading the arena…</p>
          </main>
        }
      >
        <HostMatchScreen lobby={lobby} room={room} match={room.match} />
      </Suspense>
    ) : (
      <HostLobbyScreen lobby={lobby} room={room} />
    )
  } else if (room && lobby.me) {
    // A player's phone: customize + ready, then prompt builder / battle HUD / quiz.
    screen = room.match ? (
      <PlayerMatchScreen lobby={lobby} room={room} me={lobby.me} match={room.match} />
    ) : (
      <PlayerLobbyScreen lobby={lobby} room={room} me={lobby.me} />
    )
  } else {
    screen = <HomeScreen lobby={lobby} inviteCode={inviteCode} onJoined={consumeInvite} />
  }

  return (
    <>
      {screen}
      {lobby.error && <Toast message={lobby.error} onClose={lobby.clearError} />}
    </>
  )
}

function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 5000)
    return () => clearTimeout(timer)
  }, [message, onClose])

  return (
    <div className="toast" role="alert" onClick={onClose}>
      {message}
    </div>
  )
}
