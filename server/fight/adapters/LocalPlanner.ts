import { resolveLocalStrategy, type Playstyle, type StrategySelection, type TacticalPlan } from '../application/strategy.ts'

const approachByPlaystyle: Record<Playstyle, TacticalPlan['approach']> = {
  aggressive: 'pursue',
  defensive: 'take-shot',
  balanced: 'short-approach',
  unpredictable: 'vary',
}

export class LocalPlanner {
  plan(draft: StrategySelection): TacticalPlan {
    const { playstyle, target, preferredWeapon, lowHealth, positioning } = resolveLocalStrategy(draft).selection
    return {
      preferredWeapon,
      target: { ...target },
      approach: approachByPlaystyle[playstyle],
      lowHealth,
      positioning: [...new Set(positioning)].slice(0, 2),
    }
  }
}
