import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { io as createClient, type Socket } from 'socket.io-client'
import { Server } from 'socket.io'
import type { ClientToServerEvents, RoomState, ServerToClientEvents } from '../../shared/protocol.ts'
import type { PublicQuizRoundState } from '../../shared/quiz.ts'
import { QUIZ_QUESTIONS } from '../../shared/quizQuestions.ts'
import { DEFAULT_LOOK } from '../../shared/robots.ts'
import { DEFAULT_STRATEGY } from '../../shared/strategy.ts'
import { channel, registerLobby, type GameServer } from '../lobby.ts'
import { RoomManager } from '../rooms.ts'
import { QuizCoordinator } from './QuizCoordinator.ts'
import { registerQuizHandlers } from './registerQuizHandlers.ts'

type TestClient = Socket<ServerToClientEvents, ClientToServerEvents>

function waitFor<E extends 'quiz:state' | 'room:state'>(
  client: TestClient,
  event: E,
  matches: (value: Parameters<ServerToClientEvents[E]>[0]) => boolean,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve, reject) => {
    const listener = (value: Parameters<ServerToClientEvents[E]>[0]) => {
      if (!matches(value)) return
      clearTimeout(timer)
      client.off(event, listener as never)
      resolve(value)
    }
    const timer = setTimeout(() => {
      client.off(event, listener as never)
      reject(new Error(`Timed out waiting for ${event}`))
    }, 3_000)
    client.on(event, listener as never)
  })
}

const quizIs = (status: 'active' | 'completed') => (state: PublicQuizRoundState | null) => state?.status === status

