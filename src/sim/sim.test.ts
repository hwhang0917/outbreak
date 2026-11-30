import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FAMILY_MAX, K, NONE, T, generate } from './city.ts'
import { A, DAY_TICKS, OLD_AGE, POLL, S, START_HOUR, TICKS_PER_HOUR, createSim, hourOf, lightLevel, step, type Sim } from './sim.ts'

const roomAt = (sim: Sim, i: number): number => {
  const { tile, id } = sim.city, c = sim.pos[i]
  return tile[c] === T.Floor || tile[c] === T.Field ? id[c] : NONE
}
const runTo = (sim: Sim, hour: number): void => {
  do step(sim); while (sim.tick % DAY_TICKS !== hour * TICKS_PER_HOUR)
}

test('the people are housed by the spec: grown, a family a home, the old in the care home', () => {
  for (const [seed, ask] of [[1, 10000], [7, 10000], [1, 500]]) {
    const city = generate(seed, ask)
    const sim = createSim(city, { police: 0, medics: 0, guards: 0, firefighters: 0 })
    assert.ok(sim.n > 0 && sim.n <= ask, `${sim.n} housed of ${ask} on seed ${seed}`)
    const family = new Map<number, number>()
    for (let i = 0; i < sim.n; i++) {
      const home = city.rooms[sim.home[i]]
      assert.ok(sim.age[i] >= 18)
      // But for the few the prison opens with, who are in its cells.
      if (!sim.menace[i]) assert.equal(roomAt(sim, i), sim.home[i], 'the day opens at home')
      if (home.kind === K.Senior) {
        assert.ok(sim.age[i] >= OLD_AGE[0] && sim.work[i] === NONE)
        continue
      }
      assert.equal(home.kind, K.Home)
      family.set(sim.home[i], (family.get(sim.home[i]) ?? 0) + 1)
      if (sim.work[i] !== NONE) assert.ok(sim.wake[i] < sim.back[i])
    }
    for (const size of family.values()) assert.ok(size <= FAMILY_MAX)
    if (ask === 500) assert.equal(sim.n, 500, 'a small city houses all who were asked for')
  }
})

test('the same seed lives the same morning', () => {
  const a = createSim(generate(3)), b = createSim(generate(3))
  for (let k = 0; k < 2 * TICKS_PER_HOUR; k++) { step(a); step(b) }
  assert.deepEqual(a.pos, b.pos)
})

test('a quiet day: to work in the morning, home at night, through doors that shut behind them', () => {
  const city = generate(1)
  const sim = createSim(city)
  assert.equal(hourOf(sim.tick), START_HOUR)
  const shutBehind = (): void => {
    for (let c = 0; c < city.tile.length; c++) if (city.tile[c] === T.DoorOpen) assert.ok(sim.crowd[c] > 0, 'an open door with nobody in it')
  }

  runTo(sim, 13)
  let due = 0, there = 0
  for (let i = 0; i < sim.n; i++) {
    // All but those out on a trip, or late back from one and on the way.
    if (sim.work[i] === NONE || sim.until[i] > sim.tick || sim.state[i] === S.Going) continue
    due++
    if (roomAt(sim, i) === sim.work[i]) there++
  }
  // (A handful are away for a reason of their own: a fright, or the walk back from one.)
  assert.ok(due > 1000 && there >= 0.99 * due, `${there} of ${due} at work at one o'clock`)
  shutBehind()

  runTo(sim, 3)
  let home = 0, abroad = 0
  for (let i = 0; i < sim.n; i++) {
    if (sim.kind[i] !== A.Civ) continue
    if (roomAt(sim, i) === sim.home[i]) home++
    // Only a late shopper is out at three: a stay at the shops can run twelve hours.
    // (or one whose stay has just run out, before their next poll).
    // Nor is someone standing in the street watching a fire, which a quiet night may have.
    // (A shopper who has this moment come to the shelves has no stay set till their next poll: they are in a shop, then.)
    else if (sim.state[i] === S.Idle && sim.aware[i] === 0) { assert.ok(sim.until[i] + POLL > sim.tick || city.rooms[roomAt(sim, i)]?.kind === K.Shop); abroad++ }
  }
  // (The tired walk slower, so a few are still on the way at three, besides the late shoppers.)
  assert.ok(home > 0.93 * sim.n, `${home} of ${sim.n} home at three in the morning`)
  assert.ok(abroad > 0, 'somebody went out')
  shutBehind()
  const living = sim.kind.subarray(0, sim.n).filter(k => k !== A.None).length
  assert.equal(sim.crowd.reduce((sum, k) => sum + k, 0), living, 'everybody living stands on one cell')
})

test('the light by the hour', () => {
  assert.deepEqual([12, 6.5, 20, 22, 23, 3, 5.9, 7].map(lightLevel), [0, 1, 1, 2, 3, 3, 3, 0])
})

test('the services work in shifts: half off duty at their lodgings in a quiet city, everyone back in an emergency', async () => {
  const { seedOutbreak } = await import('./zombie.ts')
  const { S: State } = await import('./state.ts')
  const sim = createSim(generate(1, 2000), { hour: 9, police: 20, medics: 10, guards: 6, firefighters: 10 })
  const services = (): number[] => [...Array(sim.n).keys()].filter(i => [A.Police, A.Medic, A.Guard, A.Fire].includes(sim.kind[i] as 1))
  const off = (): number => services().filter(i => sim.state[i] === State.Off).length
  for (let t = 0; t < 600; t++) step(sim)
  const total = services().length
  assert.equal(total, 46)
  assert.ok(off() >= total * 0.3 && off() <= total * 0.6, `${off()} of ${total} off duty by day`)
  // Those off duty went home: to a room that is somebody's home, not their station.
  const home = services().find(i => sim.state[i] === State.Off && sim.pos[i] === sim.target[i])
  assert.ok(home !== undefined && sim.city.rooms[sim.city.id[sim.pos[home]]].kind === K.Home)
  seedOutbreak(sim, 3)
  for (let t = 0; t < 120; t++) step(sim)
  assert.equal(off(), 0, 'all hands in an outbreak')
})

