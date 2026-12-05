// Renders the same mascot art for the lobby, match lineup, and future arena sprites.
import { getPalette, type AccessoryId, type HairId, type RobotLook } from './robots.ts'

const HEAD = 'M25 24 Q25 14 34 16 Q37 17 41 21 L57 34 Q60 37 63 34 L82 19 Q95 12 95 25 V69 Q95 80 84 80 H36 Q25 80 25 69 Z'
const LIMBS = 'M26 63 C16 64 8 58 8 47 M94 57 C113 52 120 64 108 76 M50 76 C58 94 71 108 91 111 L88 121 M67 76 C61 90 50 108 43 121 L36 116'

function renderHair(hair: HairId, trim: string): string {
  switch (hair) {
    case 'none':
      return ''
    case 'quiff':
      return `<path d="M26 30 C23 22 25 12 33 8 Q32 13 37 12 Q44 10 47 5 Q50 15 45 19 Q50 18 54 19 Q51 28 43 28 Q35 27 26 30 Z" fill="${trim}"/>
        <path d="M29 23 Q34 17 43 17" fill="none" stroke="#171220" stroke-opacity=".35" stroke-width="1.5" stroke-linecap="round"/>`
    case 'curls':
      return `<path d="M74 30 C69 29 69 22 73 20 C71 15 77 12 80 15 C79 8 87 7 90 12 C94 8 101 12 99 17 C105 19 104 26 99 28 C97 34 92 31 90 30 C86 35 81 33 79 30 Q76 33 74 30 Z" fill="${trim}"/>
        <path d="M78 20 C82 18 85 22 83 25 M92 17 C96 18 97 21 95 24" fill="none" stroke="#171220" stroke-opacity=".35" stroke-width="1.5" stroke-linecap="round"/>`
  }
}

function renderAccessory(accessory: AccessoryId, trim: string): string {
  switch (accessory) {
    case 'none':
    case 'cape':
      return ''
    case 'glasses':
      return `<g fill="none" stroke="${trim}" stroke-width="2" stroke-linejoin="round">
        <rect x="33.5" y="43" width="25" height="24" rx="6"/>
        <rect x="61.5" y="43" width="25" height="24" rx="6"/>
        <path d="M58.5 54 Q60 52 61.5 54 M30 49 H34 M86 49 H90" stroke-linecap="round"/>
      </g>`
    case 'bowtie':
      return `<path d="M60 81 L48 75 Q46 74 46 77 V87 Q46 89 48 88 L60 83 L72 88 Q74 89 74 87 V77 Q74 74 72 75 Z" fill="${trim}"/>
        <circle cx="60" cy="82" r="3" fill="#191422" stroke="${trim}" stroke-width="1.5"/>`
    case 'scarf':
      return `<path d="M43 75 Q62 80 81 75 Q85 77 83 83 Q77 84 72 85 L77 99 L68 101 L62 86 Q51 86 42 81 Q40 78 43 75 Z" fill="${trim}"/>
        <path d="M66 85 Q71 85 76 83" fill="none" stroke="#191422" stroke-opacity=".4" stroke-width="1.5" stroke-linecap="round"/>`
    case 'headphones':
      return `<g fill="${trim}" stroke="#29233B" stroke-width="2.5">
          <rect x="18.5" y="47" width="11" height="21" rx="5"/>
          <rect x="90.5" y="47" width="11" height="21" rx="5"/>
        </g>`
    case 'crown':
      return `<path d="M48 18 L54 22 L60 15 L66 22 L72 18 L69 32 H51 Z" fill="#FFD36A" stroke="#724311" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M60 23 L63 26 L60 29 L57 26 Z" fill="#C04D75"/>`
  }
}

export function robotSvg(look: RobotLook): string {
  const palette = getPalette(look.palette)
  const gradientId = `pw-grad-${palette.id}`
  const bodyColor = `url(#${gradientId})`
  const cape = look.accessory === 'cape'
    ? `<path d="M35 69 Q54 72 66 77 Q75 100 64 113 Q42 104 23 112 Q31 91 35 69 Z" fill="${palette.trim}"/>`
    : ''
  const headphoneBand = look.accessory === 'headphones'
    ? '<path d="M23 54 C11 1 109 1 97 54" fill="none" stroke="#77718C" stroke-width="4.5"/>'
    : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140" width="120" height="140">
    <defs>
      <linearGradient id="${gradientId}" gradientUnits="userSpaceOnUse" x1="30" y1="19" x2="91" y2="118">
        <stop offset="0" stop-color="${palette.from}"/>
        <stop offset="1" stop-color="${palette.to}"/>
      </linearGradient>
    </defs>
    <g transform="translate(0 3) rotate(3 60 61)">
      ${cape}
      <path d="${LIMBS}" fill="none" stroke="${bodyColor}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
      ${headphoneBand}
      <path d="${HEAD}" fill="${bodyColor}"/>
      <rect x="29.5" y="38" width="61" height="37" rx="7" fill="#100F17"/>
      <g fill="none" stroke="#FFFDFB" stroke-linecap="round">
        <circle cx="46" cy="55" r="8.7" stroke-width="3.8"/>
        <circle cx="74" cy="55" r="8.7" stroke-width="3.8"/>
        <path d="M55 67.5 Q60 71 65 67.5" stroke-width="2.7"/>
      </g>
      ${renderAccessory(look.accessory, palette.trim)}
      ${renderHair(look.hair, palette.trim)}
    </g>
  </svg>`
}

export function robotDataUrl(look: RobotLook): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(robotSvg(look))}`
}
