import { useEffect, useState } from 'react'
import type { PublicMatchState, PublicPlayer, RoomState } from '../../shared/protocol.ts'
import { strategyToPrompt } from '../../shared/strategy.ts'
import { HealthBar } from '../components/HealthBar.tsx'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { formatSeconds, useCountdown } from '../components/useCountdown.ts'
import type { Lobby } from '../lobby/useLobby.ts'
import { loadStrategy } from '../net/storage.ts'

interface Props {
  lobby: Lobby
  room: RoomState
  me: PublicPlayer
  match: PublicMatchState
  /** The Brain Boost quiz is covering this screen. */
  quizOpen: boolean
}

/** Phone during the battle: your robot and health up front, everyone else small. The battle itself is on the host screen. */
export function BattleHud({ lobby, room, me, match, quizOpen }: Props) {
  const secondsLeft = useCountdown(match.phaseEndsAt, lobby.clockOffset)
  const myFighter = match.fighters.find((f) => f.playerId === me.id)
  const others = match.fighters.filter((f) => f.playerId !== me.id)
  const strategy = loadStrategy()
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.nickname
  const reward = useFreshReward(match.lastReward, quizOpen)

  return (
    <main className="screen hud">
      <header className="match-topbar">
        <span>
          Round {match.round} · <strong>Battle</strong>
        </span>
        <span className="timer-pill mono">{formatSeconds(secondsLeft)}</span>
      </header>

      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <section className="card hud-me">
        <RobotAvatar look={me.look} size={170} className="bob" alt="Your mascot" />
        <span className="hud-name">{me.nickname}</span>
        {myFighter && <HealthBar hp={myFighter.hp} maxHp={myFighter.maxHp} size="large" showLabel />}
        {reward?.playerId === me.id && <div className="reward-pop">+{reward.hp} HP · Hotfix!</div>}
      </section>

      <p className="hud-watch">
        {match.pausedForQuiz ? '🧠 Battle paused for the Brain Boost quiz' : '📺 Watch the battle on the big screen'}
      </p>

      {strategy && (
        <section className="card hud-strategy">
          <span className="eyebrow">Your strategy</span>
          <p className="prompt-text">“{strategyToPrompt(strategy, nameOf)}”</p>
          <p className="hint">You can change it in the next strategy phase.</p>
        </section>
      )}

      <section className="hud-others">
        {others.map((fighter) => {
          const player = room.players.find((p) => p.id === fighter.playerId)
          if (!player) return null
          return (
            <div key={fighter.playerId} className={`hud-other${player.connected ? '' : ' offline'}`}>
              <RobotAvatar look={player.look} size={44} />
              <div className="hud-other-info">
                <span className="player-name">{player.nickname}</span>
                <HealthBar hp={fighter.hp} maxHp={fighter.maxHp} />
              </div>
            </div>
          )
        })}
      </section>
    </main>
  )
}

/** The latest quiz reward, shown for a few seconds once the quiz overlay has closed. */
function useFreshReward(reward: PublicMatchState['lastReward'], paused: boolean) {
  // A reward that already happened before this screen opened (e.g. after a reload) isn't shown again.
  const [dismissed, setDismissed] = useState<string | null>(reward?.roundId ?? null)
  useEffect(() => {
    if (!reward || reward.roundId === dismissed || paused) return
    const timer = setTimeout(() => setDismissed(reward.roundId), 4000)
    return () => clearTimeout(timer)
  }, [reward, dismissed, paused])
  return reward && reward.roundId !== dismissed ? reward : null
}
