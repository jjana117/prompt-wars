// Asks JetBrains Junie (via the Junie CLI in non-interactive mode) to turn a player's prompt into a tactical plan.
// Junie runs in an empty scratch folder, so it can't touch any project files. Every failure (Junie missing, slow,
// signed out, or an invalid answer) resolves to null, and the game falls back to the LocalPlanner.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Arena } from '../domain/Arena.ts'
import { WEAPON_STATS, type WeaponId } from '../domain/combatRules.ts'
import type { Position } from '../domain/combatTypes.ts'
import type { LowHealthBehavior, Positioning, TacticalPlan, TargetPriority } from '../application/strategy.ts'
import { MAX_RULES, type RuleAction, type RuleCondition, type TacticRule } from '../application/TacticRules.ts'

export interface JunieRobot {
  id: string
  name: string
  hp: number
  position: Position
}

export interface JuniePlanRequest {
  prompt: string
  self: JunieRobot
  opponents: JunieRobot[]
  arena: Arena
  arenaRows: readonly string[]
  maxHp: number
}

export interface JuniePlan {
  plan: TacticalPlan
  /** Conditional rules the robot checks every beat (may be empty). */
  rules: TacticRule[]
  reason: string
}

const APPROACHES = ['pursue', 'take-shot', 'short-approach', 'vary'] as const
const LOW_HEALTH: readonly LowHealthBehavior[] = ['seek-cover', 'hold-position', 'keep-pressing']
const POSITIONING: readonly Positioning[] = ['keep-distance', 'use-cover', 'dodge', 'take-center']
const WEAPONS = Object.keys(WEAPON_STATS) as WeaponId[]
const RULE_ACTIONS = ['attack', 'approach', 'retreat', 'take-cover', 'shield', 'hold', 'go-center', 'keep-distance'] as const
/** Allowed condition keys and their value range. */
const CONDITION_LIMITS: Record<keyof RuleCondition, [number, number] | 'boolean'> = {
  myHpAtMost: [0, 10],
  myHpAbove: [0, 10],
  enemyWithin: [0, 20],
  enemyFartherThan: [0, 20],
  targetHpAtMost: [0, 10],
  lockedOn: 'boolean',
  fromBeat: [1, 60],
  beforeBeat: [1, 60],
  targetWithin: [0, 20],
  targetFartherThan: [0, 20],
  inCover: 'boolean',
  targetInSight: 'boolean',
  enemiesAtMost: [0, 3],
  weakerThanTarget: 'boolean',
}

/** The task sent to Junie: the situation, the player's prompt, and the exact JSON shape to answer with. */
export function buildJunieTask({ prompt, self, opponents, arenaRows, maxHp }: JuniePlanRequest): string {
  const robot = (r: JunieRobot) => `${r.name} at (${r.position.x},${r.position.y}) with ${r.hp}/${maxHp} HP`
  const weapons = WEAPONS.map((w) => `${w}: ${WEAPON_STATS[w].damage} damage, range ${WEAPON_STATS[w].range}`).join('; ')
  return [
    'You are the tactical brain of a robot in a turn-based grid arena battle. Do not use any tools and do not',
    'create or edit files. Answer immediately with ONLY one JSON object and no other text.',
    '',
    `Arena rows (top to bottom; '.' floor, '#' wall that blocks movement and line of sight, '~' gap):`,
    ...arenaRows.map((row) => `  ${row}`),
    `Your robot: ${robot(self)}.`,
    `Opponents: ${opponents.map(robot).join('; ')}.`,
    `Weapons: ${weapons}. Sniper must aim for one beat before it fires. Bomb splashes nearby tiles.`,
    '',
    `The player's instructions for this battle: "${prompt}"`,
    'Interpret the instructions (including any free-text orders) and the situation, then choose the plan.',
    'Turn the instructions into concrete rules: the robot checks the rules in order every beat, and the first rule',
    'whose conditions hold and whose action is possible decides its action; otherwise the general plan decides.',
    '',
    'Answer with exactly this JSON shape:',
    `{"approach": one of ${APPROACHES.map((a) => `"${a}"`).join('|')},`,
    ` "preferredWeapon": one of ${WEAPONS.map((w) => `"${w}"`).join('|')},`,
    ` "target": "closest"|"weakest"|"strongest" or the exact name of one opponent,`,
    ` "lowHealth": one of ${LOW_HEALTH.map((l) => `"${l}"`).join('|')},`,
    ` "positioning": up to 2 of [${POSITIONING.map((p) => `"${p}"`).join(', ')}],`,
    ` "rules": up to ${MAX_RULES} rules, most specific first, each {"if": {conditions}, "then": action, "weapon"?, "target"?, "label"},`,
    ' "reason": one short sentence explaining the plan to the player}',
    '',
    'Rule conditions (use only the keys you need; all must hold; HP is 0-10; distances are tile steps; beats start at 1):',
    '  myHpAtMost, myHpAbove, enemyWithin (nearest enemy distance <= n), enemyFartherThan, targetHpAtMost,',
    '  targetWithin, targetFartherThan (distance to the rule target), enemiesAtMost (enemies still standing),',
    '  lockedOn (an enemy sniper is aiming at me), inCover (no enemy can see me), targetInSight (I can see the target),',
    '  weakerThanTarget (I have less HP than the target) - these four are true/false; fromBeat, beforeBeat',
    `Rule actions: ${RULE_ACTIONS.map((a) => `"${a}"`).join(', ')}.`,
    '  "attack" may set "weapon" and "target"; "approach" may set "target" (same values as the plan target);',
    '  "keep-distance" needs "distance" (1-6 tiles) and may set "target": the robot stays that far from the target.',
    '  "label" is at most 6 words, e.g. "Low HP: hide behind walls".',
    'Example rules: {"if": {"myHpAtMost": 4}, "then": "take-cover", "label": "Low HP: hide"},',
    '  {"if": {"targetHpAtMost": 3, "enemyWithin": 2}, "then": "attack", "weapon": "bomb", "target": "weakest", "label": "Finish weak enemies with bombs"},',
    '  {"if": {"inCover": false, "myHpAtMost": 5}, "then": "take-cover", "label": "Exposed and hurt: hide"},',
    '  {"if": {}, "then": "keep-distance", "distance": 4, "target": "closest", "label": "Snipe from 4 tiles"}',
  ].join('\n')
}

