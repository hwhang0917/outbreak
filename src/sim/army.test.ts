import { test } from 'node:test'
import assert from 'node:assert/strict'
import { T, W } from './city.ts'
import { empty, put, run, until } from './kit.ts'
import { rebuild } from './sense.ts'
import { A, CAUSE, DAY_TICKS, EV, S } from './sim.ts'
import { CONVOY_GAP, GRACE, SQUAD, TRUCK_TICKS, dispatchArmy, entries } from './army.ts'

// Somebody alive and out of the way, in a cell for the week: an empty city is sterile at once.
function inmate(sim: ReturnType<typeof empty>): number {
  const room = sim.city.rooms[sim.prison[0]]
  const i = put(sim, A.Civ, room.y * W + room.x, S.Jailed)
  sim.until[i] = sim.tick + 7 * DAY_TICKS
  return i
}
const soldiers = (sim: ReturnType<typeof empty>): number[] => [...sim.kind.subarray(0, sim.n).keys()].filter(i => sim.kind[i] === A.Soldier)

test('the dispatch lands its squads where the vehicles stop, and only once', () => {
  const sim = empty()
  for (const g of entries()) assert.equal(sim.city.tile[g], T.Street)
  inmate(sim)
  assert.ok(dispatchArmy(sim, 4))
  assert.ok(!dispatchArmy(sim, 4))
  assert.equal(sim.tally[EV.Dispatch], 1)
  run(sim, 3 * CONVOY_GAP + TRUCK_TICKS + 20)
  rebuild(sim)
  assert.equal(sim.army, 2)
  assert.equal(sim.soldiers, 4 * SQUAD)
  assert.equal(sim.alive, 1, 'a soldier is no resident')
  assert.equal(soldiers(sim).filter(i => sim.state[i] === S.Hold).length, 4, 'two sentries a truck')
})

test('a soldier shoots zombies through the grace, then a person: executed, and the trust is gone', () => {
  const sim = empty()
  inmate(sim)
  dispatchArmy(sim, 1)
  run(sim, TRUCK_TICKS + 20)
  const s = soldiers(sim)[0], at = sim.pos[s]
  const z = put(sim, A.Zombie, at + 3, S.Wander)
  sim.cool[z] = 200
  const person = put(sim, A.Civ, at + 6, S.Hide)
  sim.aware[person] = 2 * GRACE
  assert.ok(until(sim, 40, () => sim.kind[z] === A.None), 'the zombie is shot')
  assert.equal(sim.cause[z], CAUSE.Shot)
  run(sim, 100)
  assert.ok(sim.kind[person] === A.Civ && sim.trust, 'no shot at a person in the grace')
  assert.ok(until(sim, GRACE + 60, () => sim.kind[person] === A.None), 'then they are')
  assert.equal(sim.cause[person], CAUSE.Executed)
  assert.ok(!sim.trust && sim.tally[EV.Executed] === 1 && sim.tally[EV.Fired] === 1)
})

test('nothing alive but the army is a sterile zone; no soldier left is a lost one', () => {
  const sim = empty()
  dispatchArmy(sim, 2)
  assert.ok(until(sim, 2000, () => sim.army === 3), 'sterilised')
  assert.equal(sim.tally[EV.Sterile], 1)
  assert.ok(until(sim, 3000, () => soldiers(sim).length === 0), 'and the squads leave')

  const lost = empty()
  inmate(lost)
  dispatchArmy(lost, 1)
  run(lost, TRUCK_TICKS + 20)
  for (const i of soldiers(lost)) { lost.crowd[lost.pos[i]]--; lost.kind[i] = A.None }
  run(lost, 20)
  assert.equal(lost.army, 4)
  assert.equal(lost.tally[EV.ArmyLost], 1)
})