test('host screen + two phones: start, lock strategies, battle pauses for a shared quiz, reward, battle resumes', { timeout: 10_000 }, async () => {
  const httpServer = createServer()
  const io: GameServer = new Server(httpServer)
  // Fast beats; the quiz pauses the battle every two beats.
  const rooms = new RoomManager({ matchRules: { beatMs: 30, quizEveryBeats: 2 } })
  const lobby = registerLobby(io, rooms, {
    onQuizBreak: (roomCode, playerIds, resume) => quizzes.runRound(roomCode, playerIds, resume),
    onBattleEnd: (roomCode) => quizzes.stopRoom(roomCode),
    onRoomClosed: (roomCode) => quizzes.stopRoom(roomCode),
  })
  const quizzes = new QuizCoordinator({
    publish: (roomCode, state) => {
      io.to(channel(roomCode)).emit('quiz:state', state)
      if (state?.status === 'completed' && state.result.firstCorrectPlayerId) {
        lobby.awardQuizReward(roomCode, state.roundId, state.result.firstCorrectPlayerId)
      }
    },
    intervalMs: 50,
    answerWindowMs: 3_000,
    chooseQuestion: () => QUIZ_QUESTIONS[0],
    randomIndex: () => 0,
    resultDisplayMs: 300,
  })
  registerQuizHandlers(io, rooms, quizzes)
  const clients: TestClient[] = []

  try {
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    const address = httpServer.address()
    assert.ok(address && typeof address !== 'string')
    const url = `http://127.0.0.1:${address.port}`
    for (let i = 0; i < 3; i++) clients.push(createClient(url, { autoConnect: false, transports: ['websocket'] }))
    for (const client of clients) {
      await new Promise<void>((resolve, reject) => {
        client.once('connect', resolve)
        client.once('connect_error', reject)
        client.connect()
      })
    }
    const [host, one, two] = clients

    const created = await host.timeout(2_000).emitWithAck('host:create')
    if (!created.ok) assert.fail(created.error)
    assert.equal(created.data.room.players.length, 0, 'the host is not a player')
    const roomCode = created.data.room.code

    for (const [client, nickname] of [[one, 'Player One'], [two, 'Player Two']] as const) {
      const joined = await client.timeout(2_000).emitWithAck('room:join', { roomCode, nickname, look: DEFAULT_LOOK })
      if (!joined.ok) assert.fail(joined.error)
      client.emit('player:ready', true)
    }
    await waitFor(host, 'room:state', (room: RoomState) => room.players.length === 2 && room.players.every((p) => p.ready))

    const strategyPhase = waitFor(host, 'room:state', (room: RoomState) => room.match?.phase === 'strategy')
    const started = await two.timeout(2_000).emitWithAck('game:start')
    assert.ok(started.ok, 'any player can start the match')
    await strategyPhase

    // Locking in early starts the battle; the quiz pauses it after a couple of beats.
    const battle = waitFor(host, 'room:state', (room: RoomState) => room.match?.phase === 'battle')
    const paused = waitFor(host, 'room:state', (room: RoomState) => room.match?.pausedForQuiz === true)
    const activeStates = clients.map((client) => waitFor(client, 'quiz:state', quizIs('active')))
    for (const client of [one, two]) {
      const locked = await client.timeout(2_000).emitWithAck('strategy:submit', DEFAULT_STRATEGY)
      assert.ok(locked.ok)
    }
    await battle
    const pausedState = await paused
    assert.equal(pausedState.match!.frame.beat, 2, 'the battle played two beats before the quiz')
    const [hostActive, firstActive, secondActive] = await Promise.all(activeStates)
    assert.deepEqual(firstActive, secondActive)
    assert.deepEqual(hostActive, firstActive, 'the host screen sees the same quiz')
    if (!firstActive) assert.fail('Expected an active quiz.')
    assert.equal('correctChoiceId' in firstActive.question, false)

    const completedStates = [one, two].map((client) => waitFor(client, 'quiz:state', quizIs('completed')))
    const choiceIds = firstActive.question.choices.map(({ id }) => id)
    assert.deepEqual(choiceIds, ['swift', 'ruby', 'dart', 'kotlin'])
    const roundId = firstActive.roundId
    assert.ok((await one.timeout(2_000).emitWithAck('quiz:answer', { roundId, choiceId: choiceIds[3] })).ok)
    assert.ok((await two.timeout(2_000).emitWithAck('quiz:answer', { roundId, choiceId: choiceIds[0] })).ok)
    const [firstCompleted, secondCompleted] = await Promise.all(completedStates)
    assert.deepEqual(firstCompleted, secondCompleted)
    if (firstCompleted?.status !== 'completed') assert.fail('Expected a completed quiz result.')
    assert.equal(firstCompleted.result.answerCount, 2)

    const room = rooms.getRoom(roomCode)
    const playerOne = [...room!.players.values()][0]
    assert.equal(firstCompleted.result.correctChoiceId, 'kotlin')
    assert.equal(firstCompleted.result.firstCorrectPlayerId, playerOne.id)
    assert.deepEqual(firstCompleted.question.choices, firstActive.question.choices)
    assert.deepEqual(room!.match!.lastReward, { roundId, playerId: playerOne.id, hp: 2 })

    // After the result, the battle resumes and plays more beats.
    await waitFor(host, 'room:state', (state: RoomState) => !state.match?.pausedForQuiz && (state.match?.frame.beat ?? 0) > 2)

    // The host ends the match: everyone goes back to the lobby.
    const ended = await host.timeout(2_000).emitWithAck('host:end-match')
    assert.ok(ended.ok)
    assert.equal(room!.phase, 'lobby')
  } finally {
    clients.forEach((client) => client.disconnect())
    await new Promise<void>((resolve) => io.close(() => resolve()))
  }
})

test('quiz messages without a reply callback are ignored instead of crashing the server', { timeout: 5_000 }, async () => {
  const httpServer = createServer()
  const io: GameServer = new Server(httpServer)
  const rooms = new RoomManager()
  registerLobby(io, rooms)
  registerQuizHandlers(io, rooms, new QuizCoordinator({ publish: () => {} }))
  // Before the fix, calling the missing callback threw inside the server and took the whole process down.
  const crashes: unknown[] = []
  const onCrash = (error: unknown) => crashes.push(error)
  process.on('uncaughtException', onCrash)
  let client: TestClient | undefined

  try {
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    const address = httpServer.address()
    assert.ok(address && typeof address !== 'string')
    const socket: TestClient = createClient(`http://127.0.0.1:${address.port}`, { autoConnect: false, transports: ['websocket'] })
    client = socket
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve)
      socket.once('connect_error', reject)
      socket.connect()
    })

    // A modified client can send these without the reply callback the real app always passes.
    const raw = socket as unknown as { emit: (event: string, ...args: unknown[]) => void }
    raw.emit('quiz:sync')
    raw.emit('quiz:answer', { roundId: 'round', choiceId: 'choice' })

    // The server is still there and answers the next request.
    const created = await socket.timeout(2_000).emitWithAck('host:create')
    assert.ok(created.ok)
    assert.deepEqual(crashes, [])
  } finally {
    process.off('uncaughtException', onCrash)
    client?.disconnect()
    await new Promise<void>((resolve) => io.close(() => resolve()))
  }
})
