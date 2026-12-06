import { useMemo } from 'react'
import { WEAPON_STATS } from '../../server/fight/domain/combatRules.ts'
import type { BattleFrame } from '../../shared/battle.ts'
import type { PublicMatchState, RoomState } from '../../shared/protocol.ts'
import type { PublicQuizRoundState } from '../../shared/quiz.ts'
import { robotDataUrl } from '../../shared/robotSvg.ts'
import { HealthBar } from '../components/HealthBar.tsx'
import { Icon } from '../components/Icon.tsx'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { formatSeconds, useCountdown } from '../components/useCountdown.ts'
import { BattleCanvas } from '../fight/BattleCanvas.tsx'
import { arenaSurfaceStyle } from '../fight/arenaTheme.ts'
import { RuleList } from '../player/BattleHud.tsx'
import type { Lobby } from '../lobby/useLobby.ts'

/** The big screen during a match: the live battle, everyone's health, and what phase the match is in. */
export function HostMatchScreen({ lobby, room, match }: { lobby: Lobby; room: RoomState; match: PublicMatchState }) {
  const secondsLeft = useCountdown(match.phase === 'strategy' ? match.phaseEndsAt : null, lobby.clockOffset)
  const lockedIn = match.fighters.filter((f) => f.strategyLocked).length
  const planning = match.fighters.filter((f) => f.planner === 'junie-pending').length
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.nickname ?? 'Someone'
  const frame = useFrameWithMascots(match.frame, room)
  // A new array arrives with every update; the canvas restarts Phaser when `rows` changes, so keep it stable.
  const rowsKey = match.arenaRows.join('|')
  const rows = useMemo(() => rowsKey.split('|'), [rowsKey])
  const title =
    match.phase === 'finished' ? 'Match over' : match.phase === 'battle' ? (match.pausedForQuiz ? 'Brain Boost!' : 'Battle!') : 'Prompting'

  return (
    <main className="host-screen host-match">
      <header className="host-header">
        <div>
          <span className="eyebrow">JetBrains Prompt Wars</span>
          <h1 className="phase-title">{title}</h1>
        </div>
        {match.phase === 'strategy' && (
          <div className="phase-timer mono" aria-label="Time left in this phase">
            {formatSeconds(secondsLeft)}
          </div>
        )}
        <div className="host-header-actions">
          <span className="hint">
            Arena <strong>{match.arenaName}</strong> · Room <strong className="mono">{room.code}</strong>
          </span>
          {match.phase === 'finished' ? (
            <button className="btn btn-primary btn-small" disabled={lobby.busy} onClick={lobby.endMatch}>
              Back to lobby
            </button>
          ) : (
            <button
              className="btn btn-ghost btn-small"
              disabled={lobby.busy}
              onClick={() => confirm('End the match and return to the lobby?') && lobby.endMatch()}
            >
              End match
            </button>
          )}
        </div>
      </header>

      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <div className="host-match-grid">
        <div className="arena-wrap arena-surface" style={arenaSurfaceStyle(match.arenaName)}>
          <BattleCanvas rows={rows} mapName={match.arenaName} frame={frame} />
          {match.phase === 'strategy' && (
            <div className="arena-overlay">
              <p className="arena-overlay-title">
                {match.waitingForJunie ? 'Junie is finishing the battle plans…' : 'Players are prompting their robots…'}
              </p>
              <p className="hint">
                {lockedIn}/{match.fighters.length} strategies locked in
                {planning > 0 && ` · Junie is designing brains for ${planning} robot${planning === 1 ? '' : 's'}`}
                {!match.waitingForJunie && ` · the battle starts in ${formatSeconds(secondsLeft)} at the latest`}
              </p>
            </div>
          )}
          {match.phase === 'finished' && match.result && (
            <div className="arena-overlay">
              <p className="arena-overlay-title">
                {match.result.winnerId ? (
                  <>
                    <Icon name="trophy" size={30} /> {nameOf(match.result.winnerId)} wins!
                  </>
                ) : (
                  'Draw!'
                )}
              </p>
              <p className="hint">
                {match.result.reason === 'knockout' ? 'Last robot standing.' : 'Time is up: highest HP wins.'}
              </p>
            </div>
          )}
          {lobby.quiz && <QuizBanner quiz={lobby.quiz} nameOf={nameOf} clockOffset={lobby.clockOffset} />}
        </div>

        <aside className="card scoreboard">
          <h2>{match.phase === 'finished' ? 'Results' : 'Robots'}</h2>
          <ol>
            {[...match.fighters]
              .sort((a, b) => b.hp - a.hp)
              .map((fighter) => {
                const player = room.players.find((p) => p.id === fighter.playerId)
                if (!player) return null
                const lastWeapon = frame.robots.find(({ id }) => id === fighter.playerId)?.lastWeapon
                return (
                  <li key={fighter.playerId} className={`${player.connected ? '' : 'offline'}${fighter.hp <= 0 ? ' knocked-out' : ''}`}>
                    <RobotAvatar look={player.look} size={52} />
                    <div className="scoreboard-info">
                      <span className="player-name">
                        {match.result?.winnerId === fighter.playerId && <Icon name="trophy" size={15} className="inline-icon" />}
                        {player.nickname}
                        {match.phase === 'strategy' && (
                          <span className="hint">
                            {fighter.planner === 'junie-pending'
                              ? ' · Junie is designing a brain…'
                              : fighter.strategyLocked
                                ? ' · locked in'
                                : ' · prompting…'}
                          </span>
                        )}
                        {fighter.planner === 'junie' && (
                          <span className="junie-badge" title="Driven by a brain Junie designed">
                            <Icon name="sparkle" size={12} /> Junie brain
                          </span>
                        )}
                        {fighter.hp <= 0 && <span className="hint"> · knocked out</span>}
                        {!player.connected && <span className="hint"> · offline</span>}
                      </span>
                      <HealthBar hp={fighter.hp} maxHp={fighter.maxHp} size="large" showLabel />
                      {lastWeapon && (
                        <span className="last-weapon"><Icon name={lastWeapon} size={16} /> {WEAPON_STATS[lastWeapon].name}</span>
                      )}
                      {fighter.planner === 'junie' && fighter.planReason && (
                        <span className="plan-reason">“{fighter.planReason}”</span>
                      )}
                      {fighter.planner === 'rejected' && match.phase !== 'strategy' && (
                        <span className="plan-reason">Orders rejected: follows the blocks</span>
                      )}
                      {fighter.ordersRejected && match.phase !== 'strategy' && (
                        <span className="plan-reason">Orders rejected: brain follows the blocks</span>
                      )}
                      {fighter.codeNote && <span className="code-note">Now: {fighter.codeNote}</span>}
                      {fighter.planRules.length > 0 && <RuleList rules={fighter.planRules} active={fighter.activeRule} />}
                    </div>
                  </li>
                )
              })}
          </ol>
          {match.lastReward && (
            <p className="reward-note" key={match.lastReward.roundId}>
              <Icon name="bulb" size={15} className="inline-icon" /> {nameOf(match.lastReward.playerId)} won the last Brain Boost: +
              {match.lastReward.hp} HP
            </p>
          )}
        </aside>
      </div>
    </main>
  )
}

