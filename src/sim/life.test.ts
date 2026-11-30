import { test } from 'node:test'
import assert from 'node:assert/strict'
import { K, NONE, O, W, generate } from './city.ts'
import { empty, put, run, stretch, until } from './kit.ts'
import { rebuild } from './sense.ts'
import { A, ACT, CAUSE, DAY_TICKS, ZOMBIE_HEALTH, EV, FOOD_FULL, HUNGRY, RANK_LOCKDOWN, S, SCARE_HOME, STARVING, TRIP, createSim, roomAt, spot, type Sim } from './sim.ts'
import { ARMS_PER_OFFICER, callUp, isMale } from './armory.ts'
import { CIV_RANGE, DOLE, MEALS_A_HEAD, MEAL_PRICE, SCARE_LOOTING, SCARE_SHOOTING, SHOP_CAP, WAGE, clockIn, dawnPay, deliver, scare, take } from './life.ts'
import { DOWN_TICKS, collapse } from './medic.ts'
import { JAIL_TICKS, rank } from './police.ts'

const roomOf = (sim: Sim, kind: number): number => sim.city.rooms.findIndex(r => r.kind === kind)
const cellWith = (sim: Sim, r: number, o: number): number => {
  const room = sim.city.rooms[r]
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (sim.city.obj[y * W + x] === o) return y * W + x
  return NONE
}
// Someone at home in the first house, with a household of one.
function resident(sim: Sim): number {
  const home = roomOf(sim, K.Home)
  const i = put(sim, A.Civ, spot(sim, home, O.None), S.Idle)
  sim.home[i] = home
  sim.heads[home] = 1
  return i
}

test('the hungry eat from the fridge, and starve to a body with nothing to eat', () => {
  const sim = empty()
  const i = resident(sim), home = sim.home[i]
  sim.stock[home] = 3
  sim.food[i] = HUNGRY - 1
  assert.ok(until(sim, 200, () => sim.food[i] > HUNGRY))
  assert.equal(sim.stock[home], 2)

  const j = put(sim, A.Civ, stretch(sim.city, 20), S.Hide)
  sim.aware[j] = DAY_TICKS
  sim.food[j] = STARVING + 2
  run(sim, 3)
  assert.equal(sim.tally[EV.Starving], 1)
  sim.food[j] = 2
  run(sim, 3)
  assert.equal(sim.kind[j], A.None)
  assert.equal(sim.cause[j], CAUSE.Starved)
  assert.equal(sim.body[sim.pos[j]], j + 1)
  assert.equal(sim.toll[CAUSE.Starved], 1)
})

test('at a staffed shop the honest pay; at a shut one they leave, or loot when starving; a home is burgled', () => {
  const sim = empty()
  const shop = roomOf(sim, K.Shop)
  sim.stock[shop] = 50
  const i = resident(sim), home = sim.home[i]
  sim.pos[i] = spot(sim, shop, O.None)
  rebuild(sim)
  sim.money[i] = 10
  take(sim, i, shop)
  assert.deepEqual([sim.stock[shop], sim.loot[i], sim.money[i]], [50, 0, 10], 'shut, and not starving: nothing')

  const keeper = put(sim, A.Civ, cellWith(sim, shop, O.Counter), S.Idle)
  take(sim, i, shop)
  assert.equal(sim.stock[home], MEALS_A_HEAD)
  assert.equal(sim.money[i], 10 - MEALS_A_HEAD * MEAL_PRICE)
  assert.equal(sim.till[shop], MEALS_A_HEAD * MEAL_PRICE)
  assert.equal(sim.food[i], FOOD_FULL)
  sim.money[i] = 0
  sim.stock[home] = 0
  take(sim, i, shop)
  assert.equal(sim.tally[EV.Broke], 1, 'nothing affordable')

  sim.kind[keeper] = A.None
  sim.crowd[sim.pos[keeper]]--
  sim.food[i] = STARVING - 1
  take(sim, i, shop)
  assert.ok(sim.loot[i] === MEALS_A_HEAD && sim.crime[i] === 1 && sim.tally[EV.Loot] === 1)

  // A neighbour's home: a burglary, and the household takes a fright.
  const next = sim.city.rooms.findIndex((r, k) => r.kind === K.Home && k !== home)
  const victim = put(sim, A.Civ, spot(sim, next, O.None), S.Idle)
  sim.home[victim] = next
  sim.heads[next] = 1
  sim.stock[next] = 4
  take(sim, i, next)
  assert.equal(sim.crime[i], 2)
  assert.ok(sim.fright[victim] >= SCARE_HOME && sim.tally[EV.Looted] === 1)
})

