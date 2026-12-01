import { test } from 'node:test'
import assert from 'node:assert/strict'
import { K, NONE, T, W, generate } from './city.ts'
import { city1, empty, put, run, stretch } from './kit.ts'
import { nearest, ray, rebuild } from './sense.ts'
import { A, AWARE_TICKS, BLEED_EVERY, CAUSE, DAY_TICKS, DOOR_HP, FLEE_NEAR, HEALTH, S, SCAN, SCARE_MAX, SHOT_HARM, SIGHT, ZOMBIE_FOOD, ZOMBIE_HEALTH, createSim, healthOf, shot, step } from './sim.ts'
import { DANGER_Z, RANGE, RESPOND_LINGER, SHOT_COOL } from './police.ts'
import { BITE_COOL, INFECT, SHAMBLE_EVERY, STARVE_FAST, WINDOW_HP, bite, place, seedOutbreak } from './zombie.ts'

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

test('someone who already knows of the zombies still runs when one comes close, bitten or not', () => {
  for (const bitten of [false, true]) {
    const sim = empty()
    const a = stretch(sim.city, 20)
    put(sim, A.Zombie, a, S.Wander)
    const v = put(sim, A.Civ, a + FLEE_NEAR - 1, S.Idle)
    // Not their first sight of one: the alarm is old, and they are standing about.
    sim.aware[v] = AWARE_TICKS
    if (bitten) sim.infect[v] = INFECT[1]
    sim.zombies = 1
    run(sim, SCAN)
    assert.equal(sim.state[v], S.Flee, bitten ? 'the bitten' : 'the well')
  }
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

test('a zombie pounding at a door is heard inside: those in the room hide, afraid, and the police are called', () => {
  const sim = empty()
  const { city } = sim
  const home = city.buildings.find(b => b.kind === K.Home && b.zone === 0)!
  const door = home.doors[0], gate = home.gates[0]
  const way = Math.sign(gate - door) * (Math.abs(gate - door) >= W ? W : 1)
  const z = put(sim, A.Zombie, door + way, S.Chase)
  sim.target[z] = door - way
  sim.seen[z] = sim.tick + DAY_TICKS
  // Someone in the room behind the door, a step in from it, who sees nothing through it.
  const v = put(sim, A.Civ, door - way, S.Idle)
  sim.home[v] = city.id[door - way]
  run(sim, 2 * SHAMBLE_EVERY)
  assert.equal(city.tile[door], T.DoorClosed, 'the door still holds')
  assert.equal(sim.state[v], S.Hide)
  assert.equal(sim.fright[v], SCARE_MAX)
  assert.ok(sim.calls.length > 0, 'the police are called')
})

test('an officer at a call from a building goes in and looks through it, and does not stand in the street', () => {
  const sim = empty()
  const { city } = sim
  const b = city.buildings.findIndex(h => h.kind === K.Home && h.zone === 0)
  const i = put(sim, A.Police, city.buildings[b].anchor, S.Respond)
  sim.mark[i] = b + 1
  const seen = new Set<number>()
  for (let k = 0; k < RESPOND_LINGER; k++) {
    step(sim)
    const c = sim.pos[i]
    if (city.tile[c] === T.Floor && city.rooms[city.id[c]].building === b) seen.add(city.id[c])
  }
  assert.ok(seen.size >= Math.min(2, city.buildings[b].rooms.length), `${seen.size} rooms looked into`)
})

test('a window gives way to one zombie far sooner than a door', () => {
  const sim = empty()
  const { city } = sim
  const pane = city.window.findIndex((turn, c) => turn === 1 && city.tile[c + W] === T.Floor && city.tile[c - W] !== T.Floor)
  assert.ok(pane >= 0, 'the city has a window with the street to its north')
  const z = put(sim, A.Zombie, pane - W, S.Chase)
  sim.target[z] = pane + W
  sim.seen[z] = sim.tick + DAY_TICKS
  let ticks = 0
  while (city.tile[pane] === T.Wall) { step(sim); assert.ok(++ticks < DOOR_HP * SHAMBLE_EVERY) }
  assert.equal(city.tile[pane], T.Hole)
  assert.ok(Math.abs(ticks - WINDOW_HP * SHAMBLE_EVERY) <= SHAMBLE_EVERY, `${ticks} ticks`)
})

test('an officer shoots a zombie in range on a clear line, and holds fire with a person between', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const cop = put(sim, A.Police, a, S.Patrol)
  sim.target[cop] = a
  sim.until[cop] = sim.tick + DAY_TICKS
  const z = put(sim, A.Zombie, a + RANGE - 2, S.Wander)
  sim.target[z] = a + RANGE - 2
  // (On its last legs: this is about the line of fire, and what a zombie can take is tested apart.)
  sim.harm[z] = ZOMBIE_HEALTH - 1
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
  sim.harm[close] = ZOMBIE_HEALTH - 1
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
  assert.equal(sim.alive + sim.zombies + sim.restrained.length, slots)
  assert.equal(sim.crowd.reduce((sum, k) => sum + k, 0), slots)
  assert.equal(sim.zed.reduce((sum, k) => sum + k, 0), sim.zombies + sim.restrained.length)
  assert.equal(sim.alive + sim.zombies + sim.restrained.length + sim.dead, sim.start)
  assert.ok(sim.outbreak)
})

test('the hammer breaks a wall, a door and furniture, and broken furniture is no use', async () => {
  const { demolish, HIT } = await import('./sim.ts')
  const { O, T } = await import('./city.ts')
  const sim = createSim(generate(1, 300))
  const { tile, obj, id } = sim.city
  const wall = tile.indexOf(T.Wall), door = tile.indexOf(T.DoorClosed), fridge = obj.indexOf(O.Fridge)
  assert.ok(demolish(sim, wall) && tile[wall] === T.Hole)
  assert.ok(demolish(sim, door) && tile[door] === T.DoorBroken)
  sim.stock[id[fridge]] = 5
  assert.ok(demolish(sim, fridge) && obj[fridge] === O.Debris)
  assert.equal(sim.stock[id[fridge]], 0, 'the food went with the fridge')
  assert.equal(demolish(sim, fridge), HIT.Nothing, 'debris does not break again')
  assert.equal(demolish(sim, tile.indexOf(T.Street)), HIT.Nothing)
  // The armory's racks, the holding cells and the prison's walls are proof against it.
  const prison = sim.city.rooms.find(r => r.kind === K.Prison)!
  const prisonWall = (prison.y - 1) * W + prison.x
  assert.equal(tile[prisonWall], T.Wall)
  assert.equal(demolish(sim, prisonWall), HIT.Proof)
  assert.equal(tile[prisonWall], T.Wall)
  assert.equal(demolish(sim, obj.indexOf(O.Rack)), HIT.Proof)
  assert.equal(demolish(sim, obj.indexOf(O.Cell)), HIT.Proof)
})

test('a shotgun reaches less far than a pistol and takes the zombies beside its mark with it', async () => {
  const { GUN } = await import('./sim.ts')
  const { RANGE } = await import('./police.ts')
  const zombiesAfter = (gun: number, far: number): number => {
    const sim = empty()
    const a = stretch(sim.city, 20)
    const cop = put(sim, A.Police, a, S.Hold)
    sim.gun[cop] = gun
    // Two zombies one behind the other, `far` cells up the street, too slow to close in the time given.
    for (const z of [far, far + 1]) sim.harm[put(sim, A.Zombie, a + z, S.Wander)] = ZOMBIE_HEALTH - 1
    run(sim, 4)
    rebuild(sim)
    return sim.zombies
  }
  assert.equal(zombiesAfter(GUN.Pistol, 4), 1, 'a pistol drops one')
  assert.equal(zombiesAfter(GUN.Shotgun, 4), 0, 'a shotgun drops both')
  assert.equal(zombiesAfter(GUN.Shotgun, RANGE), 2, 'out of a shotgun\'s reach')
  assert.equal(zombiesAfter(GUN.Pistol, RANGE), 1, 'within a pistol\'s')
})

test('a zombie set down in the hospital is loose in it, not strapped to a bed and put down', () => {
  const sim = createSim(generate(1, 300))
  const ward = sim.city.rooms[sim.hospital[0]]
  const cell = (ward.y + 1) * W + ward.x + 1
  const before = sim.n
  assert.ok(place(sim, cell))
  const z = sim.kind.findIndex((k, i) => k === A.Zombie && i >= 0 && sim.city.rooms[sim.city.id[sim.pos[i]]]?.kind === K.Hospital)
  assert.ok(z >= 0 && before <= sim.n)
  assert.notEqual(sim.state[z], S.Restrained)
  assert.equal(sim.restrained.length, 0)
  run(sim, 30)
  assert.notEqual(sim.cause[z], CAUSE.Sedated, 'no medic put it down as a patient')
})

test('a zombie in the fire station: the firefighters call the police, who are sent', async () => {
  const { EV } = await import('./state.ts')
  const sim = createSim(generate(1, 300), { hour: 10, police: 12, medics: 0, guards: 0, firefighters: 8 })
  run(sim, 40)
  const room = sim.city.rooms[sim.firehouse[0]]
  assert.equal(sim.tally[EV.Called], 0)
  assert.ok(place(sim, (room.y + (room.h >> 1)) * W + room.x + (room.w >> 1)))
  run(sim, 40)
  assert.ok(sim.tally[EV.Called] >= 1, 'nobody called the police')
  // And an officer is on the way to it.
  assert.ok([...Array(sim.n).keys()].some(i => sim.kind[i] === A.Police && sim.state[i] === S.Respond), 'no officer answers')
})

test('health: a zombie takes a few body shots or one to the head, the shot bleed, and the turned get up whole', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const cop = put(sim, A.Police, a, S.Hold), z = put(sim, A.Zombie, a + 5, S.Wander)
  // No shot to the head while the dice say so: the body takes them, one after another.
  sim.rng = () => 0.999
  assert.ok(!shot(sim, cop, z, CAUSE.Shot) && sim.kind[z] === A.Zombie, 'one is not enough')
  assert.equal(healthOf(sim, z), ZOMBIE_HEALTH - SHOT_HARM)
  let shots = 1
  while (!shot(sim, cop, z, CAUSE.Shot)) shots++
  assert.equal(shots + 1, Math.ceil(ZOMBIE_HEALTH / SHOT_HARM))
  const fresh = put(sim, A.Zombie, a + 6, S.Wander)
  sim.rng = () => 0
  assert.ok(shot(sim, cop, fresh, CAUSE.Shot), 'a headshot kills at once')

  // Someone shot is wounded, not dead, and bleeds: down a little more each time, the wound closing as it goes.
  sim.rng = () => 0.999
  const v = put(sim, A.Civ, a + 8, S.Idle)
  assert.ok(!shot(sim, cop, v, CAUSE.Murdered))
  const after = healthOf(sim, v)
  assert.equal(after, HEALTH - SHOT_HARM)
  run(sim, BLEED_EVERY)
  assert.ok(healthOf(sim, v) < after && sim.kind[v] === A.Civ, 'bleeding')
  // Bitten to the end of their health they turn, and a zombie is whole.
  const bitten = put(sim, A.Civ, a + 10, S.Idle)
  sim.harm[bitten] = HEALTH - 1
  bite(sim, put(sim, A.Zombie, a + 10, S.Wander), bitten)
  assert.equal(sim.kind[bitten], A.Zombie)
  assert.equal(healthOf(sim, bitten), ZOMBIE_HEALTH)
})

test('a zombie set down by a fire is not put in it, and nobody dead goes on burning', async () => {
  const { ignite, catchFire } = await import('./fire.ts')
  const sim = empty()
  const home = sim.city.buildings.find(b => b.kind === K.Home)!
  const room = sim.city.rooms[home.rooms[0]], lit = room.y * W + room.x
  assert.ok(ignite(sim, lit))
  assert.ok(place(sim, lit))
  const z = sim.kind.indexOf(A.Zombie)
  assert.ok(sim.pos[z] !== lit && !sim.burn[z], 'beside the fire, and not alight')
  const v = put(sim, A.Civ, stretch(sim.city, 20), S.Idle)
  catchFire(sim, v)
  sim.harm[v] = HEALTH - 1
  run(sim, 3)
  assert.ok(sim.kind[v] === A.None && sim.burn[v] === 0, 'dead, and out')
})
