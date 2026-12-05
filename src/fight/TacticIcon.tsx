export type TacticIconName =
  | 'bolt' | 'shield' | 'balance' | 'spark' | 'bomb' | 'beam' | 'scope'
  | 'target' | 'heart' | 'crown' | 'robot' | 'wall' | 'pause' | 'distance'
  | 'center' | 'note' | 'lock'

export function TacticIcon({ name }: { name: TacticIconName }) {
  return <span className="tactic-icon" data-icon={name} aria-hidden="true" />
}
