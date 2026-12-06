import type { IconName } from './Icon.tsx'

/** Icon for each Prompt Builder block (by block id). */
export const STRATEGY_ICONS: Record<string, IconName> = {
  aggressive: 'zap',
  defensive: 'shield',
  balanced: 'scale',
  unpredictable: 'shuffle',
  closest: 'pin',
  weakest: 'heartCrack',
  strongest: 'crown',
  specific: 'user',
  pan: 'pan',
  slingshot: 'slingshot',
  'paper-plane': 'paper-plane',
  'seek-cover': 'undo',
  'hold-position': 'anchor',
  'keep-pressing': 'chevrons',
  'keep-distance': 'distance',
  'use-cover': 'wall',
  dodge: 'dodge',
  'take-center': 'center',
}
