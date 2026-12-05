import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { QuizQuestion } from '../../shared/quiz.ts'
import { QuizCoordinator } from './QuizCoordinator.ts'

const question: QuizQuestion = {
  id: 'quiz-test',
  prompt: 'Choose the answer.',
  choices: [
    { id: 'yes', label: 'Yes' },
    { id: 'no', label: 'No' },
  ],
  correctChoiceId: 'yes',
}

class FakeClock {
  now = 1_000
  private nextId = 0
  private readonly tasks = new Map<number, { dueAt: number; callback: () => void }>()

  setTimer = (callback: () => void, delayMs: number): number => {
    const id = ++this.nextId
    this.tasks.set(id, { dueAt: this.now + delayMs, callback })
    return id
  }

  clearTimer = (timer: unknown): void => {
    this.tasks.delete(timer as number)
  }

  advance(milliseconds: number): void {
    const target = this.now + milliseconds
    while (true) {
      const next = [...this.tasks.entries()]
        .filter(([, task]) => task.dueAt <= target)
        .sort((a, b) => a[1].dueAt - b[1].dueAt)[0]
      if (!next) break
      this.tasks.delete(next[0])
      this.now = next[1].dueAt
      next[1].callback()
    }
    this.now = target
  }
}

function createCoordinator(clock: FakeClock, states: Array<unknown>) {
  let round = 0
  return new QuizCoordinator({
    publish: (_roomCode, state) => states.push(state),
    now: () => clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    chooseQuestion: () => question,
    createRoundId: () => `round-${++round}`,
  })
}

test('starts a shared round on cadence, records answers, and broadcasts a result before resuming', () => {
  const clock = new FakeClock()
  const states: Array<unknown> = []
  const coordinator = createCoordinator(clock, states)

  coordinator.startRoom('ABCD', ['player-a', 'player-b'])
  clock.advance(19_999)
  assert.equal(states.length, 0)
  clock.advance(1)

  const active = coordinator.getState('ABCD')
  assert.equal(active?.status, 'active')
  if (!active || active.status !== 'active') assert.fail('Expected an active quiz round.')
  assert.equal('correctChoiceId' in active.question, false)

  assert.equal(coordinator.submitAnswer('ABCD', 'player-a', active.roundId, 'no')?.accepted, true)
  const duplicate = coordinator.submitAnswer('ABCD', 'player-a', active.roundId, 'yes')
  assert.equal(duplicate?.accepted, false)
  if (!duplicate || duplicate.accepted) assert.fail('Expected a duplicate answer to be rejected.')
  assert.equal(duplicate.reason, 'duplicate-answer')

  assert.equal(coordinator.submitAnswer('ABCD', 'player-b', active.roundId, 'yes')?.accepted, true)
  const completed = coordinator.getState('ABCD')
  assert.equal(completed?.status, 'completed')
  if (!completed || completed.status !== 'completed') assert.fail('Expected the result to be broadcast.')
  assert.equal(completed.result.firstCorrectPlayerId, 'player-b')

  clock.advance(3_000)
  assert.equal(coordinator.getState('ABCD'), null)
  assert.equal(states.at(-1), null)
  assert.equal(states.length, 4)
})

test('finishes a round at timeout and stops all future rounds when its room closes', () => {
  const clock = new FakeClock()
  const states: Array<unknown> = []
  const coordinator = createCoordinator(clock, states)
  coordinator.startRoom('ABCD', ['player-a', 'player-b'])

  clock.advance(25_000)
  const result = coordinator.getState('ABCD')
  assert.equal(result?.status, 'completed')
  if (!result || result.status !== 'completed') assert.fail('Expected timeout result.')
  assert.equal(result.result.answerCount, 0)
  assert.equal(result.result.firstCorrectPlayerId, null)

  coordinator.stopRoom('ABCD')
  clock.advance(60_000)
  assert.equal(coordinator.getState('ABCD'), null)
  assert.equal(states.at(-1), null)
})