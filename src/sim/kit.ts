// What the tests share: a small city, emptied or not, and slots put where a test wants them.

import { W, generate, type City } from './city.ts'
import { A, FOOD_FULL, ZOMBIE_FOOD, createSim, step, type Sim } from './sim.ts'

export const city1 = (): City => generate(1, 300)

// A long straight stretch of street: n cells in a row, from the cell returned.
export function stretch(city: City, n: number): number {
  const s = city.segs.find(r => r.w >= n + 8 && r.h >= 2)!
  return (s.y + 1) * W + s.x + 4
}

// A slot put down as a kind on a cell, fed and of working age.
export function put(sim: Sim, kind: number, cell: number, state: number): number {
  const i = sim.n++
  sim.kind[i] = kind
  sim.pos[i] = sim.target[i] = cell
  sim.state[i] = state
  sim.crowd[cell]++
  sim.age[i] = 30
  sim.home[i] = kind === A.Police ? sim.station[0] : kind === A.Medic ? sim.hospital[0] : kind === A.Guard ? sim.prison[0] : kind === A.Fire ? sim.firehouse[0] : 0
  sim.food[i] = kind === A.Zombie ? ZOMBIE_FOOD : FOOD_FULL
  if (kind === A.Zombie) sim.zed[cell]++
  if (kind === A.Fire) sim.hose[cell]++
  return i
}

// A city with nobody in it but those the test puts there.
export function empty(): Sim {
  const sim = createSim(city1(), { police: 0, medics: 0, guards: 0, firefighters: 0, hour: 12 })
  for (let i = 0; i < sim.n; i++) { sim.crowd[sim.pos[i]]--; sim.kind[i] = A.None }
  sim.heads.fill(0)
  sim.stock.fill(0)
  return sim
}

export const run = (sim: Sim, ticks: number): void => { for (let k = 0; k < ticks; k++) step(sim) }

// Runs till `done` says so; false when it never does within `limit` ticks.
export function until(sim: Sim, limit: number, done: () => boolean): boolean {
  for (let k = 0; k < limit; k++) { if (done()) return true; step(sim) }
  return done()
}
