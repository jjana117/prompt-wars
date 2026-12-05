import { useState, type FormEvent } from 'react'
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
  const [showCreate, setShowCreate] = useState(!inviteCode)

  const validName = sanitizeNickname(nickname)
  const validCode = normalizeRoomCode(code)

  const join = async (e: FormEvent) => {
    e.preventDefault()
    if (validName && validCode && (await lobby.joinRoom(validCode, validName, profile.look))) onJoined()
  }

  const create = async () => {
    if (validName && (await lobby.createRoom(validName, profile.look))) onJoined()
  }

  return (
    <main className="screen home">
      <header className="hero">
        <RobotAvatar look={profile.look} size={120} className="bob" />
        <h1 className="logo">Prompt Wars</h1>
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

        {showCreate ? (
          <>
            <div className="divider">or</div>
            <button className="btn btn-secondary" type="button" disabled={!validName || lobby.busy} onClick={create}>
              Create a new game
            </button>
          </>
        ) : (
          <button className="btn btn-link" type="button" onClick={() => setShowCreate(true)}>
            Create a new game instead
          </button>
        )}
      </form>

      {!lobby.connected && <p className="status-note">Connecting to the game server…</p>}
    </main>
  )
}
