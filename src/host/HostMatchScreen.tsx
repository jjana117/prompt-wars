import type { PublicMatchState, RoomState } from '../../shared/protocol.ts'
import type { PublicQuizRoundState } from '../../shared/quiz.ts'
import { HealthBar } from '../components/HealthBar.tsx'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { formatSeconds, useCountdown } from '../components/useCountdown.ts'
import type { Lobby } from '../lobby/useLobby.ts'
import { Arena } from './Arena.tsx'

/** The big screen during a match: the arena, everyone's health, and what phase the match is in. */
export function HostMatchScreen({ lobby, room, match }: { lobby: Lobby; room: RoomState; match: PublicMatchState }) {
  const secondsLeft = useCountdown(match.phaseEndsAt, lobby.clockOffset)
  const lockedIn = match.fighters.filter((f) => f.strategyLocked).length
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.nickname ?? 'Someone'
  const isBattle = match.phase === 'battle'

  return (
    <main className="host-screen host-match">
      <header className="host-header">
        <div>
          <span className="eyebrow">Round {match.round}</span>
          <h1 className="phase-title">{isBattle ? 'Battle!' : 'Strategy phase'}</h1>
        </div>
        <div className="phase-timer mono" aria-label="Time left in this phase">
          {formatSeconds(secondsLeft)}
        </div>
        <div className="host-header-actions">
          <span className="hint">
            Room <strong className="mono">{room.code}</strong>
          </span>
          <button
            className="btn btn-ghost btn-small"
            disabled={lobby.busy}
            onClick={() => confirm('End the match and return to the lobby?') && lobby.endMatch()}
          >
            End match
          </button>
        </div>
      </header>

      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <div className="host-match-grid">
        <div className="arena-wrap">
          <Arena players={room.players} fighters={match.fighters} fighting={isBattle} />
          {!isBattle && (
            <div className="arena-overlay">
              <p className="arena-overlay-title">Players are prompting their robots…</p>
              <p className="hint">
                {lockedIn}/{match.fighters.length} strategies locked in
              </p>
            </div>
          )}
          {lobby.quiz && <QuizBanner quiz={lobby.quiz} nameOf={nameOf} clockOffset={lobby.clockOffset} />}
        </div>

        <aside className="card scoreboard">
          <h2>Robots</h2>
          <ul>
            {[...match.fighters]
              .sort((a, b) => b.hp - a.hp)
              .map((fighter) => {
                const player = room.players.find((p) => p.id === fighter.playerId)
                if (!player) return null
                return (
                  <li key={fighter.playerId} className={player.connected ? '' : 'offline'}>
                    <RobotAvatar look={player.look} size={52} />
                    <div className="scoreboard-info">
                      <span className="player-name">
                        {player.nickname}
                        {!isBattle && <span className="hint">{fighter.strategyLocked ? ' ✓ locked in' : ' · thinking…'}</span>}
                        {!player.connected && <span className="hint"> · offline</span>}
                      </span>
                      <HealthBar hp={fighter.hp} maxHp={fighter.maxHp} size="large" showLabel />
                    </div>
                  </li>
                )
              })}
          </ul>
          {match.lastReward && (
            <p className="reward-note" key={match.lastReward.roundId}>
              🧠 {nameOf(match.lastReward.playerId)} won the last Brain Boost: +{match.lastReward.hp} HP
            </p>
          )}
        </aside>
      </div>
    </main>
  )
}

function QuizBanner({
  quiz,
  nameOf,
  clockOffset,
}: {
  quiz: PublicQuizRoundState
  nameOf: (id: string) => string
  clockOffset: number
}) {
  // Quiz timestamps come from the server clock, like the match phase.
  const secondsLeft = useCountdown(quiz.status === 'active' ? quiz.endsAt : null, clockOffset)
  if (quiz.status === 'completed') {
    const correct = quiz.question.choices.find((c) => c.id === quiz.result.correctChoiceId)
    return (
      <div className="quiz-banner done" role="status">
        <span className="quiz-banner-tag">Brain Boost</span>
        <span>
          Answer: <strong>{correct?.label ?? '?'}</strong> ·{' '}
          {quiz.result.firstCorrectPlayerId ? `${nameOf(quiz.result.firstCorrectPlayerId)} was first!` : 'Nobody got it right.'}
        </span>
      </div>
    )
  }
  return (
    <div className="quiz-banner" role="status">
      <span className="quiz-banner-tag">🧠 Brain Boost</span>
      <span className="quiz-banner-question">{quiz.question.prompt}</span>
      <span className="hint">Answer on your phone · {secondsLeft}s</span>
    </div>
  )
}
