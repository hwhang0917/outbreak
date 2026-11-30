import { test } from 'node:test'
import assert from 'node:assert/strict'
import { K, O, T, W, generate } from './city.ts'
import { empty, put, run, stretch, until } from './kit.ts'
import { A, ACT, CAUSE, EV, S, SOIL, createSim, setTile, spot } from './sim.ts'
import { BURN_TICKS, FIRE_EVERY, FUEL_CROP, FUEL_FLOOR, FUEL_WALL, buildingOf, catchFire, douse, ignite } from './fire.ts'
import { chores, isCropCell, relieve } from './life.ts'
import { DOWN_TICKS } from './medic.ts'

// A die that never comes up, and one that lights whatever is of the same building (walls
// too) but carries no ember next door and starts no fire of its own.
const NEVER = (): number => 0.999
const WITHIN = (): number => 0.004

test('a lit floor burns its fuel down and goes out charred, lighting nothing when the dice say no', () => {
  const sim = empty()
  sim.rng = NEVER
  const home = sim.city.buildings.find(b => b.kind === K.Home)!
  const cell = spot(sim, home.rooms[0], O.None)
  assert.ok(ignite(sim, cell))
  assert.ok(!ignite(sim, cell), 'it burns already')
  assert.ok(!ignite(sim, home.anchor), 'a street has no fuel')
  run(sim, FIRE_EVERY * FUEL_FLOOR + FIRE_EVERY)
  assert.deepEqual([sim.blaze.length, sim.charred[cell], sim.damage.length, sim.fire[cell]], [0, 1, 1, 0])
  assert.equal(sim.tally[EV.Blaze], 1)
})

test('fire spreads through its building and not across the street: doors broken, walls holes', () => {
  const sim = empty()
  sim.rng = WITHIN
  const { city } = sim
  const bi = city.buildings.findIndex(b => b.kind === K.Home), home = city.buildings[bi]
  ignite(sim, spot(sim, home.rooms[0], O.None))
  assert.ok(until(sim, 20 * FIRE_EVERY * FUEL_WALL, () => sim.blaze.length === 0), 'it burns out')
  assert.ok(sim.damage.length > 20)
  for (const c of sim.damage) assert.equal(buildingOf(city, c) === bi || city.id[c] === bi, true, 'only this building burnt')
  assert.equal(city.tile[home.doors[0]], T.DoorBroken)
  assert.equal(city.tile[home.y * W + home.x], T.Hole)
})

test('a person on a burning cell runs in a frenzy and dies as charcoal; doused, they wait for a medic', () => {
  const sim = empty()
  sim.rng = NEVER
  const home = sim.city.buildings.find(b => b.kind === K.Home)!
  const cell = spot(sim, home.rooms[0], O.None)
  const i = put(sim, A.Civ, cell, S.Idle)
  ignite(sim, cell)
  run(sim, 2)
  assert.ok(sim.burn[i] > 0 && sim.state[i] === S.Frenzy && sim.tally[EV.Burning] === 1)
  run(sim, BURN_TICKS + 1)
  assert.equal(sim.cause[i], CAUSE.Burned)

  const j = put(sim, A.Civ, stretch(sim.city, 20), S.Idle)
  catchFire(sim, j)
  douse(sim, j)
  assert.deepEqual([sim.burn[j], sim.hurt[j], sim.state[j]], [0, 1, S.Down])
  run(sim, DOWN_TICKS + 2)
  assert.equal(sim.cause[j], CAUSE.Burned, 'nobody came')
})

test('an alarm sends the brigade, who spray the building till it is cold', () => {
  const sim = createSim(generate(1, 300), { police: 0, medics: 0, guards: 0, firefighters: 8, hour: 12 })
  assert.equal(sim.firefighters, 8)
  const { city } = sim
  // A fire in the fire station itself, so they are there before it burns out.
  const cell = spot(sim, sim.firehouse[1] ?? sim.firehouse[0], O.None)
  ignite(sim, cell)
  sim.alarms.push(cell, sim.tick)
  let sprayed = false
  assert.ok(until(sim, 3000, () => { sprayed ||= sim.sprays.length > 0; return sim.blaze.length === 0 }), 'cold')
  assert.ok(sprayed)
  assert.ok(until(sim, 3000, () => !sim.state.subarray(0, sim.n).some((s, i) => sim.kind[i] === A.Fire && s === S.Douse)), 'and home again')
  void city
})

test('a builder mends a hole by day, in peace', () => {
  const sim = empty()
  const { city } = sim
  const office = city.rooms.findIndex(r => r.kind === K.Office)
  const b = put(sim, A.Civ, spot(sim, office, O.None), S.Idle)
  sim.work[b] = office
  sim.builder[b] = 1
  sim.wake[b] = 0
  sim.back[b] = 3599
  // A wall beside the office's street door, with the street outside it to stand on.
  const building = city.buildings[city.rooms[office].building], door = building.doors[0]
  const wall = [door - 1, door + 1, door - W, door + W].find(c => city.tile[c] === T.Wall)!
  setTile(sim, wall, T.Hole)
  sim.damage.push(wall)
  assert.ok(until(sim, 600, () => sim.state[b] === S.Build), 'takes the job')
  assert.ok(until(sim, 1200, () => city.tile[wall] === T.Wall), 'mended')
  assert.equal(sim.tally[EV.Rebuilt], 1)
  assert.equal(sim.damage.length, 0)
})

