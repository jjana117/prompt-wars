import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { BattleCanvas } from './fight/BattleCanvas.tsx'
import { PromptBuilder } from './fight/PromptBuilder.tsx'
import { TacticIcon } from './fight/TacticIcon.tsx'
import {
  BEATS_PER_ROUND,
  advancePreview,
  createPreview,
  previewFrame,
  previewResult,
  previewRows,
  resetPreview,
  startRound,
  updateStrategy,
} from './fight/combatPreview.ts'
import type { BattleFrame, FighterView } from './fight/battleView.ts'
import './App.css'

const BEAT_INTERVAL_MS = 1350
const ROUND_BREAK_MS = 4200

function RobotHealth({ robot, side }: { robot: FighterView, side: 'left' | 'right' }) {
  const style = { '--robot-color': `#${robot.color.toString(16).padStart(6, '0')}` } as CSSProperties

  return (
    <div className="robot-health" style={style} data-side={side}>
      <div className="robot-health-line">
        <div className="robot-name">
          <span className="hud-robot-icon"><TacticIcon name="robot" /></span>
          <strong>{robot.name}</strong>
        </div>
        <span className="hp-value"><strong>{robot.hp}</strong><span> / {robot.maxHp} HP</span></span>
      </div>
      <meter min={0} max={robot.maxHp} value={robot.hp} aria-label={`${robot.name} health`} />
      <span className="weapon-status">
        Prefers <strong>{robot.preferredWeapon}</strong>
        {robot.lastWeapon && <span> · Last shot: <strong>{robot.lastWeapon}</strong></span>}
      </span>
      {robot.aimedAt && <span className="aim-status"><TacticIcon name="scope" /> Sniper charged</span>}
    </div>
  )
}

function describeEvent(event: BattleFrame['events'][number], robots: BattleFrame['robots']): string | null {
  const nameOf = (id: string) => robots.find((robot) => robot.id === id)?.name ?? id
  const name = nameOf(event.robotId)

  switch (event.type) {
    case 'moved':
      return `${name} moved one tile.`
    case 'move-blocked':
      return `${name} couldn’t move.`
    case 'shielded':
      return `${name} raised a shield.`
    case 'attack': {
      const target = nameOf(event.targetId)
      if (event.outcome === 'charging') return `${name} locked its sniper on ${target}.`
      if (event.weapon === 'bomb' && event.impact) return `${name} lobbed a bomb.`
      if (event.piercedIds?.length) return `${name}’s laser pierced ${event.piercedIds.map(nameOf).join(', ')} and hit ${target}.`
      return event.outcome === 'hit'
        ? `${name} hit ${target} with ${event.weapon === 'sniper' ? 'a charged shot' : 'its laser'}.`
        : `${name} missed ${target} with ${event.weapon}.`
    }
    case 'knocked-out':
      return `${name} was knocked out.`
    case 'damaged':
      return null
  }
}

