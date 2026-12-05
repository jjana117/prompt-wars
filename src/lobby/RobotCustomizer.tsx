import { LOOK_OPTIONS, getPalette, randomLook, type PaletteId, type RobotLook } from '../../shared/robots.ts'
import { RobotAvatar } from '../components/RobotAvatar.tsx'
import { MascotModel } from '../components/MascotModel.tsx'

const SECTIONS: { key: keyof RobotLook; label: string }[] = [
  { key: 'palette', label: 'Colors' },
  { key: 'hair', label: 'Hair' },
  { key: 'accessory', label: 'Accessories' },
]

interface Props {
  look: RobotLook
  onChange: (look: RobotLook) => void
  disabled?: boolean
}

export function RobotCustomizer({ look, onChange, disabled = false }: Props) {
  return (
    <div className="customizer">
      <div className="customizer-preview">
        <MascotModel look={look} size={150} alt="Your mascot" className="bob" />
        <button type="button" className="btn btn-ghost btn-small" disabled={disabled} onClick={() => onChange(randomLook())}>
          Randomize
        </button>
      </div>

      {SECTIONS.map(({ key, label }) => (
        <fieldset key={key} className="option-group" disabled={disabled}>
          <legend>{label}</legend>
          <div className="option-row">
            {LOOK_OPTIONS[key].map((option) => {
              const candidate = { ...look, [key]: option.id }
              const selected = look[key] === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  className={`option${selected ? ' selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => !selected && onChange(candidate)}
                >
                  {key === 'palette' ? (
                    <PaletteSwatch id={candidate.palette} />
                  ) : (
                    <RobotAvatar look={candidate} size={44} />
                  )}
                  <span>{option.name}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

function PaletteSwatch({ id }: { id: PaletteId }) {
  const p = getPalette(id)
  return <span className="swatch" style={{ background: `linear-gradient(135deg, ${p.from}, ${p.to})` }} />
}
