import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createQuizRound,
  finishQuizRound,
  isQuizDue,
  QUIZ_TIMING,
  submitQuizAnswer,
  toPublicQuizQuestion,
  type QuizQuestion,
} from './quiz.ts'
import { QUIZ_QUESTIONS } from './quizQuestions.ts'

const question: QuizQuestion = {
  id: 'test-question',
  prompt: 'Pick the correct answer.',
  choices: [
    { id: 'correct', label: 'Correct' },
    { id: 'wrong', label: 'Wrong' },
  ],
  correctChoiceId: 'correct',
}

function createRound(playerIds = ['player-a', 'player-b']) {
  return createQuizRound(question, {
    id: 'round-1',
    playerIds,
    startedAt: 1_000,
  })
}

test('uses the specified cadence and answer-window defaults', () => {
  assert.equal(QUIZ_TIMING.intervalMs, 20_000)
  assert.equal(QUIZ_TIMING.answerWindowMs, 5_000)
  assert.equal(isQuizDue(20_999, 1_000), false)
  assert.equal(isQuizDue(21_000, 1_000), true)
  assert.equal(isQuizDue(3_000, 1_000, 2_000), true)
})

test('records valid answers once and completes when all players have answered', () => {
  const firstAnswer = submitQuizAnswer(createRound(), 'player-a', 'wrong', 2_000)
  assert.equal(firstAnswer.accepted, true)
  if (!firstAnswer.accepted) return

  const duplicate = submitQuizAnswer(firstAnswer.round, 'player-a', 'correct', 2_100)
  assert.equal(duplicate.accepted, false)
  if (duplicate.accepted) return
  assert.equal(duplicate.reason, 'duplicate-answer')

  const finalAnswer = submitQuizAnswer(firstAnswer.round, 'player-b', 'correct', 2_500)
  assert.equal(finalAnswer.accepted, true)
  if (!finalAnswer.accepted) return

  assert.equal(finalAnswer.round.status, 'completed')
  assert.deepEqual(finalAnswer.round.result, {
    roundId: 'round-1',
    questionId: 'test-question',
    correctChoiceId: 'correct',
    firstCorrectPlayerId: 'player-b',
    answerCount: 2,
  })
})

test('rejects unknown players and invalid choices without recording them', () => {
  const round = createRound()
  const unknownPlayer = submitQuizAnswer(round, 'spectator', 'correct', 2_000)
  assert.equal(unknownPlayer.accepted, false)
  if (unknownPlayer.accepted) return
  assert.equal(unknownPlayer.reason, 'unknown-player')

  const invalidChoice = submitQuizAnswer(round, 'player-a', 'not-an-option', 2_000)
  assert.equal(invalidChoice.accepted, false)
  if (invalidChoice.accepted) return
  assert.equal(invalidChoice.reason, 'invalid-choice')
  assert.equal(invalidChoice.round.answers.length, 0)
})

test('closes at the deadline and rejects late answers', () => {
  const round = createRound()
  const beforeDeadline = finishQuizRound(round, round.endsAt - 1)
  assert.equal(beforeDeadline.status, 'active')

  const lateAnswer = submitQuizAnswer(round, 'player-a', 'correct', round.endsAt)
  assert.equal(lateAnswer.accepted, false)
  if (lateAnswer.accepted) return
  assert.equal(lateAnswer.reason, 'deadline-passed')
  assert.equal(lateAnswer.round.status, 'completed')
  assert.equal(lateAnswer.round.result?.answerCount, 0)
  assert.equal(lateAnswer.round.result?.firstCorrectPlayerId, null)
})

test('preserves the first correct player and does not expose the answer publicly', () => {
  const firstCorrect = submitQuizAnswer(createRound(), 'player-a', 'correct', 1_500)
  assert.equal(firstCorrect.accepted, true)
  if (!firstCorrect.accepted) return

  const secondCorrect = submitQuizAnswer(firstCorrect.round, 'player-b', 'correct', 1_600)
  assert.equal(secondCorrect.accepted, true)
  if (!secondCorrect.accepted) return
  assert.equal(secondCorrect.round.result?.firstCorrectPlayerId, 'player-a')

  assert.deepEqual(toPublicQuizQuestion(question), {
    id: question.id,
    prompt: question.prompt,
    choices: question.choices,
  })
  assert.ok(QUIZ_QUESTIONS.every((quizQuestion) => !('correctChoiceId' in toPublicQuizQuestion(quizQuestion))))
})

test('contains exactly 50 plugin and tool questions with unique IDs and valid answer keys', () => {
  assert.equal(QUIZ_QUESTIONS.length, 50)
  assert.equal(new Set(QUIZ_QUESTIONS.map((quizQuestion) => quizQuestion.id)).size, QUIZ_QUESTIONS.length)
  const questionIds = new Set(QUIZ_QUESTIONS.map((quizQuestion) => quizQuestion.id))
  for (const id of ['ide-plugin-purpose', 'jetbrains-marketplace', 'toolbox-app', 'dottrace-profiler', 'dotmemory-profiler']) {
    assert.ok(questionIds.has(id), `Missing question: ${id}`)
  }
  assert.ok(QUIZ_QUESTIONS.every((quizQuestion) =>
    quizQuestion.choices.length === 4
      && new Set(quizQuestion.choices.map((choice) => choice.id)).size === 4,
  ))
  assert.ok(QUIZ_QUESTIONS.every((quizQuestion) =>
    quizQuestion.choices.some((choice) => choice.id === quizQuestion.correctChoiceId),
  ))
})