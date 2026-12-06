import type { Result } from '../../shared/protocol.ts'
import type { PublicQuizRoundState } from '../../shared/quiz.ts'
import type { GameServer, SocketData } from '../lobby.ts'
import type { RoomManager } from '../rooms.ts'
import { QuizCoordinator } from './QuizCoordinator.ts'

const answerErrors: Record<string, string> = {
  'round-complete': 'This quiz has already finished.',
  'deadline-passed': "Time's up.",
  'unknown-player': "You're not part of this quiz.",
  'duplicate-answer': 'Your answer has already been submitted.',
  'invalid-choice': 'That answer is not valid.',
}

export function registerQuizHandlers(io: GameServer, rooms: RoomManager, coordinator: QuizCoordinator): void {
  io.on('connection', (socket) => {
    const activeRoom = () => {
      const { roomCode, playerId, role } = socket.data as SocketData
      if (role !== 'player' || !roomCode || !playerId) return null
      const room = rooms.getRoom(roomCode)
      const player = room?.players.get(playerId)
      if (!room || !player || player.socketId !== socket.id) return null
      return { room, player }
    }

    /** The room this socket is the host screen of, if any. */
    const hostedRoom = () => {
      const { roomCode, role } = socket.data as SocketData
      const room = role === 'host' && roomCode ? rooms.getRoom(roomCode) : undefined
      return room && room.hostSocketId === socket.id ? room : null
    }

    // Messages from a modified client may come without a reply callback; calling it anyway would crash the server.
    socket.on('quiz:sync', (ack) => {
      if (typeof ack !== 'function') return
      const roomCode = activeRoom()?.room.code ?? hostedRoom()?.code
      const result: Result<PublicQuizRoundState | null> = roomCode
        ? { ok: true, data: coordinator.getState(roomCode) }
        : { ok: false, error: "You're not in a room." }
      ack(result)
    })

    socket.on('quiz:answer', (payload, ack) => {
      if (typeof ack !== 'function') return
      const seat = activeRoom()
      if (!seat || seat.room.phase !== 'in-game') {
        ack({ ok: false, error: "You're not in an active match." })
        return
      }
      if (typeof payload?.roundId !== 'string' || typeof payload?.choiceId !== 'string') {
        ack({ ok: false, error: 'That answer is not valid.' })
        return
      }

      const submission = coordinator.submitAnswer(seat.room.code, seat.player.id, payload.roundId, payload.choiceId)
      if (!submission?.accepted) {
        const reason = submission && !submission.accepted ? submission.reason : 'round-complete'
        ack({ ok: false, error: answerErrors[reason] })
        return
      }
      ack({ ok: true, data: null })
    })
  })
}