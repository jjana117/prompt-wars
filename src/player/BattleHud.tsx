import { useEffect, useState } from 'react'
import type { PublicMatchState, PublicPlayer, RoomState } from '../../shared/protocol.ts'
import { strategyToPrompt } from '../../shared/strategy.ts'
import { HealthBar } from '../components/HealthBar.tsx'
import { Icon } from '../components/Icon.tsx'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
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
  const myFighter = match.fighters.find((f) => f.playerId === me.id)
  const knockedOut = (myFighter?.hp ?? 0) <= 0
  const others = match.fighters.filter((f) => f.playerId !== me.id)
  const strategy = loadStrategy()
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.nickname
  const reward = useFreshReward(match.lastReward, quizOpen)

  return (
    <main className="screen hud">
      <header className="match-topbar">
        <strong>Battle</strong>
        {match.pausedForQuiz && <span className="timer-pill">Paused</span>}
      </header>

      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <section className={`card hud-me${knockedOut ? ' knocked-out' : ''}`}>
        <RobotAvatar look={me.look} size={170} className={knockedOut ? undefined : 'bob'} alt="Your mascot" />
        {knockedOut && (
          <span className="ko-badge">
            <Icon name="skull" size={16} /> Knocked out
          </span>
        )}
        <span className="hud-name">{me.nickname}</span>
        {myFighter && <HealthBar hp={myFighter.hp} maxHp={myFighter.maxHp} size="large" showLabel />}
        {reward?.playerId === me.id && <div className="reward-pop">+{reward.hp} HP</div>}
      </section>

      <p className="hud-watch">
        <Icon name={match.pausedForQuiz ? 'bulb' : 'monitor'} size={18} />
        {knockedOut
          ? 'Your robot is out. You can still watch the battle on the big screen.'
          : match.pausedForQuiz
            ? 'Battle paused for the Brain Boost quiz'
            : 'Watch the battle on the big screen'}
      </p>

      {strategy && (
        <section className="card hud-strategy">
          <span className="eyebrow">Your strategy</span>
          <p className="prompt-text">“{strategyToPrompt(strategy, nameOf)}”</p>
          {myFighter?.planner === 'junie' && myFighter.planReason && (
            <p className="junie-status">
              <Icon name="sparkle" size={16} /> <span>Junie's code: {myFighter.planReason}</span>
            </p>
          )}
          {myFighter?.planner === 'rejected' && (
            <p className="orders-error">Junie rejected your orders: {myFighter.planReason}</p>
          )}
          {myFighter?.ordersRejected && (
            <p className="orders-error">Junie rejected your orders: {myFighter.ordersRejected} Its code follows your blocks.</p>
          )}
          {myFighter?.codeNote && <p className="code-note">Now: {myFighter.codeNote}</p>}
          {myFighter && myFighter.planRules.length > 0 && <RuleList rules={myFighter.planRules} active={myFighter.activeRule} />}
          {myFighter?.planCode && (
            <details className="code-view">
              <summary>See the code Junie wrote</summary>
              <pre>{formatCode(myFighter.planCode)}</pre>
            </details>
          )}
        </section>
      )}

      <section className="hud-others">
        {others.map((fighter) => {
          const player = room.players.find((p) => p.id === fighter.playerId)
          if (!player) return null
          return (
            <div key={fighter.playerId} className={`hud-other${player.connected ? '' : ' offline'}${fighter.hp <= 0 ? ' knocked-out' : ''}`}>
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

/** Junie often writes the code on one line; break it up a little so it can be read on a phone. */
function formatCode(code: string): string {
  if (code.includes('\n')) return code
  return code.replace(/([;{}])(?!\s*[,)])/g, '$1\n').replace(/\n\s*\n/g, '\n')
}

/** Junie's rules for a robot, with the one that decided its last move highlighted. */
export function RuleList({ rules, active }: { rules: string[]; active: number | null }) {
  return (
    <ol className="rule-list">
      {rules.map((rule, i) => (
        <li key={i} className={i === active ? 'active' : ''}>
          {rule}
        </li>
      ))}
    </ol>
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
