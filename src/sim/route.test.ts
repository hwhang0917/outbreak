import { test } from 'node:test'
import assert from 'node:assert/strict'
import { H, T, W, generate } from './city.ts'
import { createRoute, hop } from './route.ts'
import { seeded } from './rng.ts'

// No journey is longer than a few times round the map.
const STEPS_MAX = 4 * (W + H)
const JOURNEYS = 400

test('a walker gets from anywhere to anywhere, a cell at a time and through no wall', () => {
  for (const seed of [1, 2, 3, 7, 42, 1234]) {
    const city = generate(seed)
    const route = createRoute(city)
    const crowd = new Uint16Array(W * H)
    const rng = seeded(seed)
    const open: number[] = []
    for (let c = 0; c < W * H; c++) if (city.tile[c] === T.Street || city.tile[c] === T.Floor || city.tile[c] === T.Field) open.push(c)
    const any = (): number => open[Math.floor(rng() * open.length)]
    for (let j = 0; j < JOURNEYS; j++) {
      const from = any(), to = any()
      let c = from, steps = 0
      while (c !== to) {
        const n = hop(route, crowd, c, to)
        assert.ok(Math.abs(n % W - c % W) + Math.abs(Math.floor(n / W) - Math.floor(c / W)) === 1 && city.tile[n] !== T.Wall,
          `seed ${seed}: from ${from} to ${to}, stuck or astray at ${c} (${c % W}, ${Math.floor(c / W)}) after ${steps} steps`)
        c = n
        assert.ok(++steps < STEPS_MAX, `seed ${seed}: from ${from} to ${to} goes on for ever`)
      }
    }
  }
})
