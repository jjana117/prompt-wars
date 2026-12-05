import { useCallback, useEffect, useState } from 'react'
import type { JoinedPayload, PublicPlayer, Result, RoomState } from '../../shared/protocol.ts'
import type { RobotLook } from '../../shared/robots.ts'
import { NetworkError, request, socket } from '../net/socket.ts'
import { clearSession, loadSession, saveProfile, saveSession } from '../net/storage.ts'

export interface Lobby {
  /** Socket currently connected to the server. */
  connected: boolean
  /** Trying to reclaim a saved seat after a page reload. */
  restoring: boolean
  room: RoomState | null
  me: PublicPlayer | null
  busy: boolean
  error: string | null
  clearError: () => void
  createRoom: (nickname: string, look: RobotLook) => Promise<boolean>
  joinRoom: (roomCode: string, nickname: string, look: RobotLook) => Promise<boolean>
  leaveRoom: () => void
  updateLook: (look: RobotLook) => void
  setReady: (ready: boolean) => void
  startGame: () => Promise<void>
  kick: (playerId: string) => void
}

const errorMessage = (err: unknown) => (err instanceof NetworkError ? err.message : 'Something went wrong.')

export function useLobby(): Lobby {
  const [connected, setConnected] = useState(socket.connected)
  const [restoring, setRestoring] = useState(() => loadSession() !== null)
  const [room, setRoom] = useState<RoomState | null>(null)
  const [playerId, setPlayerId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resetSeat = useCallback((reason: string | null) => {
    clearSession()
    setRoom(null)
    setPlayerId(null)
    setRestoring(false)
    if (reason) setError(reason)
  }, [])

  const enterRoom = useCallback((data: JoinedPayload) => {
    saveSession(data.session)
    setPlayerId(data.session.playerId)
    setRoom(data.room)
  }, [])

  useEffect(() => {
    // Reclaim the saved seat on first load and after every reconnect.
    const rejoin = async () => {
      const session = loadSession()
      if (!session) {
        setRestoring(false)
        return
      }
      try {
        const result = await request((s) => s.emitWithAck('room:rejoin', session))
        if (result.ok) enterRoom(result.data)
        else resetSeat(result.error)
        setRestoring(false)
      } catch {
        // Server unreachable: keep the session; the next 'connect' event retries.
      }
    }

    const onConnect = () => {
      setConnected(true)
      void rejoin()
    }
    const onDisconnect = () => setConnected(false)
    const onState = (state: RoomState) => setRoom(state)
    const onEnded = (reason: string) => resetSeat(reason)

    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('room:state', onState)
    socket.on('game:started', onState)
    socket.on('session:ended', onEnded)
    if (socket.connected) onConnect()

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('room:state', onState)
      socket.off('game:started', onState)
      socket.off('session:ended', onEnded)
    }
  }, [enterRoom, resetSeat])

  const enter = useCallback(
    async (send: () => Promise<Result<JoinedPayload>>, nickname: string): Promise<boolean> => {
      setBusy(true)
      setError(null)
      try {
        const result = await send()
        if (!result.ok) {
          setError(result.error)
          return false
        }
        saveProfile({ nickname })
        enterRoom(result.data)
        return true
      } catch (err) {
        setError(errorMessage(err))
        return false
      } finally {
        setBusy(false)
      }
    },
    [enterRoom],
  )

  const createRoom = useCallback(
    (nickname: string, look: RobotLook) => enter(() => request((s) => s.emitWithAck('room:create', { nickname, look })), nickname),
    [enter],
  )

  const joinRoom = useCallback(
    (roomCode: string, nickname: string, look: RobotLook) =>
      enter(() => request((s) => s.emitWithAck('room:join', { roomCode, nickname, look })), nickname),
    [enter],
  )

  const leaveRoom = useCallback(() => {
    socket.emit('room:leave')
    resetSeat(null)
  }, [resetSeat])

  /** Applies a change to my player immediately, before the server confirms it. */
  const patchMe = useCallback(
    (patch: Partial<PublicPlayer>) =>
      setRoom((r) => r && { ...r, players: r.players.map((p) => (p.id === playerId ? { ...p, ...patch } : p)) }),
    [playerId],
  )

  const updateLook = useCallback(
    (look: RobotLook) => {
      patchMe({ look })
      saveProfile({ look })
      request((s) => s.emitWithAck('player:update', { look }))
        .then((result) => {
          if (!result.ok) setError(result.error)
        })
        .catch((err) => setError(errorMessage(err)))
    },
    [patchMe],
  )

  const setReady = useCallback(
    (ready: boolean) => {
      patchMe({ ready })
      socket.emit('player:ready', ready)
    },
    [patchMe],
  )

  const startGame = useCallback(async () => {
    setBusy(true)
    try {
      const result = await request((s) => s.emitWithAck('game:start'))
      if (!result.ok) setError(result.error)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }, [])

  const kick = useCallback((id: string) => socket.emit('room:kick', id), [])

  const clearError = useCallback(() => setError(null), [])

  const me = room?.players.find((p) => p.id === playerId) ?? null

  return {
    connected,
    restoring,
    room,
    me,
    busy,
    error,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    updateLook,
    setReady,
    startGame,
    kick,
  }
}
