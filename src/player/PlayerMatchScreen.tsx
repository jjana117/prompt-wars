import { useState } from 'react'
import type { PublicMatchState, PublicPlayer, RoomState } from '../../shared/protocol.ts'
import { QuizOverlay } from '../features/quiz/QuizOverlay.tsx'
import type { Lobby } from '../lobby/useLobby.ts'
import { BattleHud } from './BattleHud.tsx'
import { PromptBuilder } from './PromptBuilder.tsx'

interface Props {
  lobby: Lobby
  room: RoomState
  me: PublicPlayer
  match: PublicMatchState
}

/** Phone during the match: prompt builder in the strategy phase, HUD in the battle phase, quiz on top when it pops up. */
export function PlayerMatchScreen({ lobby, room, me, match }: Props) {
  const [submittedAnswer, setSubmittedAnswer] = useState<{ roundId: string; choiceId: string } | null>(null)
  const quiz = lobby.quiz

  // The quiz pops up on top of the current screen, which stays mounted underneath.
  let overlay = null
  if (quiz) {
    // The overlay shows a name for the first correct player, not an id.
    const displayQuiz =
      quiz.status === 'completed'
        ? {
            ...quiz,
            result: {
              ...quiz.result,
              firstCorrectPlayerId: quiz.result.firstCorrectPlayerId
                ? quiz.result.firstCorrectPlayerId === me.id
                  ? 'You! +2 HP'
                  : (room.players.find((p) => p.id === quiz.result.firstCorrectPlayerId)?.nickname ?? 'Someone')
                : null,
            },
          }
        : quiz
    overlay = (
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
    <>
      {match.phase === 'strategy' ? (
        // Keyed by round so the builder starts fresh (from the saved strategy) every strategy phase.
        <PromptBuilder key={match.round} lobby={lobby} room={room} me={me} match={match} />
      ) : (
        <BattleHud lobby={lobby} room={room} me={me} match={match} quizOpen={!!quiz} />
      )}
      {overlay}
    </>
  )
}
