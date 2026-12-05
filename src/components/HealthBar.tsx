interface Props {
  hp: number
  maxHp: number
  size?: 'small' | 'large'
  showLabel?: boolean
}

export function HealthBar({ hp, maxHp, size = 'small', showLabel = false }: Props) {
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0
  const level = ratio > 0.6 ? 'high' : ratio > 0.3 ? 'mid' : 'low'
  return (
    <div className={`hp hp-${size}`}>
      <div
        className="hp-track"
        role="meter"
        aria-label="Health"
        aria-valuemin={0}
        aria-valuemax={maxHp}
        aria-valuenow={hp}
      >
        <div className={`hp-fill hp-${level}`} style={{ width: `${ratio * 100}%` }} />
      </div>
      {showLabel && (
        <span className="hp-label">
          {hp}/{maxHp} HP
        </span>
      )}
    </div>
  )
}
