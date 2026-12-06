import { useEffect, useRef, useState, type FormEvent } from 'react'
import { NICKNAME_MAX_LENGTH, ROOM_CODE_LENGTH, normalizeRoomCode, sanitizeNickname } from '../../shared/protocol.ts'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { loadProfile } from '../net/storage.ts'
import type { Lobby } from './useLobby.ts'

interface Props {
  lobby: Lobby
  /** Room code from a scanned QR link (?room=ABCD). */
  inviteCode: string | null
  onJoined: () => void
}

export function HomeScreen({ lobby, inviteCode, onJoined }: Props) {
  const [profile] = useState(loadProfile)
  const [nickname, setNickname] = useState(profile.nickname)
  const [code, setCode] = useState(inviteCode ?? '')
  // Players arriving from a QR code only need the join form.
  const [showHost, setShowHost] = useState(!inviteCode)

  const validName = sanitizeNickname(nickname)
  const validCode = normalizeRoomCode(code)

  const join = async (e: FormEvent) => {
    e.preventDefault()
    if (validName && validCode && (await lobby.joinRoom(validCode, validName, profile.look))) onJoined()
  }

  const host = async () => {
    if (await lobby.hostGame()) onJoined()
  }

  // `npm run host` (the one-click start) opens /?host: create the room right away.
  const autoHost = useRef(new URLSearchParams(location.search).has('host'))
  useEffect(() => {
    if (!autoHost.current || !lobby.connected) return
    autoHost.current = false
    void host()
  })

  return (
    <main className="screen home">
      <header className="hero">
        <RobotAvatar look={profile.look} size={120} className="bob" />
        {/* A non-breaking space keeps "Prompt Wars" together when the name wraps on narrow phones. */}
        <h1 className="logo">{'JetBrains Prompt Wars'}</h1>
        <p className="tagline">Build the prompt. Command the robot. Win the arena.</p>
      </header>

      <form className="card stack" onSubmit={join}>
        <label className="field">
          <span>Your nickname</span>
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={NICKNAME_MAX_LENGTH}
            placeholder="e.g. Captain Kotlin"
            autoComplete="nickname"
            autoFocus={!profile.nickname}
          />
        </label>

        {inviteCode && validCode === inviteCode ? (
          <p className="invite-note">
            You're invited to room <strong className="mono">{inviteCode}</strong>
          </p>
        ) : (
          <label className="field">
            <span>Room code</span>
            <input
              className="code-input mono"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              maxLength={ROOM_CODE_LENGTH}
              placeholder="ABCD"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
            />
          </label>
        )}

        <button className="btn btn-primary" type="submit" disabled={!validName || !validCode || lobby.busy}>
          Join game
        </button>

      </form>

      {showHost ? (
        <section className="card stack host-cta">
          <div>
            <h2>Host a game</h2>
            <p className="hint">
              Use a laptop or TV as the big screen. It shows the QR code and the battle; everyone plays on their phone.
            </p>
          </div>
          <button className="btn btn-secondary" type="button" disabled={lobby.busy} onClick={host}>
            Host on this screen
          </button>
        </section>
      ) : (
        <button className="btn btn-link host-link" type="button" onClick={() => setShowHost(true)}>
          Host a new game instead
        </button>
      )}

      {!lobby.connected && <p className="status-note">Connecting to the game server…</p>}
    </main>
  )
}
