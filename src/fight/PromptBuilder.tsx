import { useId } from 'react'
import {
  LOCAL_ORDER_OPTIONS,
  LOW_HEALTH_HP,
  describeStrategy,
  resolveLocalStrategy,
  type LowHealthBehavior,
  type Playstyle,
  type Positioning,
  type StrategySelection,
  type TargetPriority,
} from '../../server/fight/application/strategy.ts'
import { WEAPONS } from '../../shared/strategy.ts'
import type { WeaponId } from '../../server/fight/domain/combatRules.ts'
import { Icon } from '../components/Icon.tsx'
import { TacticIcon, type TacticIconName } from './TacticIcon.tsx'
import type { FighterView } from './battleView.ts'
import './PromptBuilder.css'

interface Choice<Value extends string> {
  readonly value: Value
  readonly label: string
  readonly icon: TacticIconName | WeaponId
  readonly detail?: string
}

const playstyles: readonly Choice<Playstyle>[] = [
  { value: 'aggressive', label: 'Aggressive', icon: 'bolt', detail: 'Close to your weapon’s range.' },
  { value: 'defensive', label: 'Defensive', icon: 'shield', detail: 'Take a shot before closing in.' },
  { value: 'balanced', label: 'Balanced', icon: 'balance', detail: 'Close if one step sets up your weapon.' },
  { value: 'unpredictable', label: 'Unpredictable', icon: 'spark', detail: 'Vary pursuit and firing.' },
]

const weapons: readonly Choice<WeaponId>[] = WEAPONS.map(({ id, name, detail }) => ({
  value: id, label: name, icon: id, detail,
}))

const lowHealthOptions: readonly Choice<LowHealthBehavior>[] = [
  { value: 'seek-cover', label: 'Seek cover', icon: 'wall', detail: 'Move to a safer tile when threatened.' },
  { value: 'hold-position', label: 'Hold position', icon: 'pause', detail: 'Shoot or shield between required moves.' },
  { value: 'keep-pressing', label: 'Keep pressing', icon: 'bolt', detail: 'Continue your usual tactics.' },
]

const positioningOptions: readonly Choice<Positioning>[] = [
  { value: 'keep-distance', label: 'Keep distance', icon: 'distance', detail: 'Back away when opponents get close.' },
  { value: 'use-cover', label: 'Use cover', icon: 'wall', detail: 'Favor paths behind walls.' },
  { value: 'dodge', label: 'Dodge attacks', icon: 'bolt', detail: 'Choose safer tiles when moving.' },
  { value: 'take-center', label: 'Favor center', icon: 'center', detail: 'Prefer central paths when moving.' },
]

function ChoiceButton({ choice, pressed, disabled, onClick }: {
  choice: Choice<string>, pressed: boolean, disabled?: boolean, onClick: () => void,
}) {
  return (
    <button type="button" className="tactic-option" aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <span className="tactic-option-icon">
        {choice.icon === 'pan' || choice.icon === 'slingshot' || choice.icon === 'paper-plane'
          ? <Icon name={choice.icon} size={17} /> : <TacticIcon name={choice.icon} />}
      </span>
      <span className="tactic-option-text">
        {choice.label}
        {choice.detail && <small>{choice.detail}</small>}
      </span>
    </button>
  )
}

function ChoiceGroup<Value extends string>({ label, options, value, onChange }: {
  label: string, options: readonly Choice<Value>[], value: Value, onChange: (value: Value) => void,
}) {
  return (
    <fieldset className="tactic-group">
      <legend>{label}</legend>
      <div className="tactic-options">
        {options.map((choice) => (
          <ChoiceButton key={choice.value} choice={choice} pressed={value === choice.value} onClick={() => onChange(choice.value)} />
        ))}
      </div>
    </fieldset>
  )
}

interface PromptBuilderProps {
  readonly robot: Pick<FighterView, 'name'>
  readonly opponents: readonly Pick<FighterView, 'id' | 'name'>[]
  readonly selection: StrategySelection
  readonly onChange: (selection: StrategySelection) => void
}

