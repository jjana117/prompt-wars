import { useEffect, useState } from 'react'
import { QUIZ_QUESTIONS } from '../shared/quizQuestions.ts'
import { QUIZ_TIMING, toPublicQuizQuestion } from '../shared/quiz.ts'
import type { QuizRoundResult } from '../shared/quiz.ts'
import { QuizOverlay } from './features/quiz/QuizOverlay.tsx'
import type { QuizOverlayState } from './features/quiz/QuizOverlay.tsx'
import './App.css'

function createPreviewQuiz(): QuizOverlayState {
  const question = QUIZ_QUESTIONS[Math.floor(Math.random() * QUIZ_QUESTIONS.length)]

  return {
    roundId: 'preview-round',
    question: toPublicQuizQuestion(question),
    endsAt: Date.now() + QUIZ_TIMING.answerWindowMs,
    status: 'active',
  }
}

function createPreviewResult(quiz: Extract<QuizOverlayState, { status: 'active' }>): QuizOverlayState {
  const question = QUIZ_QUESTIONS.find((item) => item.id === quiz.question.id)
  if (!question) throw new Error(`Unknown preview question: ${quiz.question.id}`)

  const result: QuizRoundResult = {
    roundId: quiz.roundId,
    questionId: quiz.question.id,
    correctChoiceId: question.correctChoiceId,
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

  return (
    <main className={`app-preview${quiz.status === 'completed' ? ' app-preview--result' : ''}`}>
      <QuizOverlay
        quiz={quiz}
        submittedChoiceId={submittedChoiceId}
        onAnswer={setSubmittedChoiceId}
      />
    </main>
  )
}

export default App
