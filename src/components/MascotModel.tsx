import { useEffect, useRef } from 'react'
import { robotDataUrl } from '../../shared/robotSvg.ts'
import type { RobotLook } from '../../shared/robots.ts'
import { renderMascot } from './mascotRenderer.ts'

interface Props {
  look: RobotLook
  size: number
  yaw?: number
  alt?: string
  className?: string
}

export function MascotModel({ look, size, yaw = .42, alt = '', className }: Props) {
  const image = useRef<HTMLImageElement>(null)
  const { palette, hair, accessory } = look
  const fallback = robotDataUrl(look)

  useEffect(() => {
    const src = renderMascot({ palette, hair, accessory }, yaw)
    if (image.current) image.current.src = src ?? fallback
  }, [palette, hair, accessory, yaw, fallback])

  return (
    <img ref={image} src={fallback} className={className} width={size} height={Math.round(size * 140 / 120)}
      alt={alt} draggable={false} />
  )
}
