import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_STRATEGY, describeStrategy, resolveLocalStrategy } from '../../server/fight/application/strategy.ts'
import { Robot } from '../../server/fight/domain/Robot.ts'
import {
  PREVIEW_BEAT_LIMIT, advancePreview, createPreview, previewFrame, previewResult, resetPreview, startRound, updateStrategy,
} from '../../src/fight/combatPreview.ts'

test('editing both drafts during a round leaves that round’s plans locked for exactly three beats', () => {
  const initial = createPreview()
  const strategy = { ...DEFAULT_STRATEGY, preferredWeapon: 'sniper' } as const
  assert.equal(advancePreview(initial), initial)

  let current = startRound(initial)
  assert.equal(startRound(current), current)
  const lockedPlans = current.roundPlans
  current = updateStrategy(current, 'pulse', strategy)
  current = updateStrategy(current, 'ember', { ...strategy, customInstruction: 'use bomb' })
  assert.equal(current.strategies.get('pulse')?.preferredWeapon, 'sniper')
  assert.equal(current.roundPlans, lockedPlans)
  assert.equal(current.roundPlans?.get('pulse')?.preferredWeapon, 'bomb')
  assert.equal(current.roundPlans?.get('ember')?.preferredWeapon, 'laser')

  for (const beat of [1, 2, 3]) {
    current = advancePreview(current)
    assert.equal(current.round, 1)
    assert.equal(current.roundBeat, beat)
    assert.equal(Boolean(current.roundPlans), beat < 3)
  }
  assert.equal(advancePreview(current), current)

  const next = startRound(current)
  assert.equal(next.round, 2)
  assert.equal(next.roundBeat, 0)
  assert.equal(next.roundPlans?.get('pulse')?.preferredWeapon, 'sniper')
  assert.equal(next.roundPlans?.get('ember')?.preferredWeapon, 'bomb')
  assert.deepEqual(next.robots, current.robots)
})

test('changing both tactics changes the outcome of the same three beats', () => {
  const initial = createPreview()
  const swappedPulse = updateStrategy(initial, 'pulse', {
    ...DEFAULT_STRATEGY, playstyle: 'defensive', lowHealth: 'seek-cover',
  })
  const swappedBoth = updateStrategy(swappedPulse, 'ember', {
    ...DEFAULT_STRATEGY, playstyle: 'aggressive', preferredWeapon: 'bomb', lowHealth: 'keep-pressing',
  })

  function playRound(draft: ReturnType<typeof createPreview>) {
    let current = startRound(draft)
    for (let beat = 0; beat < 3; beat++) current = advancePreview(current)
    return previewFrame(current).robots.map((robot) => robot.hp)
  }

  assert.notDeepEqual(playRound(initial), playRound(swappedBoth))
})

test('reset restores the fight and keeps both edited tactics', () => {
  const edited = updateStrategy(createPreview(), 'ember', { ...DEFAULT_STRATEGY, playstyle: 'unpredictable' })
  const inProgress = advancePreview(startRound(edited))
  const reset = resetPreview(inProgress)

  assert.equal(reset.roundBeat, 0)
  assert.equal(reset.roundPlans, null)
  assert.deepEqual(reset.robots, createPreview().robots)
  assert.deepEqual(reset.strategies, edited.strategies)
})

test('a knockout ends the active round early and stops further beats', () => {
  const preview = createPreview()
  const pressing = updateStrategy(preview, 'ember', {
    ...DEFAULT_STRATEGY, playstyle: 'aggressive', preferredWeapon: 'bomb', lowHealth: 'keep-pressing',
  })
  const current = advancePreview(startRound({
    ...pressing,
    robots: [Robot.spawn('pulse', { x: 2, y: 2 }), Robot.spawn('ember', { x: 4, y: 2 }).takeDamage(9)],
  }))

  assert.equal(current.round, 1)
  assert.equal(current.roundBeat, 1)
  assert.deepEqual(previewFrame(current).robots.map((robot) => robot.hp), [7, 0])
  assert.equal(startRound(current), current)
  assert.equal(advancePreview(current), current)
})

test('the starting robots use different weapons and report what they actually fired', () => {
  const current = advancePreview(advancePreview(startRound(createPreview())))
  const [pulse, ember] = previewFrame(current).robots
  assert.equal(pulse.preferredWeapon, 'bomb')
  assert.equal(pulse.lastWeapon, 'bomb')
  assert.equal(ember.preferredWeapon, 'laser')
  assert.equal(ember.lastWeapon, 'laser')
})