/** Reads Junie's `--output-format json` output and returns a valid plan, or null. */
export function parseJunieOutput(stdout: string, opponents: readonly JunieRobot[]): JuniePlan | null {
  let result: unknown
  try {
    result = (JSON.parse(stdout) as { result?: unknown }).result
  } catch {
    return null
  }
  if (typeof result !== 'string') return null
  const json = result.slice(result.indexOf('{'), result.lastIndexOf('}') + 1)
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(json) as Record<string, unknown>
  } catch {
    return null
  }

  const pick = <T extends string>(options: readonly T[], value: unknown): T | null =>
    options.includes(value as T) ? (value as T) : null
  const approach = pick(APPROACHES, raw.approach)
  const preferredWeapon = pick(WEAPONS, raw.preferredWeapon)
  const lowHealth = pick(LOW_HEALTH, raw.lowHealth)
  if (!approach || !preferredWeapon || !lowHealth) return null

  const target = parseTarget(raw.target, opponents)
  if (!target) return null

  const positioning = Array.isArray(raw.positioning)
    ? [...new Set(raw.positioning.filter((p): p is Positioning => POSITIONING.includes(p as Positioning)))].slice(0, 2)
    : []
  const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 160) : ''
  const rules = Array.isArray(raw.rules)
    ? raw.rules.map((rule) => parseRule(rule, opponents)).filter((rule): rule is TacticRule => rule !== null).slice(0, MAX_RULES)
    : []

  return { plan: { approach, preferredWeapon, target, lowHealth, positioning }, rules, reason }
}

function parseTarget(value: unknown, opponents: readonly JunieRobot[]): TargetPriority | null {
  if (value === 'closest' || value === 'weakest' || value === 'strongest') return { kind: value }
  const named = typeof value === 'string' ? opponents.find((o) => o.name.toLowerCase() === value.toLowerCase()) : undefined
  return named ? { kind: 'specific', robotId: named.id } : null
}

/** One rule from Junie's answer, or null if anything about it is invalid (it's then skipped). */
export function parseRule(value: unknown, opponents: readonly JunieRobot[]): TacticRule | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const conditions = (raw.if ?? {}) as Record<string, unknown>
  if (typeof conditions !== 'object' || conditions === null) return null

  const when: RuleCondition = {}
  for (const [key, val] of Object.entries(conditions)) {
    const limit = CONDITION_LIMITS[key as keyof RuleCondition]
    if (!limit) return null
    if (limit === 'boolean') {
      if (typeof val !== 'boolean') return null
      ;(when as Record<string, boolean>)[key] = val
    } else {
      if (typeof val !== 'number' || !Number.isInteger(val) || val < limit[0] || val > limit[1]) return null
      ;(when as Record<string, number>)[key] = val
    }
  }

  const type = RULE_ACTIONS.find((a) => a === raw.then)
  if (!type) return null
  let action: RuleAction
  if (type === 'attack' || type === 'approach' || type === 'keep-distance') {
    const target = raw.target === undefined ? undefined : parseTarget(raw.target, opponents)
    if (target === null) return null
    if (type === 'keep-distance') {
      const distance = raw.distance
      if (typeof distance !== 'number' || !Number.isInteger(distance) || distance < 1 || distance > 6) return null
      action = { type, distance, ...(target && { target }) }
    } else if (type === 'attack') {
      const weapon = raw.weapon === undefined ? undefined : WEAPONS.find((w) => w === raw.weapon)
      if (raw.weapon !== undefined && !weapon) return null
      action = { type, ...(weapon && { weapon }), ...(target && { target }) }
    } else {
      action = { type, ...(target && { target }) }
    }
  } else {
    action = { type }
  }

  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 48) : type
  return { when, do: action, label }
}

