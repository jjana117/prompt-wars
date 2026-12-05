import { useEffect, useState } from 'react'
import { normalizeRoomCode } from '../shared/protocol.ts'
import { HomeScreen } from './lobby/HomeScreen.tsx'
import { LobbyScreen } from './lobby/LobbyScreen.tsx'
import { MatchPlaceholder } from './lobby/MatchPlaceholder.tsx'
import { useLobby } from './lobby/useLobby.ts'

const readInviteCode = () => normalizeRoomCode(new URLSearchParams(location.search).get('room'))

export default function App() {
  const lobby = useLobby()
  const [inviteCode, setInviteCode] = useState(readInviteCode)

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
  } else if (lobby.room && lobby.me) {
    screen =
      lobby.room.phase === 'in-game' ? (
        <MatchPlaceholder lobby={lobby} room={lobby.room} />
      ) : (
        <LobbyScreen lobby={lobby} room={lobby.room} me={lobby.me} />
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
