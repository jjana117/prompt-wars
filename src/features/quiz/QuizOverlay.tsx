import { useEffect, useState } from 'react'
import type { PublicQuizQuestion, QuizRoundResult } from '../../../shared/quiz.ts'
import './QuizOverlay.css'

export type QuizOverlayState =
  | {
      roundId: string
      question: PublicQuizQuestion
      endsAt: number
      status: 'active'
    }
  | {
      roundId: string
      question: PublicQuizQuestion
      endsAt: number
      status: 'completed'
      result: QuizRoundResult
    }

interface QuizOverlayProps {
  quiz: QuizOverlayState
  submittedChoiceId: string | null
  onAnswer: (choiceId: string) => void
}

export function QuizOverlay({ quiz, submittedChoiceId, onAnswer }: QuizOverlayProps) {
  const [now, setNow] = useState(Date.now)
  const remainingSeconds = Math.max(0, Math.ceil((quiz.endsAt - now) / 1000))
  const canAnswer = quiz.status === 'active' && !submittedChoiceId && remainingSeconds > 0

  useEffect(() => {
    if (quiz.status !== 'active') return

    const intervalId = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(intervalId)
  }, [quiz.endsAt, quiz.roundId, quiz.status])

  if (quiz.status === 'completed') {
    const correctChoice = quiz.question.choices.find(
      (choice) => choice.id === quiz.result.correctChoiceId,
    )

    return (
      <section
        className="quiz-overlay quiz-overlay--completed"
        role="region"
        aria-labelledby="quiz-result-answer"
      >
        <div className="quiz-overlay__card quiz-overlay__card--result">
          <p className="quiz-overlay__eyebrow">Brain Boost</p>
          <div className="quiz-overlay__result quiz-overlay__result--fullscreen" aria-live="assertive">
            <p className="quiz-overlay__result-label">Time's up · correct answer</p>
            <h2 className="quiz-overlay__result-answer" id="quiz-result-answer">
              {correctChoice?.label ?? 'Correct answer unavailable'}
            </h2>
            <p className="quiz-overlay__result-first">
              {quiz.result.firstCorrectPlayerId
                ? `First correct: ${quiz.result.firstCorrectPlayerId}`
                : 'No correct answers this round.'}
            </p>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="quiz-overlay" role="region" aria-labelledby="quiz-title">
      <div className="quiz-overlay__card">
        <div className="quiz-overlay__topline">
          <p className="quiz-overlay__eyebrow">Brain Boost</p>
          <p className="quiz-overlay__timer" aria-live="polite">
            <span aria-hidden="true">⏱</span> {remainingSeconds}s
          </p>
        </div>

        <h2 className="quiz-overlay__question" id="quiz-title">
          {quiz.question.prompt}
        </h2>

        <div className="quiz-overlay__choices" role="group" aria-label="Answer choices">
          {quiz.question.choices.map((choice, index) => {
            const isSelected = submittedChoiceId === choice.id
            return (
              <button
                className={`quiz-overlay__choice${isSelected ? ' quiz-overlay__choice--selected' : ''}`}
                type="button"
                key={choice.id}
                onClick={() => onAnswer(choice.id)}
                disabled={!canAnswer}
                aria-pressed={isSelected}
              >
                <span className="quiz-overlay__choice-key" aria-hidden="true">
                  {String.fromCharCode(65 + index)}
                </span>
                <span>{choice.label}</span>
              </button>
            )
          })}
        </div>

        <p className="quiz-overlay__status" aria-live="polite">
          {submittedChoiceId
            ? 'Answer submitted. Waiting for the round to finish.'
            : remainingSeconds === 0
              ? "Time's up. Waiting for the result."
              : 'Choose one answer before time runs out.'}
        </p>
      </div>
    </section>
  )
}