/**
 * Finds the Junie CLI: JUNIE_PATH, then `junie` on the PATH, then the copy JetBrains IDEs install for their
 * Junie integration (e.g. %LOCALAPPDATA%\JetBrains\WebStorm2026.3\acp-agents\junie\<version>\junie\junie.exe).
 */
export function findJunie(): string | null {
  if (process.env.JUNIE_PATH) return existsSync(process.env.JUNIE_PATH) ? process.env.JUNIE_PATH : null
  // The standalone install: a launcher script plus versions/<current>/junie/junie.exe.
  const dataDir = process.env.JUNIE_DATA ?? join(homedir(), '.local', 'share', 'junie')
  const current = readFirstLine(join(dataDir, 'current'))
  const installed = current && join(dataDir, 'versions', current, 'junie', process.platform === 'win32' ? 'junie.exe' : 'junie')
  if (installed && existsSync(installed)) return installed

  const onPath = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['junie'], { encoding: 'utf8' })
  if (onPath.status === 0) {
    // Batch launchers (.bat/.cmd) can't be started without a shell, which would mangle the task text.
    const first = onPath.stdout.split(/\r?\n/).find((line) => line && !/\.(bat|cmd)$/i.test(line))
    if (first) return first.trim()
  }
  const roots = [
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'JetBrains'),
    join(homedir(), 'Library', 'Application Support', 'JetBrains'),
    join(homedir(), '.local', 'share', 'JetBrains'),
  ].filter((root): root is string => Boolean(root) && existsSync(root as string))
  const exe = process.platform === 'win32' ? 'junie.exe' : 'junie'
  const found: string[] = []
  for (const root of roots) {
    for (const ide of safeList(root)) {
      const agentDir = join(root, ide, 'acp-agents', 'junie')
      for (const version of safeList(agentDir)) {
        const candidate = join(agentDir, version, 'junie', exe)
        if (existsSync(candidate)) found.push(candidate)
      }
    }
  }
  // Newest version first (version folders sort naturally, e.g. 4231.4.0).
  return found.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? null
}

function readFirstLine(file: string): string | null {
  try {
    return readFileSync(file, 'utf8').split(/\r?\n/)[0].trim() || null
  } catch {
    return null
  }
}

function safeList(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

export interface JuniePlannerOptions {
  command: string
  timeoutMs?: number
}

export class JuniePlanner {
  readonly command: string
  readonly timeoutMs: number
  readonly #workDir: string

  constructor({ command, timeoutMs = 25_000 }: JuniePlannerOptions) {
    this.command = command
    this.timeoutMs = timeoutMs
    // An empty folder: Junie runs "in" it, so it has no project files to read or change.
    this.#workDir = join(tmpdir(), 'prompt-wars-junie')
    mkdirSync(this.#workDir, { recursive: true })
  }

  plan(request: JuniePlanRequest): Promise<JuniePlan | null> {
    const args = [
      '--task', buildJunieTask(request),
      // Answers directly instead of running a full coding-agent loop (about 10 s instead of 35+ s).
      '--act-as-interactive',
      '--max-steps', '4',
      '--output-format', 'json',
      '--skip-update-check',
      '-p', this.#workDir,
    ]
    // Junie uses the JetBrains account login saved by `junie` (free Junie Lite). An API key from .env is only passed
    // on when JUNIE_USE_API_KEY=true, since a key without a license makes every request fail.
    const env = { ...process.env }
    if (process.env.JUNIE_USE_API_KEY !== 'true') delete env.JUNIE_API_KEY

    return new Promise((resolve) => {
      let stdout = ''
      let settled = false
      const finish = (plan: JuniePlan | null) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(plan)
      }
      const child = spawn(this.command, args, { cwd: this.#workDir, env, windowsHide: true })
      const timer = setTimeout(() => {
        child.kill()
        finish(null)
      }, this.timeoutMs)
      child.stdout.on('data', (chunk) => (stdout += chunk))
      child.on('error', () => finish(null))
      child.on('close', () => {
        const plan = parseJunieOutput(stdout, request.opponents)
        if (!plan) console.warn(`[junie] no usable plan for ${request.self.name}: ${stdout.slice(0, 200)}`)
        finish(plan)
      })
    })
  }
}
