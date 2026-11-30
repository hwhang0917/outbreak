// Not a test: times the simulation through an outbreak and prints a fingerprint of where it ends, so a change
// meant to leave the game as it was can be checked to end in the same place.
// node bench/sim.bench.ts [seed] [ticks] [size] [people]
import { createHash } from 'node:crypto'
import { MAP_SIZES, SIZE_GLOBAL, type MapSize } from '../src/sim/sizes.ts'

const seed = Number(process.argv[2] ?? 1), ticks = Number(process.argv[3] ?? 6000)
const size = (process.argv[4] ?? 'large') as MapSize
const [w, h] = MAP_SIZES[size], [lw, lh] = MAP_SIZES.large
const people = Number(process.argv[5] ?? Math.round(10000 * w * h / (lw * lh)))
;(globalThis as Record<string, unknown>)[SIZE_GLOBAL] = size
const { generate } = await import('../src/sim/city.ts')
const { createSim, step } = await import('../src/sim/sim.ts')
const { seedOutbreak } = await import('../src/sim/zombie.ts')

const sim = createSim(generate(seed, people))
for (let t = 0; t < 300; t++) step(sim)
seedOutbreak(sim, 40)
const slices: string[] = []
const T0 = performance.now()
let ms = 0, worst = 0
for (let t = 1; t <= ticks; t++) {
  const t0 = performance.now()
  step(sim)
  ms += performance.now() - t0
  if (t % 1000 === 0) { worst = Math.max(worst, ms / 1000); slices.push(`${t}: ${(ms / 1000).toFixed(2)} ms/tick, ${sim.zombies} zombies, ${sim.alive} alive`); ms = 0 }
}
const hash = createHash('sha1')
for (const a of [sim.pos, sim.kind, sim.state, sim.infect]) hash.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
console.log(`${size}, ${people} people, seed ${seed}`)
console.log(slices.join('\n'))
console.log('total', (performance.now() - T0).toFixed(0), 'ms');console.log('worst', worst.toFixed(2), 'ms/tick; fingerprint', hash.digest('hex').slice(0, 12), 'at tick', sim.tick)