test('the default fight repositions both robots after two attack beats from the same tiles', () => {
  let current = startRound(createPreview())
  for (let beat = 0; beat < 3; beat++) current = advancePreview(current)
  assert.deepEqual(current.robots.map(({ id }) => current.movements.get(id)?.attacksInPlace), [2, 2])

  const repositioned = advancePreview(startRound(current))
  assert.deepEqual(repositioned.events.filter(({ type }) => type === 'moved').map(({ robotId }) => robotId), ['pulse', 'ember'])
  assert.deepEqual(repositioned.robots.map(({ id }) => repositioned.movements.get(id)?.attacksInPlace), [0, 0])
})

test('selecting Sniper for one robot charges and fires for that robot', () => {
  const draft = updateStrategy(createPreview(), 'ember', {
    ...DEFAULT_STRATEGY, playstyle: 'defensive', preferredWeapon: 'sniper',
  })
  const aimed = advancePreview(startRound(draft))
  assert.equal(previewFrame(aimed).robots[1].aimedAt, 'pulse')
  assert.equal(previewFrame(aimed).robots[1].lastWeapon, undefined)

  const fired = advancePreview(aimed)
  assert.equal(previewFrame(fired).robots[1].lastWeapon, 'sniper')
  assert.equal(previewFrame(fired).robots[0].lastWeapon, undefined)
})

test('the beat limit ends the fight and selects the highest HP or a draw on a tie', () => {
  const running = startRound(createPreview())
  const [pulse, ember] = running.robots
  const finalBeat = advancePreview({ ...running, beat: PREVIEW_BEAT_LIMIT - 1, robots: [pulse, ember.takeDamage(1)] })
  assert.equal(finalBeat.roundPlans, null)
  assert.deepEqual(previewResult(finalBeat), { winnerId: 'pulse', reason: 'beat-limit' })
  assert.equal(startRound(finalBeat), finalBeat)
  assert.equal(advancePreview(finalBeat), finalBeat)
  assert.deepEqual(previewResult({ ...finalBeat, robots: [pulse, ember] }), { winnerId: null, reason: 'beat-limit' })
})

test('two low-HP robots resume firing after an uneventful shield standoff', () => {
  const preview = createPreview()
  let current = startRound({
    ...preview,
    robots: [Robot.spawn('pulse', { x: 2, y: 2 }).takeDamage(8), Robot.spawn('ember', { x: 4, y: 2 }).takeDamage(8)],
    strategies: new Map([['pulse', DEFAULT_STRATEGY], ['ember', DEFAULT_STRATEGY]]),
  })

  current = advancePreview(current)
  assert.deepEqual(current.events.map(({ type }) => type), ['shielded', 'shielded'])
  current = advancePreview(current)
  assert.deepEqual(current.robots.map(({ hp }) => hp), [0, 0])
})

test('aiming and shielding cannot repeat indefinitely in a sniper mirror match', () => {
  const draft = { ...DEFAULT_STRATEGY, preferredWeapon: 'sniper' } as const
  let current = updateStrategy(updateStrategy(createPreview(), 'pulse', draft), 'ember', draft)
  for (let beat = 0; beat < 21 && current.robots.every((robot) => robot.isAlive); beat++) {
    if (!current.roundPlans) current = startRound(current)
    current = advancePreview(current)
  }
  assert.deepEqual(current.robots.map(({ hp }) => hp), [0, 0])
})

test('the prompt previews the named target, positioning, and custom instruction', () => {
  const prompt = describeStrategy({
    ...DEFAULT_STRATEGY,
    target: { kind: 'specific', robotId: 'ember' },
    positioning: ['keep-distance', 'use-cover'],
    customInstruction: '  Break line of sight before chasing.  ',
  }, (id) => id === 'ember' ? 'Ember' : id)

  assert.match(prompt, /Prioritize Ember and prefer laser attacks\./)
  assert.match(prompt, /Back up when the opponent is too close\. Favor routes behind walls when moving\./)
  assert.ok(prompt.endsWith('Break line of sight before chasing.'))
})

test('the local prompt preview and round plan apply the same supported custom order', () => {
  const draft = { ...DEFAULT_STRATEGY, customInstruction: '  USE   SNIPER! ' }
  const { selection, order, unsupported } = resolveLocalStrategy(draft)
  assert.equal(order, 'use sniper')
  assert.equal(unsupported, false)
  assert.match(describeStrategy(selection, (id) => id), /prefer sniper attacks/)

  const staged = updateStrategy(createPreview(), 'pulse', draft)
  assert.equal(startRound(staged).roundPlans?.get('pulse')?.preferredWeapon, 'sniper')
  const unknown = resolveLocalStrategy({ ...draft, customInstruction: 'fire a new weapon' })
  assert.equal(unknown.unsupported, true)
  assert.equal(unknown.selection.preferredWeapon, DEFAULT_STRATEGY.preferredWeapon)
})