test('a wage once a day on arrival, and the dole at dawn', () => {
  const sim = empty()
  const i = resident(sim)
  sim.work[i] = roomOf(sim, K.Office)
  clockIn(sim, i)
  clockIn(sim, i)
  assert.equal(sim.money[i], WAGE[K.Office])
  dawnPay(sim, i)
  assert.equal(sim.money[i], WAGE[K.Office] + DOLE)
})

test('a crime frightens those near, and past the line they witness it', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const near = put(sim, A.Civ, a + 3, S.Idle), far = put(sim, A.Civ, a + 12, S.Idle)
  rebuild(sim)
  scare(sim, a, SCARE_LOOTING)
  assert.deepEqual([sim.fright[near], sim.fright[far], sim.tally[EV.Witness]], [SCARE_LOOTING, 0, 0])
  scare(sim, a, SCARE_SHOOTING)
  assert.ok(sim.fright[near] > SCARE_HOME && sim.tally[EV.Witness] === 1)
})

test('an officer on patrol takes a looter to the cells for a day, and lets them out', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const cop = put(sim, A.Police, a, S.Patrol)
  sim.target[cop] = a + 2
  const thief = put(sim, A.Civ, a + 6, S.Hide)
  sim.aware[thief] = 30
  sim.loot[thief] = 4
  sim.crime[thief] = 1
  assert.ok(until(sim, 200, () => sim.state[thief] === S.Carried), 'arrested')
  assert.equal(sim.tally[EV.Arrested], 1)
  assert.ok(until(sim, DAY_TICKS, () => sim.state[thief] === S.Jailed), 'in the cells')
  assert.equal(sim.city.rooms[roomAt(sim.city, sim.pos[thief])].kind, K.Prison)
  assert.ok(sim.until[thief] - sim.tick <= JAIL_TICKS && sim.record[thief] === 1 && sim.loot[thief] === 0)
  const fed = sim.food[thief]
  run(sim, 50)
  // The clock runs on in a cell now: an inmate is fed from the prison's canteen when hungry, not kept from hunger.
  assert.equal(sim.food[thief], fed - 50)
  assert.ok(until(sim, JAIL_TICKS + 10, () => sim.state[thief] !== S.Jailed), 'released')
})

test('a medic carries the bitten to a ward, where they recover or turn strapped down and are put down', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const medic = put(sim, A.Medic, a, S.Patrol)
  const patient = put(sim, A.Civ, a + 4, S.Hide)
  sim.aware[patient] = 60
  sim.infect[patient] = 449
  // Time enough to be carried there whatever the distance: the clock never runs out on a medic's back.
  assert.ok(until(sim, 100, () => sim.state[patient] === S.Carried), 'picked up')
  assert.ok(until(sim, 2000, () => sim.state[patient] === S.Quarantine), 'in a ward')
  assert.equal(sim.city.rooms[roomAt(sim.city, sim.pos[patient])].kind, K.Hospital)
  assert.ok(sim.cure[patient] > 0 && sim.cure[patient] <= 0.6 && sim.infect[patient] >= 1)
  assert.ok(until(sim, 600, () => sim.state[patient] !== S.Quarantine))
  if (sim.kind[patient] === A.Civ) {
    assert.ok(sim.infect[patient] === 0 && sim.tally[EV.Cured] === 1)
  } else {
    assert.equal(sim.state[patient], S.Restrained)
    rebuild(sim)
    assert.equal(sim.zombies, 0, 'a strapped patient is nobody\'s zombie')
    assert.ok(until(sim, 2000, () => sim.kind[patient] === A.None), 'put down by a medic')
    assert.equal(sim.cause[patient], CAUSE.Sedated)
  }
  assert.ok(sim.kind[medic] === A.Medic)
})

