import { randomInt, randomUUID } from 'node:crypto'
import {
  createQuizRound,
  finishQuizRound,
  QUIZ_TIMING,
  submitQuizAnswer,
  toPublicQuizQuestion,
  type AnswerSubmission,
  type PublicQuizRoundState,
  type QuizQuestion,
  type QuizRound,
} from '../../shared/quiz.ts'
import { QUIZ_QUESTIONS } from '../../shared/quizQuestions.ts'

interface RoomQuiz {
  roomCode: string
  playerIds: string[]
  lastStartedAt: number
  round: QuizRound | null
  timers: Set<unknown>
  /** Set for a one-off round (runRound): called after the result has been shown, instead of scheduling more rounds. */
  onFinished?: () => void
}

export interface QuizCoordinatorOptions {
  publish: (roomCode: string, state: PublicQuizRoundState | null) => void
  intervalMs?: number
  answerWindowMs?: number
  resultDisplayMs?: number
  now?: () => number
  setTimer?: (callback: () => void, delayMs: number) => unknown
  clearTimer?: (timer: unknown) => void
  chooseQuestion?: () => QuizQuestion
  randomIndex?: (exclusiveMax: number) => number
  createRoundId?: () => string
}

export class QuizCoordinator {
  private readonly rooms = new Map<string, RoomQuiz>()
  private readonly intervalMs: number
  private readonly answerWindowMs: number
  private readonly resultDisplayMs: number
  private readonly now: () => number
  private readonly setTimer: (callback: () => void, delayMs: number) => unknown
  private readonly clearTimer: (timer: unknown) => void
  private readonly chooseQuestion: () => QuizQuestion
  private readonly randomIndex: (exclusiveMax: number) => number
  private readonly createRoundId: () => string
  private readonly options: QuizCoordinatorOptions

  constructor(options: QuizCoordinatorOptions) {
    this.options = options
    this.intervalMs = options.intervalMs ?? QUIZ_TIMING.intervalMs
    this.answerWindowMs = options.answerWindowMs ?? QUIZ_TIMING.answerWindowMs
    this.resultDisplayMs = options.resultDisplayMs ?? QUIZ_TIMING.resultDisplayMs
    this.now = options.now ?? Date.now
    this.setTimer = options.setTimer ?? ((callback, delayMs) => setTimeout(callback, delayMs))
    this.clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>))
    this.randomIndex = options.randomIndex ?? randomInt
    this.chooseQuestion = options.chooseQuestion ?? (() => QUIZ_QUESTIONS[this.randomIndex(QUIZ_QUESTIONS.length)])
    this.createRoundId = options.createRoundId ?? randomUUID
  }

  startRoom(roomCode: string, playerIds: readonly string[]): void {
    this.stopRoom(roomCode)
    const quiz: RoomQuiz = {
      roomCode,
      playerIds: [...playerIds],
      lastStartedAt: this.now(),
      round: null,
      timers: new Set(),
    }
    this.rooms.set(roomCode, quiz)
    this.scheduleNextRound(quiz, quiz.lastStartedAt + this.intervalMs)
  }

  /**
   * Runs a single quiz round right away (e.g. to pause a battle). `onFinished` is called once the result has been
   * shown and the quiz is cleared. Stopping the room cancels it without calling `onFinished`.
   */
  runRound(roomCode: string, playerIds: readonly string[], onFinished: () => void): void {
    this.stopRoom(roomCode)
    const quiz: RoomQuiz = {
      roomCode,
      playerIds: [...playerIds],
      lastStartedAt: this.now(),
      round: null,
      timers: new Set(),
      onFinished,
    }
    this.rooms.set(roomCode, quiz)
    this.startRound(quiz)
  }

  stopRoom(roomCode: string): void {
    const quiz = this.rooms.get(roomCode)
    if (!quiz) return
    this.rooms.delete(roomCode)
    this.clearTimers(quiz)
    this.options.publish(roomCode, null)
  }

  getState(roomCode: string): PublicQuizRoundState | null {
    const round = this.rooms.get(roomCode)?.round
    return round ? this.toPublicState(round) : null
  }

  submitAnswer(roomCode: string, playerId: string, roundId: string, choiceId: string): AnswerSubmission | null {
    const quiz = this.rooms.get(roomCode)
    if (!quiz?.round || quiz.round.id !== roundId) return null

    const submission = submitQuizAnswer(quiz.round, playerId, choiceId, this.now())
    if (submission.round.status === 'completed') {
      this.completeRound(quiz, submission.round)
    } else if (submission.accepted) {
      quiz.round = submission.round
      this.options.publish(roomCode, this.toPublicState(submission.round))
    }
    return submission
  }

  private startRound(quiz: RoomQuiz): void {
    if (this.rooms.get(quiz.roomCode) !== quiz) return
    const startedAt = this.now()
    const question = this.chooseQuestion()
    // Shuffle once for the room so players and reconnecting clients see the same order.
    const choices = [...question.choices]
    for (let index = choices.length - 1; index > 0; index--) {
      const swap = this.randomIndex(index + 1)
      const choice = choices[index]
      choices[index] = choices[swap]
      choices[swap] = choice
    }
    const round = createQuizRound({ ...question, choices }, {
      id: this.createRoundId(),
      playerIds: quiz.playerIds,
      startedAt,
      answerWindowMs: this.answerWindowMs,
    })
    quiz.lastStartedAt = startedAt
    quiz.round = round
    this.options.publish(quiz.roomCode, this.toPublicState(round))
    this.schedule(quiz, () => {
      if (!quiz.round) return
      this.completeRound(quiz, finishQuizRound(quiz.round, this.now()))
    }, round.endsAt - this.now())
  }

  private completeRound(quiz: RoomQuiz, round: QuizRound): void {
    if (quiz.round?.status === 'completed' || round.status !== 'completed') return
    quiz.round = round
    this.clearTimers(quiz)
    this.options.publish(quiz.roomCode, this.toPublicState(round))
    this.schedule(quiz, () => {
      quiz.round = null
      if (quiz.onFinished) {
        this.rooms.delete(quiz.roomCode)
        this.options.publish(quiz.roomCode, null)
        quiz.onFinished()
        return
      }
      this.options.publish(quiz.roomCode, null)
      this.scheduleNextRound(quiz, quiz.lastStartedAt + this.intervalMs)
    }, this.resultDisplayMs)
  }

  private scheduleNextRound(quiz: RoomQuiz, dueAt: number): void {
    this.schedule(quiz, () => this.startRound(quiz), dueAt - this.now())
  }

  private schedule(quiz: RoomQuiz, callback: () => void, delayMs: number): void {
    const timer = this.setTimer(() => {
      quiz.timers.delete(timer)
      if (this.rooms.get(quiz.roomCode) === quiz) callback()
    }, Math.max(0, delayMs))
    quiz.timers.add(timer)
  }

  private clearTimers(quiz: RoomQuiz): void {
    for (const timer of quiz.timers) this.clearTimer(timer)
    quiz.timers.clear()
  }

  private toPublicState(round: QuizRound): PublicQuizRoundState {
    const state = {
      roundId: round.id,
      question: toPublicQuizQuestion(round.question),
      startedAt: round.startedAt,
      endsAt: round.endsAt,
    }
    return round.status === 'completed'
      ? { ...state, status: 'completed', result: round.result! }
      : { ...state, status: 'active' }
  }
}
