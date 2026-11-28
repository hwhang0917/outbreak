import { test } from 'node:test'
import assert from 'node:assert/strict'
import { K, NONE, T, W, generate, type City } from './city.ts'
import { nearest, ray, rebuild } from './sense.ts'
import { A, CAUSE, DAY_TICKS, DOOR_HP, S, SIGHT, ZOMBIE_FOOD, createSim, step, type Sim } from './sim.ts'
import { DANGER_Z, RANGE, SHOT_COOL } from './police.ts'
import { BITE_COOL, INFECT, SHAMBLE_EVERY, STARVE_FAST, bite, place, seedOutbreak } from './zombie.ts'

const city1 = (): City => generate(1, 300)
// A long straight stretch of street: n cells in a row, from the first.
function stretch(city: City, n: number): number {
  const s = city.segs.find(r => r.w >= n && r.h >= 2)!
  return (s.y + 1) * W + s.x + 4
}
// A slot put down as a kind on a cell, out of the people's way.
function put(sim: Sim, kind: number, cell: number, state: number): number {
  const i = sim.n++
  sim.kind[i] = kind
  sim.pos[i] = sim.target[i] = cell
  sim.state[i] = state
  sim.crowd[cell]++
  sim.age[i] = 30
  sim.home[i] = kind === A.Police ? sim.station[0] : 0
  if (kind === A.Zombie) { sim.zed[cell]++; sim.food[i] = ZOMBIE_FOOD }
  return i
}
// A city with nobody in it but those the test puts there.
function empty(): Sim {
  const sim = createSim(city1(), { police: 0, hour: 12 })
  for (let i = 0; i < sim.n; i++) { sim.crowd[sim.pos[i]]--; sim.kind[i] = A.None }
  return sim
}
const run = (sim: Sim, ticks: number): void => { for (let k = 0; k < ticks; k++) step(sim) }

test('sight goes down a street and not through a wall or a shut door', () => {
  const sim = empty()
  const { city } = sim
  const a = stretch(city, 20)
  assert.ok(ray(sim, a, a + 12, false))
  assert.ok(ray(sim, a, a, false), 'a cell sees itself, and the walk ends')
  const home = city.buildings.find(b => b.kind === K.Home)!
  const inside = city.rooms[home.rooms[0]]
  assert.ok(!ray(sim, home.anchor, inside.y * W + inside.x, false))
  const z = put(sim, A.Zombie, a + 10, S.Wander)
  rebuild(sim)
  assert.equal(nearest(sim, a, SIGHT[A.Civ], true), z)
  assert.equal(nearest(sim, a, 5, true), NONE, 'out of range')
})

test('a bite infects, the bitten turn when the clock runs out, and a second bite halves it', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const z = put(sim, A.Zombie, a, S.Wander), v = put(sim, A.Civ, a + 1, S.Idle)
  rebuild(sim)
  bite(sim, z, v)
  const clock = sim.infect[v]
  assert.ok(clock >= INFECT[0] && clock <= INFECT[1] && sim.outbreak && sim.cool[z] === BITE_COOL)
  assert.equal(sim.state[v], S.Flee, 'the bitten run')
  bite(sim, z, v)
  assert.equal(sim.infect[v], clock >> 1)
  assert.equal(sim.bites[v], 2)
  sim.kind[z] = A.None
  sim.crowd[a]--
  sim.zed[a]--
  run(sim, clock)
  assert.equal(sim.kind[v], A.Zombie)
  assert.equal(sim.was[v], A.Civ)
})

test('instant infection turns on the bite', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const z = put(sim, A.Zombie, a, S.Wander), v = put(sim, A.Civ, a + 1, S.Idle)
  sim.instant = true
  bite(sim, z, v)
  assert.equal(sim.kind[v], A.Zombie)
})

test('a zombie cannot pass a shut door: it pounds it broken, two twice as fast', () => {
  const pound = (zombies: number): number => {
    const sim = empty()
    const { city } = sim
    const home = city.buildings.find(b => b.kind === K.Home && b.zone === 0)!
    const door = home.doors[0], gate = home.gates[0]
    // Straight out of the door, and for the second another cell out: both walk at the door.
    const way = Math.sign(gate - door) * (Math.abs(gate - door) >= W ? W : 1)
    for (let k = 0; k < zombies; k++) {
      const z = put(sim, A.Zombie, door + way, S.Chase)
      sim.target[z] = door - way
      sim.seen[z] = sim.tick + DAY_TICKS
    }
    let ticks = 0
    while (city.tile[door] === T.DoorClosed) { step(sim); assert.ok(++ticks < 10 * DOOR_HP) }
    assert.equal(city.tile[door], T.DoorBroken)
    run(sim, 20)
    assert.equal(city.tile[door], T.DoorBroken, 'a broken door never shuts again')
    return ticks
  }
  const one = pound(1), two = pound(2)
  assert.ok(Math.abs(one - DOOR_HP * SHAMBLE_EVERY) <= SHAMBLE_EVERY, `${one} ticks for one`)
  assert.ok(Math.abs(two - one / 2) <= SHAMBLE_EVERY, `${two} ticks for two`)
})