test('the prison opens with inmates in its cells, and the dangerous try the gate in an outbreak', async () => {
  const { jailed } = await import('./police.ts')
  const { EV, RANK_LINES } = await import('./state.ts')
  const { O } = await import('./city.ts')
  const sim = createSim(generate(1, 2000))
  const inmates = [...Array(sim.n).keys()].filter(i => sim.menace[i] > 0)
  assert.ok(inmates.length >= 3, `${inmates.length} inmates`)
  for (const i of inmates) {
    assert.equal(sim.state[i], S.Jailed)
    assert.equal(sim.city.obj[sim.pos[i]], O.Cell)
    assert.ok(sim.menace[i] <= 3 && sim.until[i] > sim.tick)
  }
  // In peace nobody tries it, however long they are given.
  const worst = inmates.reduce((a, b) => sim.menace[b] > sim.menace[a] ? b : a)
  // Stepped a poll at a time, on the ticks that are this inmate's to be polled on.
  const first = (POLL - worst % POLL) % POLL
  sim.tick = first
  for (let k = 0; k < 400; k++) { sim.tick += POLL; jailed(sim, worst) }
  assert.equal(sim.state[worst], S.Jailed)
  // With an outbreak on and the police drawing lines, they do.
  sim.tick = first
  sim.outbreak = true
  sim.rank = RANK_LINES
  sim.menace[worst] = 3
  for (let k = 0; k < 400 && sim.state[worst] === S.Jailed; k++) { sim.tick += POLL; jailed(sim, worst) }
  assert.equal(sim.state[worst], S.Idle)
  assert.equal(sim.tally[EV.Break], 1)
})

test('the services and the inmates get hungry and are fed from their canteens, filled each dawn', async () => {
  const { HUNGRY, FOOD_FULL } = await import('./state.ts')
  const { O } = await import('./city.ts')
  const sim = createSim(generate(1, 2000), { hour: 9, police: 20, medics: 10, guards: 6, firefighters: 10 })
  const fed = [...Array(sim.n).keys()].filter(i => [A.Police, A.Medic, A.Guard, A.Fire].includes(sim.kind[i] as 1) || sim.menace[i] > 0)
  assert.ok(fed.every(i => sim.food[i] > 0), 'everyone starts with a clock running')
  // Every one of the four has a canteen with meals in it.
  for (const kind of [K.Station, K.Hospital, K.Prison, K.FireStation]) {
    const fridge = sim.city.obj.findIndex((o, c) => o === O.Fridge && sim.city.tile[c] === T.Floor && sim.city.rooms[sim.city.id[c]].kind === kind)
    assert.ok(fridge >= 0 && sim.stock[sim.city.id[fridge]] > 0, `no stocked canteen in kind ${kind}`)
  }
  // Four days on: nobody has starved, and everyone has eaten at least once.
  for (let t = 0; t < 4 * DAY_TICKS; t++) step(sim)
  const alive = fed.filter(i => sim.kind[i] !== A.None)
  assert.equal(alive.length, fed.length, 'nobody starved')
  assert.ok(alive.every(i => sim.food[i] > FOOD_FULL - 4 * DAY_TICKS), 'everyone ate')
  assert.ok(alive.filter(i => sim.food[i] < HUNGRY).length < alive.length / 4, 'few are hungry at any time')
})

test('a small call draws a few onlookers, each to a place with a view of it, and they leave when it turns dangerous', async () => {
  const { call, spectate, GAWK_FEW } = await import('./police.ts')
  const { ray, rebuild } = await import('./sense.ts')
  const { ACT, RANK_LINES, TRIP } = await import('./state.ts')
  const sim = createSim(generate(1, 3000), { hour: 13 })
  for (let t = 0; t < 300; t++) step(sim)
  rebuild(sim)
  // Called from the busiest street cell there is, so there are plenty near to be curious.
  let cell = NONE, most = 0
  for (let i = 0; i < sim.n; i++) {
    const c = sim.pos[i]
    if (sim.city.tile[c] === T.Street && sim.crowd[c] >= most) { most = sim.crowd[c]; cell = c }
  }
  call(sim, cell)
  const came = [...Array(sim.n).keys()].filter(i => sim.trip[i] === TRIP.Gawk)
  assert.ok(came.length <= GAWK_FEW, `${came.length} came to a small thing`)
  for (const i of came) assert.ok(ray(sim, sim.target[i], cell, false), 'an onlooker was sent where it cannot be seen')
  // Someone looking on, and the police start drawing lines: off home.
  const i = came[0] ?? sim.kind.indexOf(A.Civ)
  sim.act[i] = ACT.Watch
  sim.zpos[i] = cell
  assert.equal(spectate(sim, i), false, 'nothing to run from yet')
  sim.rank = RANK_LINES
  assert.equal(spectate(sim, i), true)
  assert.equal(sim.act[i], ACT.None)
})