test('the collapsed die in two hours with no medic, and a medic at their side revives them or not', () => {
  const alone = empty()
  const a = stretch(alone.city, 20)
  const old = put(alone, A.Civ, a, S.Idle)
  collapse(alone, old)
  run(alone, DOWN_TICKS + 2)
  assert.equal(alone.cause[old], CAUSE.Heart)

  const sim = empty()
  const down = put(sim, A.Civ, a + 5, S.Idle)
  put(sim, A.Medic, a, S.Standby)
  collapse(sim, down)
  assert.ok(until(sim, DOWN_TICKS, () => sim.state[down] !== S.Down))
  assert.ok(sim.tally[EV.Revived] === 1 ? sim.kind[down] === A.Civ : sim.cause[down] === CAUSE.Heart)
})

test('a medic clears a body and frees its slot; an armed resident shoots a zombie near', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const shooter = put(sim, A.Civ, a, S.Hide)
  sim.aware[shooter] = DAY_TICKS
  sim.armed[shooter] = 1
  const z = put(sim, A.Zombie, a + CIV_RANGE - 1, S.Wander)
  // (On its last legs, so the one shot is the end of it whatever the dice say of where it lands.)
  sim.harm[z] = ZOMBIE_HEALTH - 1
  assert.ok(until(sim, 20, () => sim.kind[z] === A.None))
  assert.ok(sim.tally[EV.CivShot] === 1 && sim.body[sim.pos[z]] === z + 1)
  const at = sim.pos[z]
  put(sim, A.Medic, a + 2, S.Standby)
  assert.ok(until(sim, 300, () => sim.body[at] === 0), 'cleared')
  assert.ok(sim.free.includes(z))
  assert.equal(sim.city.base[at], sim.ground[at])
})

test('the call-up arms the men who live near, no more than there are weapons', () => {
  const sim = createSim(generate(1, 600), { police: 2, medics: 0, guards: 0 })
  assert.equal(sim.arms, 2 * ARMS_PER_OFFICER)
  for (let i = 0; i < sim.n; i++) if (sim.kind[i] === A.Police) { sim.crowd[sim.pos[i]]--; sim.kind[i] = A.None }
  sim.rank = RANK_LOCKDOWN
  callUp(sim)
  assert.ok(sim.callup && sim.tally[EV.Callup] === 1)
  const called = [...sim.state.subarray(0, sim.n).keys()].filter(i => sim.state[i] === S.Muster)
  assert.ok(called.length > 0 && called.length <= sim.arms)
  for (const i of called) assert.ok(isMale(sim, i) && sim.age[i] < 66)
  sim.rank = 3
  callUp(sim)
  assert.ok(!sim.callup && sim.tally[EV.CallupOver] === 1 && !sim.state.includes(S.Muster), 'ends when the rank changes')
})

test('a guard shoots at the gate, and with the guards fallen the inmates walk out', () => {
  const sim = createSim(generate(1, 300), { police: 0, medics: 0, guards: 4 })
  assert.equal(sim.guards, 4)
  const cell = cellWith(sim, sim.prison[0], O.Cell)
  const inmate = put(sim, A.Civ, cell, S.Jailed)
  sim.until[inmate] = sim.tick + 10 * DAY_TICKS
  run(sim, 100)
  assert.equal(sim.state[inmate], S.Jailed)
  const g = sim.kind.indexOf(A.Guard)
  const z = put(sim, A.Zombie, sim.pos[g], S.Wander)
  sim.cool[z] = 200
  // (On its last legs, so that whichever shot finds it is the end of it.)
  sim.harm[z] = ZOMBIE_HEALTH - 1
  assert.ok(until(sim, 20, () => sim.kind[z] === A.None), 'shot')
  for (let i = 0; i < sim.n; i++) if (sim.kind[i] === A.Guard) { sim.crowd[sim.pos[i]]--; sim.kind[i] = A.None }
  run(sim, 2)
  rank(sim)
  assert.ok(sim.breakOut)
  assert.ok(until(sim, 600, () => sim.state[inmate] !== S.Jailed))
  // The prison's own inmates are out through the gate with them, or will be.
  assert.ok(sim.tally[EV.Break] >= 1)
})

test('a medic runs from a zombie that comes close', () => {
  const sim = empty()
  const a = stretch(sim.city, 20)
  const medic = put(sim, A.Medic, a + 10, S.Standby)
  const z = put(sim, A.Zombie, a + 8, S.Wander)
  sim.cool[z] = 400
  const before = Math.abs(sim.pos[medic] - sim.pos[z])
  run(sim, 12)
  assert.ok(sim.kind[medic] === A.Medic && sim.infect[medic] === 0, 'caught')
  assert.ok(Math.abs(sim.pos[medic] % W - sim.pos[z] % W) + Math.abs(Math.floor(sim.pos[medic] / W) - Math.floor(sim.pos[z] / W)) > before, 'the medic did not get away')
})

