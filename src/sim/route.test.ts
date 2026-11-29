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

test('into a block of holding cells and out again is only by its gate, never through the bars', () => {
  const city = generate(1)
  const route = createRoute(city)
  const crowd = new Uint16Array(W * H)
  assert.ok(route.gates.length > 0, 'the city has cells, and they have gates')
  for (const gate of route.gates) {
    const k = route.cage[gate.inside]
    const room = city.rooms[city.id[gate.inside]]
    const cells = [...city.tile.keys()].filter(c => route.cage[c] === k)
    const far = cells.reduce((a, b) => Math.abs(a - gate.inside) >= Math.abs(b - gate.inside) ? a : b)
    const street = city.buildings[room.building].anchor
    for (const [from, to] of [[street, far], [far, street]]) {
      let c = from, steps = 0
      while (c !== to) {
        const n = hop(route, crowd, c, to)
        if (route.cage[n] !== route.cage[c]) assert.deepEqual([c, n].sort(), [gate.inside, gate.outside].sort(), `through the bars at ${c}`)
        c = n
        assert.ok(++steps < STEPS_MAX)
      }
    }
  }
})
