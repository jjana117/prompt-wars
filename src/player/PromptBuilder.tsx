import { useState } from 'react'
import type { PublicMatchState, PublicPlayer, RoomState } from '../../shared/protocol.ts'
import {
  conflictsWith,
  DEFAULT_STRATEGY,
  isStrategy,
  MAX_MODIFIERS,
  MODIFIERS,
  PLAYSTYLES,
  strategyToPrompt,
  TARGETS,
  WEAPONS,
  type ModifierId,
  type Strategy,
} from '../../shared/strategy.ts'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { formatSeconds, useCountdown } from '../components/useCountdown.ts'
import type { Lobby } from '../lobby/useLobby.ts'
import { loadStrategy } from '../net/storage.ts'

interface Props {
  lobby: Lobby
  room: RoomState
  me: PublicPlayer
  match: PublicMatchState
}

/** Makes a saved strategy valid for the current opponents (e.g. a targeted player who left). */
function usableStrategy(strategy: Strategy | null, opponentIds: string[]): Strategy {
  if (!strategy) return DEFAULT_STRATEGY
  const fixed =
    strategy.target === 'player' && !opponentIds.includes(strategy.targetPlayerId ?? '')
      ? { ...strategy, target: 'closest' as const, targetPlayerId: null }
      : strategy
  return isStrategy(fixed, opponentIds) ? fixed : DEFAULT_STRATEGY
}

/** Phone during the strategy phase: build the prompt for your robot from blocks. */
export function PromptBuilder({ lobby, room, me, match }: Props) {
  const opponents = room.players.filter((p) => p.id !== me.id)
  const opponentIds = opponents.map((p) => p.id)
  const [draft, setDraft] = useState(() => usableStrategy(loadStrategy(), opponentIds))
  const [editing, setEditing] = useState(false)
  const secondsLeft = useCountdown(match.phaseEndsAt, lobby.clockOffset)
  const myFighter = match.fighters.find((f) => f.playerId === me.id)
  const lockedIn = match.fighters.filter((f) => f.strategyLocked).length
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.nickname
  const prompt = strategyToPrompt(draft, nameOf)
  const valid = isStrategy(draft, opponentIds)

  const update = (patch: Partial<Strategy>) => setDraft((d) => ({ ...d, ...patch }))
  const toggleModifier = (id: ModifierId) =>
    setDraft((d) => ({
      ...d,
      modifiers: d.modifiers.includes(id) ? d.modifiers.filter((m) => m !== id) : [...d.modifiers, id],
    }))

  const lockIn = async () => {
    if (await lobby.submitStrategy(draft)) setEditing(false)
  }

  const topbar = (
    <header className="match-topbar">
      <span>
        Round {match.round} · <strong>Build your strategy</strong>
      </span>
      <span className="timer-pill mono">{formatSeconds(secondsLeft)}</span>
    </header>
  )

  if (myFighter?.strategyLocked && !editing) {
    return (
      <main className="screen center locked-in">
        {topbar}
        <RobotAvatar look={me.look} size={120} className="bob" />
        <h1 className="phase-title">Strategy locked in!</h1>
        <p className="prompt-text">“{prompt}”</p>
        <p className="hint">
          Waiting for the others ({lockedIn}/{match.fighters.length})… The battle starts when everyone is ready or
          time runs out.
        </p>
        <button className="btn btn-ghost btn-small" onClick={() => setEditing(true)}>
          Change strategy
        </button>
      </main>
    )
  }

  return (
    <main className="screen prompt-screen">
      {topbar}
      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <section className="card prompt-preview" aria-live="polite">
        <span className="eyebrow">Your prompt for Junie</span>
        <p className="prompt-text">“{prompt}”</p>
      </section>

      <BlockGroup title="Playstyle">
        {PLAYSTYLES.map((p) => (
          <Block key={p.id} icon={p.icon} label={p.name} selected={draft.playstyle === p.id} onClick={() => update({ playstyle: p.id })} />
        ))}
      </BlockGroup>

      <BlockGroup title="Target">
        {TARGETS.map((t) => (
          <Block
            key={t.id}
            icon={t.icon}
            label={t.name}
            selected={draft.target === t.id}
            disabled={t.id === 'player' && opponents.length === 0}
            onClick={() =>
              update({ target: t.id, targetPlayerId: t.id === 'player' ? (draft.targetPlayerId ?? opponentIds[0] ?? null) : null })
            }
          />
        ))}
      </BlockGroup>
      {draft.target === 'player' && (
        <div className="target-picker" role="group" aria-label="Choose a player to target">
          {opponents.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`option${draft.targetPlayerId === p.id ? ' selected' : ''}`}
              aria-pressed={draft.targetPlayerId === p.id}
              onClick={() => update({ targetPlayerId: p.id })}
            >
              <RobotAvatar look={p.look} size={44} />
              <span>{p.nickname}</span>
            </button>
          ))}
        </div>
      )}

      <BlockGroup title="Weapon preference">
        {WEAPONS.map((w) => (
          <Block
            key={w.id}
            icon={w.icon}
            label={w.name}
            detail={`${w.damage} dmg · range ${w.range}`}
            selected={draft.weapon === w.id}
            onClick={() => update({ weapon: w.id })}
          />
        ))}
      </BlockGroup>

      <BlockGroup title="Modifiers" hint={`optional · up to ${MAX_MODIFIERS}`}>
        {MODIFIERS.map((m) => {
          const selected = draft.modifiers.includes(m.id)
          const blocked = !selected && (draft.modifiers.length >= MAX_MODIFIERS || conflictsWith(m.id, draft.modifiers))
          return (
            <Block key={m.id} icon={m.icon} label={m.name} selected={selected} disabled={blocked} onClick={() => toggleModifier(m.id)} />
          )
        })}
      </BlockGroup>

      <footer className="action-bar">
        <button className="btn btn-primary" disabled={!valid || lobby.busy || !lobby.connected} onClick={lockIn}>
          Lock in strategy
        </button>
      </footer>
    </main>
  )
}

function BlockGroup({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="block-group">
      <legend>
        {title} {hint && <span className="hint">{hint}</span>}
      </legend>
      <div className="block-row">{children}</div>
    </fieldset>
  )
}

interface BlockProps {
  icon: string
  label: string
  detail?: string
  selected: boolean
  disabled?: boolean
  onClick: () => void
}

function Block({ icon, label, detail, selected, disabled = false, onClick }: BlockProps) {
  return (
    <button
      type="button"
      className={`block${selected ? ' selected' : ''}`}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="block-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="block-label">{label}</span>
      {detail && <span className="block-detail">{detail}</span>}
    </button>
  )
}