/** Adds each player's mascot image to the battle frame, so the arena shows mascots instead of default robots. */
function useFrameWithMascots(frame: BattleFrame, room: RoomState): BattleFrame {
  const looks = JSON.stringify(room.players.map((p) => [p.id, p.look]))
  const portraits = useMemo(
    () => new Map((JSON.parse(looks) as [string, Parameters<typeof robotDataUrl>[0]][]).map(([id, look]) => [id, robotDataUrl(look)])),
    [looks],
  )
  return useMemo(
    () => ({ ...frame, robots: frame.robots.map((robot) => ({ ...robot, portrait: portraits.get(robot.id) })) }),
    [frame, portraits],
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
        <span className="quiz-banner-tag">
          <Icon name="bulb" size={14} className="inline-icon" /> Brain Boost
        </span>
        <span>
          Answer: <strong>{correct?.label ?? '?'}</strong> ·{' '}
          {quiz.result.firstCorrectPlayerId ? `${nameOf(quiz.result.firstCorrectPlayerId)} was first! +2 HP` : 'Nobody got it right.'}
        </span>
      </div>
    )
  }
  return (
    <div className="quiz-banner" role="status">
      <span className="quiz-banner-tag">
        <Icon name="bulb" size={14} className="inline-icon" /> Brain Boost · battle paused
      </span>
      <span className="quiz-banner-question">{quiz.question.prompt}</span>
      <span className="hint">Answer on your phone · {secondsLeft}s</span>
    </div>
  )
}
