import { useState } from 'react'
import type { PublicMatchState, PublicPlayer, RoomState } from '../../shared/protocol.ts'
import { HealthBar } from '../components/HealthBar.tsx'
import { Icon } from '../components/Icon.tsx'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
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
  // Knocked-out players can't answer quizzes; they keep watching.
  const knockedOut = (match.fighters.find((f) => f.playerId === me.id)?.hp ?? 0) <= 0
  const quiz = knockedOut ? null : lobby.quiz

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
                  ? 'You (+2 HP)'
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

  if (match.phase === 'finished') return <MatchResults room={room} me={me} match={match} />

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

/** Phone when the match is over: who won and the final health of every robot. */
function MatchResults({ room, me, match }: { room: RoomState; me: PublicPlayer; match: PublicMatchState }) {
  const winnerId = match.result?.winnerId ?? null
  const winner = room.players.find((p) => p.id === winnerId)
  const ranking = [...match.fighters].sort((a, b) => b.hp - a.hp)
  return (
    <main className="screen center results">
      {winner ? <RobotAvatar look={winner.look} size={140} className="bob" /> : null}
      {winner && (
        <span className="winner-badge">
          <Icon name="trophy" size={18} /> Winner
        </span>
      )}
      <h1 className="logo">{winnerId === me.id ? 'You win!' : winner ? `${winner.nickname} wins!` : 'Draw!'}</h1>
      <p className="hint">
        {match.result?.reason === 'knockout' ? 'Last robot standing.' : 'Time is up: the highest HP wins.'}
      </p>
      <ol className="results-list">
        {ranking.map((fighter) => {
          const player = room.players.find((p) => p.id === fighter.playerId)
          if (!player) return null
          return (
            <li key={fighter.playerId} className={fighter.playerId === me.id ? 'is-me' : ''}>
              <RobotAvatar look={player.look} size={40} />
              <span className="player-name">{player.nickname}</span>
              <HealthBar hp={fighter.hp} maxHp={fighter.maxHp} showLabel />
            </li>
          )
        })}
      </ol>
      <p className="hint">The host can start a new round from the big screen.</p>
    </main>
  )
}
