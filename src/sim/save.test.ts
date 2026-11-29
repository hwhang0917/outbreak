import { test } from 'node:test'
import assert from 'node:assert/strict'
import { T, generate } from './city.ts'
import { TICKS_PER_HOUR, createSim, step } from './sim.ts'
import { ignite } from './fire.ts'
import { createDesk, look, NEWS_EVERY } from './news.ts'
import { place } from './zombie.ts'
import { restore, snapshot } from './save.ts'

test('a game saved and resumed runs on exactly as the one that was never stopped', () => {
  const SEED = 3, BEFORE = 3 * TICKS_PER_HOUR, AFTER = 3 * TICKS_PER_HOUR
  const run = (sim: ReturnType<typeof createSim>, desk: ReturnType<typeof createDesk>, ticks: number): void => {
    for (let k = 0; k < ticks; k++) { step(sim); if (sim.tick % NEWS_EVERY === 0) look(desk, sim) }
  }
  const a = createSim(generate(SEED)), deskA = createDesk(a)
  // Trouble enough to change the city: zombies in the streets and a building alight.
  const streets = [...a.city.tile.keys()].filter(c => a.city.tile[c] === T.Street)
  for (let k = 1; k <= 20; k++) place(a, streets[Math.floor(streets.length * k / 21)])
  ignite(a, a.city.tile.indexOf(T.Floor))
  run(a, deskA, BEFORE)
  // As the browser's store would keep it: a copy, with nothing live in it.
  const save = structuredClone(snapshot(a, deskA))

  const b = createSim(generate(SEED)), deskB = createDesk(b)
  restore(b, deskB, save)
  // The view is told of the damage; then both lists are emptied, as a frame would.
  assert.ok(b.changed.length > 0)
  a.changed.length = b.changed.length = 0
  run(a, deskA, AFTER)
  run(b, deskB, AFTER)

  assert.equal(b.tick, a.tick)
  for (const [key, value] of Object.entries(a)) {
    if (typeof value === 'function' || key === 'route' || key === 'city') continue
    assert.deepEqual((b as unknown as Record<string, unknown>)[key], value, key)
  }
  for (const key of ['tile', 'obj', 'base'] as const) assert.deepEqual(b.city[key], a.city[key], key)
  assert.deepEqual(deskB.headlines, deskA.headlines)
})
