// A small line-icon set (24×24, 2px strokes, drawn in the current text color).

import type { ReactNode } from 'react'

const ICONS = {
  // Playstyle
  zap: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />,
  shield: <path d="M12 21.5s7.5-3.6 7.5-9.5V5.5L12 2.5l-7.5 3V12c0 5.9 7.5 9.5 7.5 9.5Z" />,
  scale: (
    <>
      <path d="M12 3v18M8 21h8M5 7h14" />
      <path d="M5 7 2.5 13a2.5 2.5 0 0 0 5 0L5 7ZM19 7l-2.5 6a2.5 2.5 0 0 0 5 0L19 7Z" />
    </>
  ),
  shuffle: <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />,
  // Target
  pin: (
    <>
      <path d="M12 21.5s7-6.1 7-11.5a7 7 0 0 0-14 0c0 5.4 7 11.5 7 11.5Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  heartCrack: (
    <>
      <path d="M20.4 4.9a5.4 5.4 0 0 0-7.6 0L12 5.7l-.8-.8a5.4 5.4 0 0 0-7.6 7.6L12 21l8.4-8.5a5.4 5.4 0 0 0 0-7.6Z" />
      <path d="m12 5.7-1.8 3.6 3 1.8-2 3.9" />
    </>
  ),
  crown: <path d="M3 8.5 7.5 13 12 5l4.5 8L21 8.5 19 18H5L3 8.5ZM5 21h14" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  // Weapons
  bomb: (
    <>
      <circle cx="10" cy="14" r="7" />
      <path d="m13.8 8.4 1.6-1.6 1.8 1.8-1.6 1.6" />
      <path d="M16.3 7.7c.4-2 1.9-3.2 4.2-3.2" />
      <path d="M7 12.5a3 3 0 0 1 2.5-2" />
    </>
  ),
  laser: <path d="M2 12h11M18 7v10M13 12h10M14.5 8.5l7 7M21.5 8.5l-7 7" />,
  scope: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="1.5" />
      <path d="M12 3.5V8M12 16v4.5M3.5 12H8M16 12h4.5" />
    </>
  ),
  // Low HP
  undo: <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  anchor: (
    <>
      <circle cx="12" cy="5" r="2.5" />
      <path d="M12 7.5V21M5 13a7 7 0 0 0 14 0M8.5 11h7" />
    </>
  ),
  chevrons: <path d="m6 17 5-5-5-5M13 17l5-5-5-5" />,
  // Movement
  distance: <path d="M2.5 12H9M15 12h6.5M5.5 9l-3 3 3 3M18.5 9l3 3-3 3M12 6v12" />,
  wall: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 9.3h18M3 14.7h18M9 4v5.3M15 9.3v5.4M9 14.7V20" />
    </>
  ),
  dodge: <path d="m3 17 5-6 4 4 7-8M14 7h5v5" />,
  center: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
    </>
  ),
  // UI
  lock: (
    <>
      <rect x="4.5" y="10.5" width="15" height="10.5" rx="2" />
      <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
    </>
  ),
  check: <path d="m4.5 12.5 5 5 10-11" />,
  trophy: <path d="M8 21h8M12 16.5V21M7 3.5h10V9a5 5 0 0 1-10 0V3.5ZM7 5.5H4a3 3 0 0 0 3.5 4.4M17 5.5h3a3 3 0 0 1-3.5 4.4" />,
  monitor: (
    <>
      <rect x="2.5" y="3.5" width="19" height="13" rx="2" />
      <path d="M8 21h8M12 16.5V21" />
    </>
  ),
  bulb: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.7 10.7c.7.6 1.2 1.4 1.2 2.3h5c0-.9.5-1.7 1.2-2.3A6 6 0 0 0 12 3Z" />,
  skull: (
    <>
      <path d="M12 2.5a8 8 0 0 0-5 14.2V20a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3.3a8 8 0 0 0-5-14.2Z" />
      <circle cx="9" cy="11.5" r="1.5" />
      <circle cx="15" cy="11.5" r="1.5" />
      <path d="M10 21v-2.5M14 21v-2.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  sparkle: (
    <>
      <path d="M11 3.5 12.9 9 18.5 11 12.9 13 11 18.5 9.1 13 3.5 11 9.1 9 11 3.5Z" />
      <path d="M19 2.5v4M17 4.5h4" />
    </>
  ),
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof ICONS

interface Props {
  name: IconName
  size?: number
  className?: string
  /** Accessible label; without it the icon is decorative. */
  label?: string
}

export function Icon({ name, size = 20, className, label }: Props) {
  return (
    <svg
      className={`icon${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {ICONS[name]}
    </svg>
  )
}
