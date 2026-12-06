import { useEffect, useState, type ReactNode } from 'react'
import type { PublicMatchState, PublicPlayer, RoomState } from '../../shared/protocol.ts'
import {
  copyStrategy,
  DEFAULT_STRATEGY,
  isStrategy,
  LOW_HEALTH,
  MAX_CUSTOM_ORDERS,
  MAX_POSITIONING,
  PLAYSTYLES,
  POSITIONING,
  strategyToPrompt,
  TARGETS,
  WEAPONS,
  type Strategy,
} from '../../shared/strategy.ts'
import { Icon } from '../components/Icon.tsx'
import { STRATEGY_ICONS } from '../components/strategyIcons.ts'
import { checkOrders } from '../../shared/ordersPolicy.ts'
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
  const secondsLeft = useCountdown(match.phaseEndsAt, lobby.clockOffset)
  const myFighter = match.fighters.find((f) => f.playerId === me.id)
  const lockedIn = match.fighters.filter((f) => f.strategyLocked).length
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.nickname
  const prompt = strategyToPrompt(draft, nameOf)
  const valid = isStrategy(draft, opponentIds)
  const hasOrders = draft.customInstruction.trim().length > 0
  // The same orders check as on the server: instant feedback while typing.
  const ordersCheck = checkOrders(draft.customInstruction)
  const { saveDraft } = lobby
  const locked = Boolean(myFighter?.strategyLocked)

  // Keep the server up to date with the current selection, so it is locked in automatically when time runs out.
  useEffect(() => {
    if (locked || !valid) return
    const timer = setTimeout(() => saveDraft(draft), 300)
    return () => clearTimeout(timer)
  }, [draft, valid, locked, saveDraft])

  const update = (patch: Partial<Strategy>) => setDraft((d) => ({ ...d, ...patch }))
  const togglePositioning = (id: Positioning) =>
    setDraft((d) => ({
      ...d,
      positioning: d.positioning.includes(id) ? d.positioning.filter((p) => p !== id) : [...d.positioning, id],
    }))

  const lockIn = () => void lobby.submitStrategy(draft)

  const topbar = (
    <header className="match-topbar">
      <strong>Prompt your robot</strong>
      <span className={`timer-pill mono${secondsLeft <= 10 ? ' urgent' : ''}`}>{formatSeconds(secondsLeft)}</span>
    </header>
  )

  if (myFighter?.strategyLocked) {
    return (
      <main className="screen center locked-in">
        {topbar}
        <RobotAvatar look={me.look} size={120} className="bob" />
        <h1 className="phase-title locked-title">
          <Icon name="lock" size={22} /> Strategy locked in
        </h1>
        <p className="prompt-text">“{prompt}”</p>
        {myFighter.planner === 'junie-pending' && (
          <p className="junie-status pending">
            <span className="spinner spinner-small" /> Junie is designing your robot's brain…
          </p>
        )}
        {myFighter.planner === 'junie' && myFighter.ordersRejected && (
          <p className="orders-error">
            Junie rejected your orders: {myFighter.ordersRejected} It designed the brain from your blocks instead.
          </p>
        )}
        {myFighter.planner === 'junie' && (
          <p className="junie-status">
            <Icon name="sparkle" size={18} /> Junie designed your robot's brain
          </p>
        )}
        {myFighter.planner === 'rejected' && (
          <p className="orders-error">
            Junie rejected your orders: {myFighter.planReason ?? 'they were not about battle tactics.'} Your robot follows
            your blocks.
          </p>
        )}
        {myFighter.planner === 'local' && (
          <p className="hint">
            Junie couldn't finish in time, so your robot uses the standard tactics for your blocks.
          </p>
        )}
        <p className="hint">
          Waiting for the others ({lockedIn}/{match.fighters.length}). The battle starts when everyone is ready or
          time runs out.
        </p>
      </main>
    )
  }

  return (
    <main className="screen prompt-screen">
      {topbar}
      {!lobby.connected && <div className="banner">Connection lost. Reconnecting…</div>}

      <p className="prompt-intro">Pick a weapon and fighting style, then lock in.</p>

      <BlockGroup title="Weapon">
        {WEAPONS.map((w) => (
          <Block
            key={w.id}
            id={w.id}
            label={w.name}
            detail={w.detail}
            selected={draft.preferredWeapon === w.id}
            onClick={() => update({ preferredWeapon: w.id })}
          />
        ))}
      </BlockGroup>

      <BlockGroup title="Fighting style">
        {PLAYSTYLES.map((p) => (
          <Block key={p.id} id={p.id} label={p.name} selected={draft.playstyle === p.id} onClick={() => update({ playstyle: p.id })} />
        ))}
      </BlockGroup>

      <details className="prompt-extra">
        <summary><span>More tactics</span> <span>Optional · target, health, movement</span></summary>
        <div className="prompt-extra-content">
          <BlockGroup title="Target">
            {TARGETS.map((t) => (
              <Block
                key={t.id}
                id={t.id}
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

          <BlockGroup title="When your health is low">
            {LOW_HEALTH.map((l) => (
              <Block key={l.id} id={l.id} label={l.name} selected={draft.lowHealth === l.id} onClick={() => update({ lowHealth: l.id })} />
            ))}
          </BlockGroup>

          <BlockGroup title="Movement" hint={`optional · up to ${MAX_POSITIONING}`}>
            {POSITIONING.map((m) => {
              const selected = draft.positioning.includes(m.id)
              return (
                <Block
                  key={m.id}
                  id={m.id}
                  label={m.name}
                  selected={selected}
                  disabled={!selected && draft.positioning.length >= MAX_POSITIONING}
                  onClick={() => togglePositioning(m.id)}
                />
              )
            })}
          </BlockGroup>
        </div>
      </details>

      <details className="prompt-extra" open={!ordersCheck.ok || undefined}>
        <summary><span>Write your own orders for Junie</span> <span>Optional</span></summary>
        <div className="prompt-extra-content">
          <textarea
            className={`orders-input${ordersCheck.ok ? '' : ' invalid'}`}
            aria-label="Your own orders for Junie"
            aria-invalid={!ordersCheck.ok}
            value={draft.customInstruction}
            maxLength={MAX_CUSTOM_ORDERS}
            rows={3}
            placeholder="e.g. Use paper airplanes from afar, then switch to the pan up close"
            onChange={(e) => update({ customInstruction: e.target.value })}
          />
          {!ordersCheck.ok && <p className="orders-error">{ordersCheck.reason}</p>}
          <span className="orders-count hint">
            {hasOrders
              ? "Junie designs your robot's brain from your choices and these orders"
              : 'Without orders, Junie designs the brain from your choices above'}
            {' · '}
            {[...draft.customInstruction].length}/{MAX_CUSTOM_ORDERS}
          </span>
        </div>
      </details>

      <section className="card prompt-preview" aria-live="polite">
        <span className="eyebrow">Your battle plan</span>
        <p className="prompt-text">“{prompt}”</p>
      </section>

      <footer className="action-bar">
        {!ordersCheck.ok && <p className="orders-error">Fix your orders to lock in: {ordersCheck.reason}</p>}
        <button
          className="btn btn-primary btn-with-icon"
          disabled={!valid || !ordersCheck.ok || lobby.busy || !lobby.connected}
          onClick={lockIn}
        >
          <Icon name="lock" size={18} /> Lock in strategy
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
  /** Block id; picks the icon. */
  id: string
  label: string
  detail?: string
  selected: boolean
  disabled?: boolean
  onClick: () => void
}

function Block({ id, label, detail, selected, disabled = false, onClick }: BlockProps) {
  return (
    <button
      type="button"
      className={`block${selected ? ' selected' : ''}`}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="block-icon">
        <Icon name={STRATEGY_ICONS[id] ?? 'zap'} size={20} />
      </span>
      <span className="block-label">{label}</span>
      {detail && <span className="block-detail">{detail}</span>}
    </button>
  )
}