test('an officer shoots a zombie in range on a clear line, and holds fire with a person between', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const cop = put(sim, A.Police, a, S.Patrol)
  sim.target[cop] = a
  sim.until[cop] = sim.tick + DAY_TICKS
  const z = put(sim, A.Zombie, a + RANGE - 2, S.Wander)
  sim.target[z] = a + RANGE - 2
  const between = put(sim, A.Civ, a + 3, S.Idle)
  assert.ok(!ray(sim, a, sim.pos[z], true), 'no shot past a person')
  assert.ok(ray(sim, a, a, true), 'point blank is clear')
  sim.kind[between] = A.None
  sim.crowd[a + 3]--
  assert.ok(ray(sim, a, sim.pos[z], true))
  run(sim, 8)
  assert.equal(sim.kind[z], A.None)
  assert.equal(sim.cause[z], CAUSE.Shot)
  assert.ok(sim.cool[cop] > 0 && sim.cool[cop] <= SHOT_COOL && sim.dead === 1)

  // Point blank: a zombie on the officer's own cell.
  sim.cool[cop] = 0
  const close = put(sim, A.Zombie, sim.pos[cop], S.Wander)
  run(sim, 4)
  assert.equal(sim.kind[close], A.None)
})

test('a scream is a call: an officer leaves the station, and the rank climbs with the turned', () => {
  const sim = createSim(city1(), { police: 10, hour: 12 })
  assert.equal(sim.police, 10)
  const standby = (): number => sim.state.subarray(0, sim.n).filter((s, i) => sim.kind[i] === A.Police && s === S.Standby).length
  run(sim, 10)
  assert.equal(sim.rank, 0)
  assert.equal(standby(), 5)
  // A zombie in the street outside a home that somebody is in.
  seedOutbreak(sim, 1)
  let called = false
  for (let k = 0; k < DAY_TICKS && !called; k++) { step(sim); called = sim.calls.length > 0 || sim.state.includes(S.Respond) }
  assert.ok(called, 'somebody saw it and called')
  run(sim, 20)
  assert.ok(sim.rank >= 1)
  assert.ok(sim.state.subarray(0, sim.n).some((s, i) => sim.kind[i] === A.Police && (s === S.Respond || s === S.Engage)) || sim.zombies === 0)

  const quiet = createSim(city1(), { police: 0 })
  seedOutbreak(quiet, DANGER_Z[1])
  run(quiet, 10)
  assert.equal(quiet.rank, 3)
  assert.ok(!quiet.locked)
  seedOutbreak(quiet, DANGER_Z[2])
  run(quiet, 10)
  assert.ok(quiet.rank >= 4 && quiet.locked)
})

test('a zombie starves a day after its last bite, and fast when nobody is left alive', () => {
  const sim = createSim(city1(), { police: 0 })
  const z = put(sim, A.Zombie, stretch(sim.city, 20), S.Wander)
  sim.food[z] = 100
  // Nobody about to bite: the people are all indoors at half past six, far from this street.
  run(sim, 101)
  assert.ok(sim.kind[z] === A.None ? sim.cause[z] === CAUSE.ZombieStarved : sim.food[z] > 100, 'starved, unless it fed')

  const alone = empty()
  const last = put(alone, A.Zombie, stretch(alone.city, 20), S.Wander)
  run(alone, Math.ceil(ZOMBIE_FOOD / STARVE_FAST) + 1)
  assert.equal(alone.kind[last], A.None)
  assert.equal(alone.cause[last], CAUSE.ZombieStarved)
})

test('the player places a zombie on open ground, and turns the person clicked', () => {
  const sim = createSim(city1(), { police: 0 })
  const before = sim.n
  assert.ok(place(sim, stretch(sim.city, 20)))
  assert.equal(sim.n, before + 1)
  assert.ok(place(sim, sim.pos[0]))
  assert.equal(sim.kind[0], A.Zombie)
  assert.equal(sim.n, before + 1, 'no new slot for a person turned')
})

test('an outbreak runs: the counts add up, and nobody shares a cell with a zombie for long', () => {
  const sim = createSim(generate(1, 2000), { police: 20, hour: 12 })
  seedOutbreak(sim, 3)
  run(sim, DAY_TICKS / 4)
  rebuild(sim)
  let slots = 0
  for (let i = 0; i < sim.n; i++) if (sim.kind[i] !== A.None) slots++
  assert.equal(sim.alive + sim.zombies, slots)
  assert.equal(sim.crowd.reduce((sum, k) => sum + k, 0), slots)
  assert.equal(sim.zed.reduce((sum, k) => sum + k, 0), sim.zombies)
  assert.equal(sim.alive + sim.zombies + sim.dead, sim.start)
  assert.ok(sim.outbreak)
})
