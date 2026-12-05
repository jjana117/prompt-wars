import { useEffect, useState } from 'react'
import { QUIZ_QUESTIONS } from '../shared/quizQuestions.ts'
import { QUIZ_TIMING, toPublicQuizQuestion } from '../shared/quiz.ts'
import type { QuizRoundResult } from '../shared/quiz.ts'
import { QuizOverlay } from './features/quiz/QuizOverlay.tsx'
import type { QuizOverlayState } from './features/quiz/QuizOverlay.tsx'
import './App.css'

const previewQuestion = QUIZ_QUESTIONS[0]

function createPreviewQuiz(): QuizOverlayState {
  return {
    roundId: 'preview-round',
    question: toPublicQuizQuestion(previewQuestion),
    endsAt: Date.now() + QUIZ_TIMING.answerWindowMs,
    status: 'active',
  }
}

function createPreviewResult(quiz: Extract<QuizOverlayState, { status: 'active' }>): QuizOverlayState {
  const result: QuizRoundResult = {
    roundId: quiz.roundId,
    questionId: quiz.question.id,
    correctChoiceId: previewQuestion.correctChoiceId,
    firstCorrectPlayerId: 'Player 2',
    answerCount: 3,
  }

  return { ...quiz, status: 'completed', result }
}

function App() {
  const [quiz, setQuiz] = useState<QuizOverlayState>(createPreviewQuiz)
  const [submittedChoiceId, setSubmittedChoiceId] = useState<string | null>(null)

  useEffect(() => {
    if (quiz.status !== 'active') return

    const timeoutId = window.setTimeout(() => {
      setQuiz((currentQuiz) =>
        currentQuiz.status === 'active' && currentQuiz.roundId === quiz.roundId
          ? createPreviewResult(currentQuiz)
          : currentQuiz,
      )
    }, Math.max(0, quiz.endsAt - Date.now()))

    return () => window.clearTimeout(timeoutId)
  }, [quiz.endsAt, quiz.roundId, quiz.status])

  const showExampleResult = () => {
    if (quiz.status === 'active') setQuiz(createPreviewResult(quiz))
  }

  const resetPreview = () => {
    setQuiz(createPreviewQuiz())
    setSubmittedChoiceId(null)
  }

  return (
    <main className={`app-preview${quiz.status === 'completed' ? ' app-preview--result' : ''}`}>
      {quiz.status === 'active' && (
        <header className="app-preview__header">
          <p className="app-preview__eyebrow">Prompt Wars · UI preview</p>
          <h1>Brain Boost</h1>
          <p className="app-preview__note">
            Preview only: answers are not sent anywhere and no match is running.
          </p>
        </header>
      )}

      <QuizOverlay
        quiz={quiz}
        submittedChoiceId={submittedChoiceId}
        onAnswer={setSubmittedChoiceId}
      />

      <section
        className={`quiz-preview-controls${quiz.status === 'completed' ? ' quiz-preview-controls--result' : ''}`}
        aria-label="Preview controls"
      >
        {quiz.status === 'active' && (
          <button
            type="button"
            className="quiz-preview-controls__button quiz-preview-controls__button--primary"
            onClick={showExampleResult}
          >
            Show sample result
          </button>
        )}
        <button
          type="button"
          className="quiz-preview-controls__button"
          onClick={resetPreview}
        >
          Reset preview
        </button>
      </section>
    </main>
  )
}

export default App