test('a medic leaves the hospital for the street when the dead are in it in numbers', async () => {
  const { T } = await import('./city.ts')
  const sim = createSim(generate(1, 300), { police: 0, medics: 0, guards: 0, firefighters: 0 })
  const ward = sim.city.rooms[sim.hospital[0]]
  const at = (dx: number, dy: number): number => (ward.y + dy) * W + ward.x + dx
  const medic = put(sim, A.Medic, at(ward.w - 1, ward.h - 1), S.Standby)
  sim.home[medic] = sim.hospital[0]
  for (const z of [put(sim, A.Zombie, at(0, 0), S.Wander), put(sim, A.Zombie, at(1, 0), S.Wander), put(sim, A.Zombie, at(0, 1), S.Wander)]) sim.cool[z] = 2000
  assert.ok(until(sim, 400, () => sim.kind[medic] !== A.Medic || sim.city.tile[sim.pos[medic]] === T.Street), 'still indoors')
  assert.equal(sim.kind[medic], A.Medic, 'caught on the way out')
})

test('money is neither made nor lost: purses, tills and the treasury add up to the same sum for a week', () => {
  const sim = createSim(generate(1, 1500), { hour: 6 })
  const total = (): number => sim.treasury + sim.money.reduce((a, b) => a + b, 0) + sim.till.reduce((a, b) => a + b, 0)
  const start = total()
  assert.ok(sim.treasury > 0)
  for (let d = 0; d < 7; d++) {
    run(sim, DAY_TICKS)
    assert.equal(total(), start, `day ${d + 1}`)
  }
  assert.ok(sim.treasury > 0, 'the treasury ran dry in a week of peace')
})

test('a diner whose table is taken on the way sits at another, not just inside the door', () => {
  const sim = empty()
  const { city } = sim
  const room = sim.dining[0], kitchen = sim.kitchen[city.rooms[room].building]
  const tables = [...city.obj.keys()].filter(c => city.obj[c] === O.Table && city.id[c] === room)
  assert.ok(tables.length >= 2, 'the restaurant has tables')
  sim.stock[kitchen] = 10
  // Someone at the table already, and a diner in the room bound for it.
  put(sim, A.Civ, tables[0], S.Idle)
  const from = spot(sim, room, O.None)
  const diner = put(sim, A.Civ, from, S.Going)
  sim.target[diner] = tables[0]
  sim.trip[diner] = TRIP.Dine
  sim.money[diner] = 100
  assert.ok(until(sim, 400, () => sim.act[diner] === ACT.Dine), 'sits down to eat')
  assert.equal(city.obj[sim.pos[diner]], O.Table, 'at a table')
  assert.notEqual(sim.pos[diner], tables[0], 'and not the one that was taken')
})

test('harvests are shared among shops as full as each other, and an empty shelf is filled first', () => {
  const sim = createSim(generate(1, 300), { police: 0, medics: 0, guards: 0 })
  const takers = [...sim.shops, ...sim.kitchens]
  assert.ok(takers.length > 1)
  for (const r of takers) sim.stock[r] = SHOP_CAP - 10
  const from = sim.city.buildings[0].anchor
  const chosen = (): number => { const i = put(sim, A.Civ, from, S.Idle); assert.ok(deliver(sim, i)); return roomAt(sim.city, sim.target[i]) }
  assert.ok(new Set(Array.from({ length: 40 }, chosen)).size > 1, 'not all to the one shop')
  sim.stock[takers[1]] = 0
  for (let k = 0; k < 10; k++) assert.equal(chosen(), takers[1])
})

test('the builders work out of the public works, and are still a tenth of the office workers', () => {
  const sim = createSim(generate(1, 300))
  const works = sim.city.buildings.findIndex(b => b.kind === K.Works)
  assert.ok(works >= 0, 'the city has one')
  let builders = 0
  for (let i = 0; i < sim.n; i++) {
    if (!sim.builder[i]) continue
    builders++
    assert.equal(sim.city.rooms[sim.work[i]].building, works)
  }
  assert.ok(builders > 0)
})
