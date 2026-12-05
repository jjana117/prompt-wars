import { useState, type ReactNode } from 'react'
import type { PublicMatchState, PublicPlayer, RoomState } from '../../shared/protocol.ts'
import {
  copyStrategy,
  DEFAULT_STRATEGY,
  isStrategy,
  LOW_HEALTH,
  MAX_POSITIONING,
  PLAYSTYLES,
  POSITIONING,
  strategyToPrompt,
  TARGETS,
  WEAPONS,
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

type Positioning = Strategy['positioning'][number]

/** Makes a saved strategy valid for the current opponents (e.g. a targeted player who left). */
function usableStrategy(strategy: Strategy | null, opponentIds: string[]): Strategy {
  if (!strategy) return copyStrategy(DEFAULT_STRATEGY)
  const fixed: Strategy =
    strategy.target.kind === 'specific' && !opponentIds.includes(strategy.target.robotId)
      ? { ...strategy, target: { kind: 'closest' } }
      : strategy
  return isStrategy(fixed, opponentIds) ? copyStrategy(fixed) : copyStrategy(DEFAULT_STRATEGY)
}

/** Phone during the strategy phase: build the prompt for your robot from blocks. */
export function PromptBuilder({ lobby, room, me, match }: Props) {
  const opponents = room.players.filter((p) => p.id !== me.id && match.fighters.some((f) => f.playerId === p.id))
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
  const togglePositioning = (id: Positioning) =>
    setDraft((d) => ({
      ...d,
      positioning: d.positioning.includes(id) ? d.positioning.filter((p) => p !== id) : [...d.positioning, id],
    }))

  const lockIn = async () => {
    if (await lobby.submitStrategy(draft)) setEditing(false)
  }

  const topbar = (
    <header className="match-topbar">
      <span>
        Round {match.round} · <strong>Prompt your robot</strong>
      </span>
      <span className={`timer-pill mono${secondsLeft <= 5 ? ' urgent' : ''}`}>{formatSeconds(secondsLeft)}</span>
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
            selected={draft.target.kind === t.id}
            disabled={t.id === 'specific' && opponents.length === 0}
            onClick={() =>
              update({
                target:
                  t.id === 'specific'
                    ? { kind: 'specific', robotId: draft.target.kind === 'specific' ? draft.target.robotId : opponentIds[0] }
                    : { kind: t.id },
              })
            }
          />
        ))}
      </BlockGroup>
      {draft.target.kind === 'specific' && (
        <div className="target-picker" role="group" aria-label="Choose a player to target">
          {opponents.map((p) => {
            const selected = draft.target.kind === 'specific' && draft.target.robotId === p.id
            return (
              <button
                key={p.id}
                type="button"
                className={`option${selected ? ' selected' : ''}`}
                aria-pressed={selected}
                onClick={() => update({ target: { kind: 'specific', robotId: p.id } })}
              >
                <RobotAvatar look={p.look} size={44} />
                <span>{p.nickname}</span>
              </button>
            )
          })}
        </div>
      )}

      <BlockGroup title="Weapon preference">
        {WEAPONS.map((w) => (
          <Block
            key={w.id}
            icon={w.icon}
            label={w.name}
            detail={w.detail}
            selected={draft.preferredWeapon === w.id}
            onClick={() => update({ preferredWeapon: w.id })}
          />
        ))}
      </BlockGroup>

      <BlockGroup title="When your health is low">
        {LOW_HEALTH.map((l) => (
          <Block key={l.id} icon={l.icon} label={l.name} selected={draft.lowHealth === l.id} onClick={() => update({ lowHealth: l.id })} />
        ))}
      </BlockGroup>

      <BlockGroup title="Movement" hint={`optional · up to ${MAX_POSITIONING}`}>
        {POSITIONING.map((m) => {
          const selected = draft.positioning.includes(m.id)
          return (
            <Block
              key={m.id}
              icon={m.icon}
              label={m.name}
              selected={selected}
              disabled={!selected && draft.positioning.length >= MAX_POSITIONING}
              onClick={() => togglePositioning(m.id)}
            />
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

function BlockGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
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