export function PromptBuilder({ robot, opponents, selection, onChange }: PromptBuilderProps) {
  const orderOptionsId = useId()
  const instructionHelpId = useId()
  const { selection: effective, order, overridesWeapon, unsupported } = resolveLocalStrategy(selection)
  const targetOptions: (Choice<string> & { target: TargetPriority })[] = [
    { value: 'closest', label: 'Closest', icon: 'target', target: { kind: 'closest' } },
    { value: 'weakest', label: 'Lowest HP', icon: 'heart', target: { kind: 'weakest' } },
    { value: 'strongest', label: 'Highest HP', icon: 'crown', target: { kind: 'strongest' } },
    ...opponents.map(({ id, name }) => ({
      value: `robot:${id}`, label: name, icon: 'robot' as const, target: { kind: 'specific' as const, robotId: id },
    })),
  ]
  const target = selection.target.kind === 'specific' ? `robot:${selection.target.robotId}` : selection.target.kind
  const soleOpponent = opponents.length === 1 ? opponents[0] : undefined
  const orders = soleOpponent ? { ...effective, target: { kind: 'specific' as const, robotId: soleOpponent.id } } : effective

  return (
    <div className="tactic-workbench" role="group" aria-label={`${robot.name} tactics`}>
      <div className="tactic-board">
        <ChoiceGroup label="Playstyle" options={playstyles} value={effective.playstyle}
          onChange={(playstyle) => onChange({ ...selection, playstyle })} />
        <ChoiceGroup label="Preferred weapon" options={weapons} value={effective.preferredWeapon}
          onChange={(preferredWeapon) => onChange({
            ...selection, preferredWeapon,
            customInstruction: overridesWeapon ? '' : selection.customInstruction,
          })} />

        <details className="tactic-details">
          <summary>Positioning and low HP</summary>
          <ChoiceGroup label={`At ${LOW_HEALTH_HP} HP or less`} options={lowHealthOptions} value={effective.lowHealth}
            onChange={(lowHealth) => onChange({
              ...selection, lowHealth,
              customInstruction: order && !overridesWeapon ? '' : selection.customInstruction,
            })} />
          {opponents.length > 1 && <ChoiceGroup label="Target priority" options={targetOptions} value={target}
            onChange={(value) => {
              const option = targetOptions.find((entry) => entry.value === value)
              if (option) onChange({ ...selection, target: option.target })
            }} />}
          <fieldset className="tactic-group">
            <legend>Positioning <span className="tactic-group-hint">{selection.positioning.length}/2 selected</span></legend>
            <div className="tactic-options">
              {positioningOptions.map((choice) => {
                const pressed = selection.positioning.includes(choice.value)
                return <ChoiceButton key={choice.value} choice={choice} pressed={pressed}
                  disabled={!pressed && selection.positioning.length >= 2} onClick={() => onChange({
                    ...selection,
                    positioning: pressed
                      ? selection.positioning.filter((preference) => preference !== choice.value)
                      : [...selection.positioning, choice.value],
                  })} />
              })}
            </div>
          </fieldset>
        </details>
      </div>

      <aside className="tactic-output" aria-label={`${robot.name} round orders`}>
        <h3><TacticIcon name="note" /> Round orders</h3>
        <p className="tactic-prompt">{describeStrategy(orders, (id) => opponents.find((opponent) => opponent.id === id)?.name ?? id)}</p>
        <label className="custom-order">
          <span>Custom order</span>
          <input type="text" list={orderOptionsId} maxLength={160} value={selection.customInstruction}
            placeholder="e.g. use a slingshot" aria-describedby={instructionHelpId} aria-invalid={unsupported || undefined}
            onChange={(event) => onChange({ ...selection, customInstruction: event.currentTarget.value })} />
        </label>
        <datalist id={orderOptionsId}>{LOCAL_ORDER_OPTIONS.map((option) => <option key={option} value={option} />)}</datalist>
        <p id={instructionHelpId} className="order-feedback" data-invalid={unsupported}>
          {unsupported ? 'Choose a supported command, such as “use a slingshot” or “seek cover”.'
            : order ? `Applied to draft: ${order}.` : 'Optional. Try “use a slingshot” or “seek cover”.'}
        </p>
      </aside>
    </div>
  )
}
