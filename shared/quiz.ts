export const QUIZ_TIMING = {
  intervalMs: 20_000,
  answerWindowMs: 7_000,
  resultDisplayMs: 3_000,
} as const

export interface QuizChoice {
  id: string
  label: string
}

export interface QuizQuestion {
  id: string
  prompt: string
  choices: QuizChoice[]
  correctChoiceId: string
}

export type PublicQuizQuestion = Omit<QuizQuestion, 'correctChoiceId'>

export interface QuizAnswer {
  playerId: string
  choiceId: string
  submittedAt: number
}

export interface QuizRoundResult {
  roundId: string
  questionId: string
  correctChoiceId: string
  firstCorrectPlayerId: string | null
  answerCount: number
}

export type PublicQuizRoundState =
  | {
      roundId: string
      question: PublicQuizQuestion
      startedAt: number
      endsAt: number
      status: 'active'
    }
  | {
      roundId: string
      question: PublicQuizQuestion
      startedAt: number
      endsAt: number
      status: 'completed'
      result: QuizRoundResult
    }

export interface QuizRound {
  id: string
  question: QuizQuestion
  playerIds: string[]
  startedAt: number
  endsAt: number
  answers: QuizAnswer[]
  firstCorrectPlayerId: string | null
  status: 'active' | 'completed'
  result?: QuizRoundResult
}

export interface CreateQuizRoundOptions {
  id: string
  playerIds: readonly string[]
  startedAt: number
  answerWindowMs?: number
}

export type AnswerRejectionReason =
  | 'round-complete'
  | 'deadline-passed'
  | 'unknown-player'
  | 'duplicate-answer'
  | 'invalid-choice'

export type AnswerSubmission =
  | { accepted: true; round: QuizRound }
  | { accepted: false; reason: AnswerRejectionReason; round: QuizRound }

export function isQuizDue(
  now: number,
  lastQuizStartedAt: number,
  intervalMs: number = QUIZ_TIMING.intervalMs,
): boolean {
  if (!Number.isFinite(now) || !Number.isFinite(lastQuizStartedAt)) {
    throw new RangeError('Quiz timestamps must be finite numbers.')
  }
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new RangeError('Quiz interval must be a positive finite number.')
  }

  return now >= lastQuizStartedAt + intervalMs
}

export function createQuizRound(
  question: QuizQuestion,
  options: CreateQuizRoundOptions,
): QuizRound {
  validateQuestion(question)
  if (!options.id.trim()) throw new Error('Round ID cannot be empty.')
  if (options.playerIds.length === 0) throw new Error('A quiz round needs at least one player.')
  if (new Set(options.playerIds).size !== options.playerIds.length) {
    throw new Error('Player IDs in a quiz round must be unique.')
  }
  if (options.playerIds.some((playerId) => !playerId.trim())) {
    throw new Error('Player IDs cannot be empty.')
  }
  if (!Number.isFinite(options.startedAt) || options.startedAt < 0) {
    throw new RangeError('Quiz start time must be a non-negative finite number.')
  }

  const answerWindowMs = options.answerWindowMs ?? QUIZ_TIMING.answerWindowMs
  if (!Number.isFinite(answerWindowMs) || answerWindowMs <= 0) {
    throw new RangeError('Quiz answer window must be a positive finite number.')
  }

  return {
    id: options.id,
    question: {
      ...question,
      choices: question.choices.map((choice) => ({ ...choice })),
    },
    playerIds: [...options.playerIds],
    startedAt: options.startedAt,
    endsAt: options.startedAt + answerWindowMs,
    answers: [],
    firstCorrectPlayerId: null,
    status: 'active',
  }
}

export function submitQuizAnswer(
  round: QuizRound,
  playerId: string,
  choiceId: string,
  submittedAt: number,
): AnswerSubmission {
  if (round.status === 'completed') {
    return { accepted: false, reason: 'round-complete', round }
  }
  if (!Number.isFinite(submittedAt)) {
    throw new RangeError('Answer submission time must be a finite number.')
  }
  if (submittedAt >= round.endsAt) {
    return {
      accepted: false,
      reason: 'deadline-passed',
      round: finishQuizRound(round, submittedAt),
    }
  }
  if (!round.playerIds.includes(playerId)) {
    return { accepted: false, reason: 'unknown-player', round }
  }
  if (round.answers.some((answer) => answer.playerId === playerId)) {
    return { accepted: false, reason: 'duplicate-answer', round }
  }
  if (!round.question.choices.some((choice) => choice.id === choiceId)) {
    return { accepted: false, reason: 'invalid-choice', round }
  }

  const isCorrect = choiceId === round.question.correctChoiceId
  const answeredRound: QuizRound = {
    ...round,
    answers: [...round.answers, { playerId, choiceId, submittedAt }],
    firstCorrectPlayerId:
      round.firstCorrectPlayerId ?? (isCorrect ? playerId : null),
  }

  return {
    accepted: true,
    round:
      answeredRound.answers.length === answeredRound.playerIds.length
        ? completeQuizRound(answeredRound)
        : answeredRound,
  }
}

export function finishQuizRound(round: QuizRound, now: number): QuizRound {
  if (!Number.isFinite(now)) {
    throw new RangeError('Quiz finish time must be a finite number.')
  }
  if (round.status === 'completed' || now < round.endsAt) return round
  return completeQuizRound(round)
}

export function toPublicQuizQuestion(question: QuizQuestion): PublicQuizQuestion {
  return {
    id: question.id,
    prompt: question.prompt,
    choices: question.choices.map((choice) => ({ ...choice })),
  }
}

function completeQuizRound(round: QuizRound): QuizRound {
  return {
    ...round,
    status: 'completed',
    result: {
      roundId: round.id,
      questionId: round.question.id,
      correctChoiceId: round.question.correctChoiceId,
      firstCorrectPlayerId: round.firstCorrectPlayerId,
      answerCount: round.answers.length,
    },
  }
}

function validateQuestion(question: QuizQuestion): void {
  if (!question.id.trim() || !question.prompt.trim()) {
    throw new Error('Quiz question ID and prompt cannot be empty.')
  }
  if (question.choices.length < 2) {
    throw new Error('A quiz question needs at least two choices.')
  }
  if (question.choices.some((choice) => !choice.id.trim() || !choice.label.trim())) {
    throw new Error('Quiz choices need non-empty IDs and labels.')
  }
  if (new Set(question.choices.map((choice) => choice.id)).size !== question.choices.length) {
    throw new Error('Quiz choice IDs must be unique.')
  }
  if (!question.choices.some((choice) => choice.id === question.correctChoiceId)) {
    throw new Error('The correct answer must match one of the question choices.')
  }
}