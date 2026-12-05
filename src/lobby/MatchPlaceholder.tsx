import { useState } from 'react'
import type { RoomState } from '../../shared/protocol.ts'
import { QuizOverlay } from '../features/quiz/QuizOverlay.tsx'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import type { Lobby } from './useLobby.ts'

// TODO(game-logic): replace with the battle arena / prompt builder once the match flow exists.
export function MatchPlaceholder({ lobby, room }: { lobby: Lobby; room: RoomState }) {
  const [submittedAnswer, setSubmittedAnswer] = useState<{ roundId: string; choiceId: string } | null>(null)
  const quiz = lobby.quiz

  if (quiz) {
    const firstCorrectPlayerId =
      quiz.status === 'completed' && quiz.result.firstCorrectPlayerId
        ? room.players.find((player) => player.id === quiz.result.firstCorrectPlayerId)?.nickname
          ?? quiz.result.firstCorrectPlayerId
        : null
    const displayQuiz = quiz.status === 'completed'
      ? { ...quiz, result: { ...quiz.result, firstCorrectPlayerId } }
      : quiz

    return (
      <QuizOverlay
        quiz={displayQuiz}
        submittedChoiceId={submittedAnswer?.roundId === quiz.roundId ? submittedAnswer.choiceId : null}
        onAnswer={(choiceId) => {
          setSubmittedAnswer({ roundId: quiz.roundId, choiceId })
          void lobby.submitQuizAnswer(quiz.roundId, choiceId)
        }}
      />
    )
  }

  return (
    <main className="screen center">
      <h1 className="logo">Match started!</h1>
      <div className="robot-lineup">
        {room.players.map((p) => (
          <figure key={p.id}>
            <RobotAvatar look={p.look} size={88} className="bob" />
            <figcaption>{p.nickname}</figcaption>
          </figure>
        ))}
      </div>
      <p className="hint">The battle arena isn't built yet. This is where the match will happen.</p>
      <button className="btn btn-ghost btn-small" onClick={lobby.leaveRoom}>
        Leave match
      </button>
    </main>
  )
}
