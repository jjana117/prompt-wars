import { robotDataUrl } from '../../shared/robotSvg.ts'
import type { RobotLook } from '../../shared/robots.ts'

interface Props {
  look: RobotLook
  size?: number
  alt?: string
  className?: string
}

export function RobotAvatar({ look, size = 96, alt = '', className }: Props) {
  return (
    <img
      className={className}
      src={robotDataUrl(look)}
      width={size}
      height={Math.round((size * 140) / 120)}
      alt={alt}
      draggable={false}
    />
  )
}