function App() {
  const [preview, setPreview] = useState(createPreview)
  const [playing, setPlaying] = useState(false)
  const [editorId, setEditorId] = useState<string>()
  const arenaPanel = useRef<HTMLElement>(null)
  const frame = previewFrame(preview)
  const editorRobot = frame.robots.find((robot) => robot.id === editorId) ?? frame.robots[0]
  const selection = preview.strategies.get(editorRobot.id)
  const result = previewResult(preview)
  const winner = frame.robots.find((robot) => robot.id === result?.winnerId)
  const finished = result !== null
  const locked = preview.roundPlans !== null
  const started = locked || preview.beat > 0
  const draftRound = preview.round + Number(locked || preview.roundBeat === BEATS_PER_ROUND)
  const actions = frame.events.flatMap((event) => {
    const description = describeEvent(event, frame.robots)
    return description ? [description] : []
  })

  useEffect(() => {
    if (!playing || finished) return

    const beat = preview.beat
    const timer = window.setTimeout(() => {
      setPreview((current) => {
        if (current.beat !== beat || (current.roundPlans !== null) !== locked) return current
        return locked ? advancePreview(current) : startRound(current)
      })
    }, locked ? BEAT_INTERVAL_MS : ROUND_BREAK_MS)
    return () => window.clearTimeout(timer)
  }, [finished, locked, playing, preview.beat])

  return (
    <main className="fight-preview">
      <header className="preview-header">
        <div className="game-title">
          <span className="game-icon" aria-hidden="true"><TacticIcon name="bolt" /></span>
          <h1>Prompt Wars</h1>
        </div>
        <div className="preview-controls">
          <a className="tactics-link" href="#prompt-builder"><TacticIcon name="note" /> Tactics</a>
          <button type="button" className="reset-button" onClick={() => {
            setPlaying(false)
            setPreview(resetPreview)
          }}>Reset fight</button>
          <button
            type="button"
            className="advance-button"
            disabled={finished}
            onClick={() => {
              if (!started) {
                setPreview(startRound)
                arenaPanel.current?.scrollIntoView({ block: 'start' })
              }
              setPlaying(!playing)
            }}
          >
            {finished ? 'Fight complete' : playing ? 'Pause fight' : started ? 'Resume fight' : 'Start fight'}
          </button>
        </div>
      </header>

      <div className="game-layout">
        <section ref={arenaPanel} className="arena-panel" aria-labelledby="arena-heading">
          <div className="arena-title">
            <h2 id="arena-heading">Switchyard</h2>
            <span>Round {preview.round}</span>
          </div>
          <div className="arena-hud">
            <RobotHealth robot={frame.robots[0]} side="left" />
            <div className="round-display">
              <span>Beat {preview.roundBeat}/{BEATS_PER_ROUND}</span>
              <div className="beat-steps" aria-hidden="true">
                {Array.from({ length: BEATS_PER_ROUND }, (_, beat) => <i key={beat} data-complete={beat < preview.roundBeat} />)}
              </div>
            </div>
            <RobotHealth robot={frame.robots[1]} side="right" />
          </div>
          <div className="arena-surface">
            <BattleCanvas rows={previewRows} frame={frame} />
            {finished && <div className="fight-result">{winner ? `${winner.name} wins` : 'Draw'}</div>}
          </div>
          <div className="beat-summary" aria-live="polite" aria-label="Latest beat">
            {actions.length > 0 && <ul>{actions.map((action) => <li key={action}>{action}</li>)}</ul>}
            {preview.roundBeat > 0 && actions.length === 0 && <p>No action this beat.</p>}
            {result?.reason === 'beat-limit' && <p>Beat limit reached. Remaining HP decides the result.</p>}
            {!started && <p className="round-status"><a href="#prompt-builder">Set tactics</a>, then start the fight.</p>}
            {started && !playing && !finished && <p>Fight paused.</p>}
            {playing && !locked && !finished && <p className="round-status">Round break. The next round starts automatically. <a href="#prompt-builder">Edit tactics</a></p>}
            {playing && locked && preview.roundBeat === 0 && <p>Round started. Tactics applied.</p>}
          </div>
        </section>

        <section id="prompt-builder" className="prompt-panel" aria-labelledby="prompt-heading">
          <div className="prompt-panel-heading">
            <div className="prompt-panel-title">
              <span className="prompt-title-icon"><TacticIcon name="spark" /></span>
              <h2 id="prompt-heading">Loadout</h2>
              <span className="prompt-draft">{finished ? 'Rematch draft' : `Round ${draftRound} draft`}</span>
            </div>
            <div className="robot-switcher" role="group" aria-label="Choose a robot to edit in the preview">
              {frame.robots.map((robot) => (
                <button type="button" key={robot.id} aria-pressed={editorRobot.id === robot.id}
                  style={{ '--switch-color': `#${robot.color.toString(16).padStart(6, '0')}` } as CSSProperties}
                  onClick={() => setEditorId(robot.id)}>
                  <TacticIcon name="robot" /> {robot.name}
                </button>
              ))}
            </div>
          </div>
        {selection && <PromptBuilder robot={editorRobot} selection={selection}
            opponents={frame.robots.filter((opponent) => opponent.id !== editorRobot.id)}
            onChange={(strategy) => setPreview((current) => updateStrategy(current, editorRobot.id, strategy))} />}
        </section>
      </div>
    </main>
  )
}

export default App