test('a builder puts broken furniture back as it was', async () => {
  const { wreck } = await import('./sim.ts')
  const sim = empty()
  const { city } = sim
  const office = city.rooms.findIndex(r => r.kind === K.Office)
  const b = put(sim, A.Civ, spot(sim, office, O.None), S.Idle)
  sim.work[b] = office
  sim.builder[b] = 1
  sim.wake[b] = 0
  sim.back[b] = 3599
  const room = city.rooms[office]
  let desk = -1
  for (let y = room.y; y < room.y + room.h && desk < 0; y++) for (let x = room.x; x < room.x + room.w; x++) if (city.obj[y * W + x] === O.Desk) { desk = y * W + x; break }
  assert.ok(wreck(sim, desk) && city.obj[desk] === O.Debris)
  assert.ok(until(sim, 1800, () => city.obj[desk] === O.Desk), 'mended')
  assert.equal(sim.damage.length, 0)
})

test('a field burns, the fire running from row to row across the ground between; burnt, it does not burn again till sown', () => {
  const sim = empty()
  const { city } = sim
  const farm = city.rooms.findIndex(r => r.kind === K.Farm)
  const field = [...city.tile.keys()].filter(c => city.tile[c] === T.Field && city.id[c] === farm)
  // Crops stand on every other column; the ground between carries the fire across.
  for (const c of field) if (isCropCell(c)) sim.crop[c] = 3
  // Every chance to spread taken, and no fire of the city's own.
  sim.rng = WITHIN
  assert.ok(ignite(sim, field[0]))
  run(sim, FIRE_EVERY * (FUEL_CROP + 2) * (city.rooms[farm].w + city.rooms[farm].h))
  assert.equal(sim.blaze.length, 0, 'burnt out')
  assert.ok(field.every(c => sim.crop[c] === 0), 'the whole crop is gone')
  assert.ok(field.every(c => !sim.charred[c]), 'and the soil can be sown again')
  assert.ok(!ignite(sim, field[0]), 'black ground has nothing left to burn')
  assert.equal(sim.damage.length, 0, 'nothing for a builder to mend')
  assert.ok(city.tile.every(t => t !== T.Hole && t !== T.DoorBroken), 'no building was lit by it')
})

test('a fire in a farm field is the brigade\'s too: the alarm sends a crew, who put it out with crop still standing', () => {
  const sim = createSim(generate(1, 300), { police: 0, medics: 0, guards: 0, firefighters: 8, hour: 12 })
  const { city } = sim
  // The farm nearest the fire station, so the crew is there while it still burns.
  const station = city.rooms[sim.firehouse[0]]
  const farms = city.rooms.flatMap((r, k) => r.kind === K.Farm ? [k] : [])
  const farm = farms.reduce((a, b) => Math.hypot(city.rooms[a].x - station.x, city.rooms[a].y - station.y) <= Math.hypot(city.rooms[b].x - station.x, city.rooms[b].y - station.y) ? a : b)
  const field = [...city.tile.keys()].filter(c => city.tile[c] === T.Field && city.id[c] === farm)
  for (const c of field) sim.crop[c] = 3
  const cell = field[field.length >> 1]
  assert.equal(buildingOf(city, cell), city.rooms[farm].building)
  assert.ok(ignite(sim, cell))
  sim.alarms.push(cell, sim.tick)
  let sprayed = false
  assert.ok(until(sim, 6000, () => { sprayed ||= sim.sprays.length > 0; return sim.blaze.length === 0 }), 'cold')
  assert.ok(sprayed, 'the crew sprayed it')
  assert.ok(field.some(c => sim.crop[c] > 0), 'and saved some of the crop')
})

test('a farm hand in a field that burns runs out of it to the street', () => {
  const sim = empty()
  const { city } = sim
  const farm = city.rooms.findIndex(r => r.kind === K.Farm)
  const field = [...city.tile.keys()].filter(c => city.tile[c] === T.Field && city.id[c] === farm)
  const hand = put(sim, A.Civ, field[field.length >> 1], S.Idle)
  sim.work[hand] = farm
  sim.rng = NEVER
  assert.ok(ignite(sim, field[(field.length >> 1) + 3]))
  run(sim, 8)
  assert.equal(sim.state[hand], S.Flee)
  assert.equal(city.tile[sim.target[hand]], T.Street)
})

