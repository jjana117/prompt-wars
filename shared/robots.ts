// Robot cosmetics catalog. Purely visual: every robot has identical gameplay stats.
// Shared by the server (validation) and the client (customizer + rendering).

// Gradients inspired by the JetBrains product palette.
export const PALETTES = [
  { id: 'purple', name: 'Purple', from: '#8B6AF6', to: '#7554DF', trim: '#FDD775' },
  { id: 'sunset', name: 'Sunset', from: '#FF8A1E', to: '#FE2857', trim: '#84C7FF' },
  { id: 'nebula', name: 'Nebula', from: '#7F52FF', to: '#E44857', trim: '#FFB224' },
  { id: 'lime', name: 'Lime', from: '#21D789', to: '#FCF84A', trim: '#AF99FF' },
  { id: 'ocean', name: 'Ocean', from: '#07C3F2', to: '#087CFA', trim: '#FCF84A' },
  { id: 'ember', name: 'Ember', from: '#DD1265', to: '#FDB60D', trim: '#7DF4BD' },
  { id: 'aurora', name: 'Aurora', from: '#3BEA62', to: '#B74AF7', trim: '#FF8CBA' },
  { id: 'chrome', name: 'Chrome', from: '#D5D9E6', to: '#5A5F73', trim: '#FF8CBA' },
] as const

export const HAIR = [
  { id: 'none', name: 'None' },
  { id: 'quiff', name: 'Quiff' },
  { id: 'curls', name: 'Curls' },
] as const

export const ACCESSORIES = [
  { id: 'none', name: 'None' },
  { id: 'glasses', name: 'Glasses' },
  { id: 'bowtie', name: 'Bow tie' },
  { id: 'scarf', name: 'Scarf' },
  { id: 'headphones', name: 'Headphones' },
  { id: 'crown', name: 'Crown' },
  { id: 'cape', name: 'Cape' },
] as const

export type PaletteId = (typeof PALETTES)[number]['id']
export type HairId = (typeof HAIR)[number]['id']
export type AccessoryId = (typeof ACCESSORIES)[number]['id']
export type Palette = (typeof PALETTES)[number]

export interface RobotLook {
  palette: PaletteId
  hair: HairId
  accessory: AccessoryId
}

export const LOOK_OPTIONS = {
  palette: PALETTES,
  hair: HAIR,
  accessory: ACCESSORIES,
} as const

export const DEFAULT_LOOK: RobotLook = {
  palette: 'purple',
  hair: 'none',
  accessory: 'none',
}

export function getPalette(id: PaletteId): Palette {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0]
}

export function isRobotLook(value: unknown): value is RobotLook {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (Object.keys(LOOK_OPTIONS) as (keyof RobotLook)[]).every((key) =>
    LOOK_OPTIONS[key].some((option) => option.id === v[key]),
  )
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)]
}

export function randomLook(random: () => number = Math.random): RobotLook {
  return {
    palette: pick(PALETTES, random).id,
    hair: pick(HAIR, random).id,
    accessory: pick(ACCESSORIES, random).id,
  }
}
