// Not in the spec: the services work in shifts. Half of the police, the medics, the guards and the brigade are
// on by day and half by night; off duty they are at their lodgings in their own clothes, out to a park or a café
// now and then, and asleep there at night. In an emergency everyone is on duty. Through a quiet night those
// standing by take it in turns to lie down on the beds in their own building.

import { K, NONE, O, W, isBunk } from './city.ts'
import { advance, spot } from './sim.ts'
import { A, BLOCKED_REPLAN, POLL, RANK_STATION_EMPTIES, S, hourOf, type Sim } from './state.ts'

// The day shift's hours; the night shift has the rest.
export const DAY_SHIFT = [6, 18] as const
// Off duty by day: how long a stay at home or an outing lasts, and how often it is an outing.
export const LEISURE_TICKS = 400
export const OUTING_P = 0.35
// On a quiet night one in so many of those standing by lies down, and the turn passes on every so many hours.
export const REST_ONE_IN = 3
export const REST_HOURS = 2
const SERVICES = new Set<number>([A.Police, A.Medic, A.Guard, A.Fire])

// All hands: an outbreak, a danger rank that empties the station, the army in the city, or for the brigade a fire.
export const emergency = (sim: Sim, kind: number): boolean =>
  sim.outbreak || sim.rank >= RANK_STATION_EMPTIES || sim.army > 0 || (kind === A.Fire && (sim.blaze.length > 0 || sim.alarms.length > 0))

// Whose shift it is: by the slot in pairs, so those standing by and those on patrol are split between the two.
export function onShift(sim: Sim, i: number): boolean {
  const hour = hourOf(sim.tick), day = hour >= DAY_SHIFT[0] && hour < DAY_SHIFT[1]
  return ((i >> 1) & 1) === 0 ? day : !day
}
const due = (sim: Sim, i: number): boolean => emergency(sim, sim.kind[i]) || onShift(sim, i)
const resting = (sim: Sim, i: number): boolean => sim.night && (i + Math.floor(hourOf(sim.tick) / REST_HOURS)) % REST_ONE_IN === 0

// A home with a bed to spare for each of the services' people, to live at off duty.
export function lodge(sim: Sim): void {
  const { rooms, obj } = sim.city
  const spare: number[] = []
  const living = new Int32Array(rooms.length)
  for (let i = 0; i < sim.n; i++) if (sim.kind[i] === A.Civ && sim.home[i] !== NONE) living[sim.home[i]]++
  rooms.forEach((room, r) => {
    if (room.kind !== K.Home) return
    let beds = 0
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (obj[y * W + x] === O.Bed) beds++
    if (isBunk(sim.city, r)) beds *= 2
    for (let k = living[r]; k < beds; k++) spare.push(r)
  })
  if (!spare.length) return
  let next = 0
  for (let i = 0; i < sim.n; i++) if (SERVICES.has(sim.kind[i])) sim.lodge[i] = spare[next++ % spare.length]
}

// Back on duty: to one's place in one's own building.
function report(sim: Sim, i: number): void {
  const kind = sim.kind[i]
  sim.stuck[i] = 0
  sim.until[i] = 0
  if (sim.home[i] === NONE) { sim.state[i] = S.Standby; return }
  // The police, the medics and the brigade walk back as they do from any call; a guard just makes for the prison.
  sim.state[i] = kind === A.Guard ? S.Standby : S.Going
  sim.target[i] = spot(sim, sim.home[i], kind === A.Police || kind === A.Fire ? O.Desk : O.None)
}

// A bed nobody lies on in one's own building (for a medic, a ward bed will do), or NONE.
function restBed(sim: Sim, i: number): number {
  const { rooms, buildings, obj } = sim.city
  if (sim.home[i] === NONE) return NONE
  for (const r of buildings[rooms[sim.home[i]].building].rooms) {
    const room = rooms[r]
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      const c = y * W + x
      if ((obj[c] === O.Bed || (obj[c] === O.Ward && sim.kind[i] === A.Medic)) && sim.crowd[c] === 0) return c
    }
  }
  return NONE
}

// Off duty: home to bed at night; by day at home, or out to a park, a café or a shop for a while.
function leisure(sim: Sim, i: number): void {
  const c = sim.pos[i], home = sim.lodge[i]
  if (c !== sim.target[i] && sim.stuck[i] < BLOCKED_REPLAN) { if ((sim.tick + i) % 2 === 0) advance(sim, i); return }
  sim.stuck[i] = 0
  if ((sim.tick + i) % POLL) return
  if (sim.night) {
    if (sim.city.obj[c] === O.Bed && sim.city.id[c] === home) return
    sim.target[i] = spot(sim, home, O.Bed)
    return
  }
  if (sim.tick < sim.until[i]) return
  sim.until[i] = sim.tick + LEISURE_TICKS
  const places = sim.rng() < OUTING_P ? [...sim.parks, ...sim.cafes, ...sim.shops] : []
  sim.target[i] = places.length ? spot(sim, places[Math.floor(sim.rng() * places.length)], O.None) : spot(sim, home, O.Sofa)
}

// The rota, before anything else a member of the services does in a tick. True when the tick was spent off duty
// or lying down, and there is no more to do.
export function rota(sim: Sim, i: number): boolean {
  const state = sim.state[i], kind = sim.kind[i]
  if (state === S.Off || state === S.Rest) {
    // Bitten, or needed: up and back to work.
    if (sim.infect[i] > 0 || (state === S.Off ? due(sim, i) : emergency(sim, kind) || !resting(sim, i) || !onShift(sim, i))) { report(sim, i); return false }
    if (state === S.Off) leisure(sim, i)
    else if (sim.pos[i] !== sim.target[i] && sim.stuck[i] < BLOCKED_REPLAN && (sim.tick + i) % 2 === 0) advance(sim, i)
    return true
  }
  if ((sim.tick + i) % POLL || sim.infect[i] > 0 || sim.carry[i]) return false
  // Only from standing by, or a patrol that is over: nobody walks off in the middle of a job.
  const idle = state === S.Standby || kind === A.Guard || (state === S.Patrol && sim.tick >= sim.until[i])
  if (!idle) return false
  if (!due(sim, i) && sim.lodge[i] !== NONE) {
    sim.state[i] = S.Off
    sim.stuck[i] = sim.until[i] = 0
    sim.target[i] = spot(sim, sim.lodge[i], sim.night ? O.Bed : O.Sofa)
    return true
  }
  if (state !== S.Patrol && !emergency(sim, kind) && resting(sim, i)) {
    const bed = restBed(sim, i)
    if (bed === NONE) return false
    sim.state[i] = S.Rest
    sim.stuck[i] = 0
    sim.target[i] = bed
    return true
  }
  return false
}