test('a farm hand brings a burnt cell back a stage a visit: new earth, the plough, then sown where a row runs', () => {
  const sim = empty()
  const { city } = sim
  const farm = city.rooms.findIndex(r => r.kind === K.Farm)
  const field = [...city.tile.keys()].filter(c => city.tile[c] === T.Field && city.id[c] === farm)
  const row = field.find(c => isCropCell(c))!
  sim.soil[row] = SOIL.Burnt
  const hand = put(sim, A.Civ, row, S.Idle)
  sim.work[hand] = farm
  const acts: number[] = []
  for (const want of [SOIL.Dirt, SOIL.Plowed, SOIL.Good]) {
    sim.act[hand] = ACT.None
    assert.equal(chores(sim, hand), false)
    assert.equal(sim.soil[row], want)
    acts.push(sim.act[hand])
  }
  assert.deepEqual(acts, [ACT.Dirt, ACT.Plow, ACT.Seed])
  assert.equal(sim.crop[row], 1, 'sown')
  assert.equal(city.base[row], sim.ground[row], 'and the colour of soil again')
})

test('a burnt farm with no hands of its own is sent some at dawn from the farms with nothing burnt', () => {
  const sim = empty()
  const { city } = sim
  const farms = city.rooms.flatMap((r, k) => r.kind === K.Farm ? [k] : [])
  const [burnt, whole] = farms
  const cellOf = (farm: number): number => sim.fields.find(c => city.id[c] === farm)!
  sim.soil[cellOf(burnt)] = SOIL.Burnt
  const hands = [0, 1, 2, 3].map(() => { const i = put(sim, A.Civ, cellOf(whole), S.Idle); sim.work[i] = whole; return i })
  relieve(sim)
  assert.equal(hands.filter(i => sim.work[i] === burnt).length, 2, 'half of them go')
  assert.equal(hands.filter(i => sim.work[i] === whole).length, 2, 'and half stay')
})

test('a builder puts a burnt park right: the turf round where they work is green again', () => {
  const sim = empty()
  const { city } = sim
  const office = city.rooms.findIndex(r => r.kind === K.Office)
  const b = put(sim, A.Civ, spot(sim, office, O.None), S.Idle)
  sim.work[b] = office
  sim.builder[b] = 1
  sim.wake[b] = 0
  sim.back[b] = 3599
  const park = city.rooms.findIndex(r => r.kind === K.Park), room = city.rooms[park]
  const middle = (room.y + (room.h >> 1)) * W + room.x + (room.w >> 1)
  // Burnt as a fire would leave it: black, and on the builders' list.
  const burnt = [middle, middle + 1, middle + W]
  for (const c of burnt) { sim.charred[c] = 1; sim.damage.push(c) }
  assert.ok(until(sim, 6000, () => burnt.every(c => !sim.charred[c])), 'mended')
  assert.equal(sim.tally[EV.Rebuilt], 1, 'in one visit')
  for (const c of burnt) assert.equal(city.base[c], sim.ground[c])
})

test('a medic waits outside a building that burns, and goes in for the collapsed when it is out', () => {
  const sim = empty()
  sim.rng = NEVER
  const { city } = sim
  const home = city.buildings.find(b => b.kind === K.Home && b.rooms.length > 1)!
  const lit = spot(sim, home.rooms[0], O.None), lain = spot(sim, home.rooms[1], O.None)
  const down = put(sim, A.Civ, lain, S.Down)
  sim.until[down] = sim.tick + 100 * DOWN_TICKS
  const medic = put(sim, A.Medic, home.anchor, S.Collect)
  sim.quarry[medic] = down + 1
  ignite(sim, lit)
  let inside = 0
  assert.ok(until(sim, 20 * FIRE_EVERY * FUEL_WALL, () => {
    if (sim.blaze.length && city.tile[sim.pos[medic]] === T.Floor) inside++
    return sim.blaze.length === 0
  }), 'it burns out')
  assert.equal(inside, 0, 'never in while it burnt')
  assert.equal(sim.state[medic], S.Collect, 'and still there for them')
  assert.ok(until(sim, 400, () => sim.state[down] !== S.Down), 'reached once it is out')
})

test('with the door alight, those inside keep to the far side of the house and not in a heap at the fire', () => {
  const sim = empty()
  sim.rng = NEVER
  const { city } = sim
  const home = city.buildings.find(b => b.kind === K.Home && b.doors.length === 1 && b.rooms.length > 1)!
  const door = home.doors[0]
  const folk = [0, 1, 2, 3].map(() => put(sim, A.Civ, spot(sim, home.rooms[0], O.None), S.Idle))
  for (const i of folk) sim.home[i] = home.rooms[0]
  assert.ok(ignite(sim, door))
  let near = 0
  let burnt = 0
  for (let k = 0; k < 400 && sim.fire[door]; k++, burnt++) {
    run(sim, 1)
    if (k > 60) for (const i of folk) if (sim.kind[i] === A.Civ && Math.max(Math.abs(sim.pos[i] % W - door % W), Math.abs(Math.floor(sim.pos[i] / W) - Math.floor(door / W))) <= 1) near++
  }
  assert.ok(burnt > 100, 'the door burns a while')
  assert.equal(near, 0, 'nobody stands at the burning door')
})
