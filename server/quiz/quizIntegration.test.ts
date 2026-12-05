import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { io as createClient, type Socket } from 'socket.io-client'
import { Server } from 'socket.io'
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/protocol.ts'
import type { PublicQuizRoundState } from '../../shared/quiz.ts'
import { DEFAULT_LOOK } from '../../shared/robots.ts'
import { registerLobby, type GameServer } from '../lobby.ts'
import { RoomManager } from '../rooms.ts'
import { QuizCoordinator } from './QuizCoordinator.ts'
import { registerQuizHandlers } from './registerQuizHandlers.ts'

type TestClient = Socket<ServerToClientEvents, ClientToServerEvents>

function waitForQuizState(client: TestClient, status: 'active' | 'completed'): Promise<PublicQuizRoundState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off('quiz:state', onState)
      reject(new Error(`Timed out waiting for quiz state: ${status}`))
    }, 3_000)
    const onState = (state: PublicQuizRoundState | null) => {
      if (state?.status !== status) return
      clearTimeout(timer)
      client.off('quiz:state', onState)
      resolve(state)
    }
    client.on('quiz:state', onState)
  })
}

test('shares the quiz and result with every player in a started room', { timeout: 10_000 }, async () => {
  const httpServer = createServer()
  const io: GameServer = new Server(httpServer)
  const rooms = new RoomManager()
  const quizzes = new QuizCoordinator({
    publish: (roomCode, state) => io.to(`room:${roomCode}`).emit('quiz:state', state),
    intervalMs: 50,
    answerWindowMs: 3_000,
    resultDisplayMs: 1_000,
  })
  const clients: TestClient[] = []

  registerQuizHandlers(io, rooms, quizzes)
  registerLobby(io, rooms, {
    gameGraceMs: 5,
    onGameStart: (room) => quizzes.startRoom(room.code, room.players.map((player) => player.id)),
    onRoomEmpty: (roomCode) => quizzes.stopRoom(roomCode),
  })

  try {
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    const address = httpServer.address()
    assert.ok(address && typeof address !== 'string')
    const url = `http://127.0.0.1:${address.port}`
    clients.push(
      createClient(url, { autoConnect: false, transports: ['websocket'] }),
      createClient(url, { autoConnect: false, transports: ['websocket'] }),
    )
    for (const client of clients) {
      await new Promise<void>((resolve, reject) => {
        client.once('connect', resolve)
        client.once('connect_error', reject)
        client.connect()
      })
    }

    const created = await clients[0].timeout(2_000).emitWithAck('room:create', {
      nickname: 'Player One',
      look: DEFAULT_LOOK,
    })
    assert.ok(created.ok)
    if (!created.ok) assert.fail(created.error)
    const joined = await clients[1].timeout(2_000).emitWithAck('room:join', {
      roomCode: created.data.room.code,
      nickname: 'Player Two',
      look: DEFAULT_LOOK,
    })
    assert.ok(joined.ok)
    if (!joined.ok) assert.fail(joined.error)

    const room = rooms.getRoom(created.data.room.code)
    assert.ok(room)
    for (const player of room.players.values()) player.ready = true
    const players = [...room.players.values()]
    const activeStates = clients.map((client) => waitForQuizState(client, 'active'))
    const started = await clients[0].timeout(2_000).emitWithAck('game:start')
    assert.ok(started.ok)
    const [firstActive, secondActive] = await Promise.all(activeStates)
    assert.deepEqual(firstActive, secondActive)
    assert.equal('correctChoiceId' in firstActive.question, false)

    const completedStates = clients.map((client) => waitForQuizState(client, 'completed'))
    const answer = { roundId: firstActive.roundId, choiceId: firstActive.question.choices[0].id }
    const firstAnswer = await clients[0].timeout(2_000).emitWithAck('quiz:answer', answer)
    assert.ok(firstAnswer.ok)
    const secondAnswer = await clients[1].timeout(2_000).emitWithAck('quiz:answer', answer)
    assert.ok(secondAnswer.ok)
    const [firstCompleted, secondCompleted] = await Promise.all(completedStates)
    assert.deepEqual(firstCompleted, secondCompleted)
    if (firstCompleted.status !== 'completed') assert.fail('Expected a completed quiz result.')
    assert.equal(firstCompleted.result.answerCount, 2)
    assert.ok(
      firstCompleted.result.firstCorrectPlayerId === null
        || firstCompleted.result.firstCorrectPlayerId === players[0].id,
    )
  } finally {
    clients.forEach((client) => client.disconnect())
    await new Promise<void>((resolve) => io.close(() => resolve()))
  }
})