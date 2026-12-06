import { useCallback, useEffect, useState } from 'react'
import type { JoinedPayload, PublicPlayer, Result, Role, RoomState } from '../../shared/protocol.ts'
import type { PublicQuizRoundState } from '../../shared/quiz.ts'
import type { RobotLook } from '../../shared/robots.ts'
import type { Strategy } from '../../shared/strategy.ts'
import { NetworkError, request, socket } from '../net/socket.ts'
import { clearSession, loadSession, saveProfile, saveSession, saveStrategy } from '../net/storage.ts'

export interface Lobby {
  /** Socket currently connected to the server. */
  connected: boolean
  /** Trying to reclaim a saved place after a page reload. */
  restoring: boolean
  /** 'host' = the big screen, 'player' = a phone. Null when not in a room. */
  role: Role | null
  room: RoomState | null
  quiz: PublicQuizRoundState | null
  /** Set for players only. */
  me: PublicPlayer | null
  /** Server clock minus local clock, for countdowns that match the server. */
  clockOffset: number
  busy: boolean
  error: string | null
  clearError: () => void
  hostGame: () => Promise<boolean>
  joinRoom: (roomCode: string, nickname: string, look: RobotLook) => Promise<boolean>
  leaveRoom: () => void
  updateLook: (look: RobotLook) => void
  setReady: (ready: boolean) => void
  startGame: () => Promise<void>
  submitStrategy: (strategy: Strategy) => Promise<boolean>
  /** Tells the server what the player has selected so far (locked in automatically when time runs out). */
  saveDraft: (strategy: Strategy) => void
  submitQuizAnswer: (roundId: string, choiceId: string) => Promise<boolean>
  endMatch: () => Promise<void>
  kick: (playerId: string) => void
}

const errorMessage = (err: unknown) => (err instanceof NetworkError ? err.message : 'Something went wrong.')

export function useLobby(): Lobby {
  const [connected, setConnected] = useState(socket.connected)
  const [restoring, setRestoring] = useState(() => loadSession() !== null)
  const [role, setRole] = useState<Role | null>(null)
  const [room, setRoomState] = useState<RoomState | null>(null)
  const [quiz, setQuiz] = useState<PublicQuizRoundState | null>(null)
  const [playerId, setPlayerId] = useState<string | null>(null)
  const [clockOffset, setClockOffset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const setRoom = useCallback((state: RoomState | null) => {
    setRoomState(state)
    if (state?.match) setClockOffset(state.match.serverTime - Date.now())
  }, [])

  const resetSeat = useCallback(
    (reason: string | null) => {
      clearSession()
      setRole(null)
      setRoom(null)
      setQuiz(null)
      setPlayerId(null)
      setRestoring(false)
      if (reason) setError(reason)
    },
    [setRoom],
  )

  const enterRoom = useCallback(
    (data: JoinedPayload) => {
      saveSession(data.session)
      setRole(data.session.role)
      setPlayerId(data.session.role === 'player' ? data.session.playerId : null)
      setRoom(data.room)
      setQuiz(null)
    },
    [setRoom],
  )

  useEffect(() => {
    // Reclaim the saved place on first load and after every reconnect.
    const rejoin = async () => {
      const session = loadSession()
      if (!session) {
        setRestoring(false)
        return
      }
      try {
        const result = await request((s) => s.emitWithAck('room:rejoin', session))
        if (result.ok) {
          enterRoom(result.data)
          const currentQuiz = await request((s) => s.emitWithAck('quiz:sync'))
          if (currentQuiz.ok) setQuiz(currentQuiz.data)
        } else {
          resetSeat(result.error)
        }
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
    const onQuizState = (state: PublicQuizRoundState | null) => setQuiz(state)
    const onEnded = (reason: string) => resetSeat(reason)

    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('room:state', onState)
    socket.on('game:started', onState)
    socket.on('quiz:state', onQuizState)
    socket.on('session:ended', onEnded)
    if (socket.connected) onConnect()

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('room:state', onState)
      socket.off('game:started', onState)
      socket.off('quiz:state', onQuizState)
      socket.off('session:ended', onEnded)
    }
  }, [enterRoom, resetSeat, setRoom])

  /** Sends a request, showing any error as a toast. Returns null if the server couldn't be reached. */
  const call = useCallback(async <T,>(send: () => Promise<Result<T>>, showBusy = false): Promise<Result<T> | null> => {
    if (showBusy) setBusy(true)
    try {
      const result = await send()
      if (!result.ok) setError(result.error)
      return result
    } catch (err) {
      setError(errorMessage(err))
      return null
    } finally {
      if (showBusy) setBusy(false)
    }
  }, [])

  const hostGame = useCallback(async () => {
    setError(null)
    const result = await call(() => request((s) => s.emitWithAck('host:create')), true)
    if (!result?.ok) return false
    enterRoom(result.data)
    return true
  }, [call, enterRoom])

  const joinRoom = useCallback(
    async (roomCode: string, nickname: string, look: RobotLook) => {
      setError(null)
      const result = await call(() => request((s) => s.emitWithAck('room:join', { roomCode, nickname, look })), true)
      if (!result?.ok) return false
      saveProfile({ nickname })
      enterRoom(result.data)
      return true
    },
    [call, enterRoom],
  )

  const leaveRoom = useCallback(() => {
    socket.emit('room:leave')
    resetSeat(null)
  }, [resetSeat])

  /** Applies a change to my player immediately, before the server confirms it. */
  const patchMe = useCallback(
    (patch: Partial<PublicPlayer>) =>
      setRoomState((r) => r && { ...r, players: r.players.map((p) => (p.id === playerId ? { ...p, ...patch } : p)) }),
    [playerId],
  )

  const updateLook = useCallback(
    (look: RobotLook) => {
      patchMe({ look })
      saveProfile({ look })
      void call(() => request((s) => s.emitWithAck('player:update', { look })))
    },
    [call, patchMe],
  )

  const setReady = useCallback(
    (ready: boolean) => {
      patchMe({ ready })
      socket.emit('player:ready', ready)
    },
    [patchMe],
  )

  const startGame = useCallback(async () => {
    await call(() => request((s) => s.emitWithAck('game:start')), true)
  }, [call])

  const submitStrategy = useCallback(
    async (strategy: Strategy) => {
      saveStrategy(strategy)
      const result = await call(() => request((s) => s.emitWithAck('strategy:submit', strategy)), true)
      return result?.ok ?? false
    },
    [call],
  )

  const saveDraft = useCallback((strategy: Strategy) => {
    saveStrategy(strategy)
    socket.emit('strategy:draft', strategy)
  }, [])

  const submitQuizAnswer = useCallback(
    async (roundId: string, choiceId: string) => {
      const result = await call(() => request((s) => s.emitWithAck('quiz:answer', { roundId, choiceId })))
      return result?.ok ?? false
    },
    [call],
  )

  const endMatch = useCallback(async () => {
    await call(() => request((s) => s.emitWithAck('host:end-match')), true)
  }, [call])

  const kick = useCallback((id: string) => socket.emit('room:kick', id), [])

  const clearError = useCallback(() => setError(null), [])

  const me = (role === 'player' && room?.players.find((p) => p.id === playerId)) || null

  return {
    connected,
    restoring,
    role,
    room,
    quiz,
    me,
    clockOffset,
    busy,
    error,
    clearError,
    hostGame,
    joinRoom,
    leaveRoom,
    updateLook,
    setReady,
    startGame,
    submitStrategy,
    saveDraft,
    submitQuizAnswer,
    endMatch,
    kick,
  }
}
