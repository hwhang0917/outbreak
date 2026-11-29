// Not in the spec: the services work in shifts. Half of the police, the medics, the guards and the brigade are
// on by day and half by night; off duty they are at their lodgings in their own clothes, out to a park or a café
// now and then, and asleep there at night. In an emergency everyone is on duty. Through a quiet night those
// standing by take it in turns to lie down on the beds in their own building.

import { K, NONE, O, T, W, isBunk } from './city.ts'
import { ablaze } from './fire.ts'
import { advance, die, paced, spot } from './sim.ts'
import { A, BLOCKED_REPLAN, CAUSE, DAY_TICKS, FOOD_FULL, HUNGRY, POLL, RANK_OVERRUN, RANK_STATION_EMPTIES, S, apart, hourOf, type Sim } from './state.ts'

// The day shift's hours; the night shift has the rest.
export const DAY_SHIFT = [6, 18] as const
// Off duty by day: how long a stay at home or an outing lasts, and how often it is an outing.
export const LEISURE_TICKS = 400
export const OUTING_P = 0.35
// On a quiet night one in so many of those standing by lies down, and the turn passes on every so many hours.
export const REST_ONE_IN = 3
export const REST_HOURS = 2
const SERVICES = new Set<number>([A.Police, A.Medic, A.Guard, A.Fire])
// The canteens: the fridge in each of the services' buildings feeds everyone based there, and the prison's its inmates
// as well. The city fills it each dawn with so many meals a head, up to so many days' worth, for as long as it can deliver.
// Lodgers with no bed to spare for them are spread over the homes this far apart in the list.
const LODGE_STRIDE = 7
export const CANTEEN_MEALS = 1.5
// How long one who has left a burning building waits in the street before going back to work.
export const EVACUATE_TICKS = 300
export const CANTEEN_DAYS = 3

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

// The fridge of the building room r is in, or NONE.
function canteen(sim: Sim, r: number): number {
  const { rooms, buildings, obj } = sim.city
  if (r === NONE) return NONE
  const b = rooms[r].building
  if (!fridges.has(sim)) fridges.set(sim, new Map())
  const known = fridges.get(sim)!
  if (!known.has(b)) {
    let found = NONE
    for (const q of buildings[b].rooms) {
      const room = rooms[q]
      for (let y = room.y; y < room.y + room.h && found === NONE; y++) for (let x = room.x; x < room.x + room.w; x++) if (obj[y * W + x] === O.Fridge || sim.broken[y * W + x] === O.Fridge) { found = y * W + x; break }
    }
    known.set(b, found)
  }
  const fridge = known.get(b)!
  // Smashed since: no canteen till it is mended.
  return fridge !== NONE && obj[fridge] === O.Fridge ? fridge : NONE
}
const fridges = new WeakMap<Sim, Map<number, number>>()

// Dawn: the canteens are filled for everyone they feed, unless the city is past delivering anything.
export function supply(sim: Sim): void {
  if (sim.ruin || sim.rank >= RANK_OVERRUN) return
  const heads = new Map<number, number>()
  for (let i = 0; i < sim.n; i++) {
    const fed = SERVICES.has(sim.kind[i]) ? canteen(sim, sim.home[i]) : sim.kind[i] === A.Civ && sim.state[i] === S.Jailed ? canteen(sim, sim.city.id[sim.pos[i]]) : NONE
    if (fed !== NONE) heads.set(fed, (heads.get(fed) ?? 0) + 1)
  }
  for (const [fridge, count] of heads) {
    const room = sim.city.id[fridge]
    sim.heads[room] = count
    sim.stock[room] = Math.min(Math.ceil(count * CANTEEN_MEALS * CANTEEN_DAYS), sim.stock[room] + Math.ceil(count * CANTEEN_MEALS))
  }
}

// An inmate's meal: brought to the cell from the prison's canteen when they are hungry, while it has any.
// False when they have starved.
export function feedInmate(sim: Sim, i: number): boolean {
  if (sim.food[i] <= 0) return true
  if (--sim.food[i] === 0) { die(sim, i, CAUSE.Starved); return false }
  if (sim.food[i] >= HUNGRY || (sim.tick + i) % POLL) return true
  const fridge = canteen(sim, sim.city.id[sim.pos[i]])
  if (fridge === NONE || sim.stock[sim.city.id[fridge]] <= 0) return true
  sim.stock[sim.city.id[fridge]]--
  sim.food[i] = FOOD_FULL
  return true
}

// A home with a bed to spare for each of the services' people, to live at off duty; and a full stomach to begin on.
export function lodge(sim: Sim): void {
  const { rooms, obj } = sim.city
  for (let i = 0; i < sim.n; i++) if (SERVICES.has(sim.kind[i])) sim.food[i] = FOOD_FULL
  supply(sim)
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
  // In a city with every bed taken they lodge where they can, a home apiece, and sleep on what floor there is.
  const homes: number[] = []
  rooms.forEach((room, r) => { if (room.kind === K.Home) homes.push(r) })
  if (!homes.length) return
  let next = 0
  for (let i = 0; i < sim.n; i++) {
    if (!SERVICES.has(sim.kind[i])) continue
    sim.lodge[i] = next < spare.length ? spare[next] : homes[(next * LODGE_STRIDE) % homes.length]
    next++
  }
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
  if (c !== sim.target[i] && sim.stuck[i] < BLOCKED_REPLAN) { if (paced(sim, i)) advance(sim, i); return }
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
  // Hunger, for those in the canteen's keeping (a clock at nought is one who is not).
  if (sim.food[i] > 0 && --sim.food[i] === 0) { die(sim, i, CAUSE.Starved); return true }
  // Asleep, at table or at home in a building that has caught fire: out to its gate in the street, and on duty.
  if ((state === S.Off || state === S.Rest || state === S.Mess) && sim.blaze.length) {
    const c = sim.pos[i]
    if (sim.city.tile[c] === T.Floor && ablaze(sim, sim.city.id[c])) {
      sim.state[i] = S.Patrol
      sim.stuck[i] = 0
      sim.target[i] = sim.city.buildings[sim.city.rooms[sim.city.id[c]].building].gates[0] ?? c
      sim.until[i] = sim.tick + EVACUATE_TICKS
      return false
    }
  }
  if (state === S.Mess) {
    const fridge = canteen(sim, sim.home[i]), room = fridge === NONE ? NONE : sim.city.id[fridge]
    // Beside the fridge, or as near as can be got: a meal if there is one, and back to what one was at.
    const there = fridge !== NONE && (apart(sim.pos[i], fridge) <= 1 || sim.stuck[i] >= BLOCKED_REPLAN)
    if (fridge !== NONE && !there && sim.infect[i] === 0) { if (paced(sim, i)) advance(sim, i); return true }
    if (there && sim.stock[room] > 0) { sim.stock[room]--; sim.food[i] = FOOD_FULL }
    if (due(sim, i) || sim.lodge[i] === NONE) { report(sim, i); return false }
    sim.state[i] = S.Off
    sim.stuck[i] = sim.until[i] = 0
    sim.target[i] = spot(sim, sim.lodge[i], sim.night ? O.Bed : O.Sofa)
    return true
  }
  const idle = state === S.Standby || state === S.Off || state === S.Rest || kind === A.Guard
  if (idle && sim.food[i] > 0 && sim.food[i] < HUNGRY && sim.infect[i] === 0 && !sim.carry[i] && (sim.tick + i) % POLL === 0) {
    const fridge = canteen(sim, sim.home[i])
    if (fridge !== NONE && sim.stock[sim.city.id[fridge]] > 0) {
      sim.state[i] = S.Mess
      sim.stuck[i] = 0
      sim.target[i] = fridge
      return true
    }
  }
  if (state === S.Off || state === S.Rest) {
    // Bitten, or needed: up and back to work.
    if (sim.infect[i] > 0 || (state === S.Off ? due(sim, i) : emergency(sim, kind) || !resting(sim, i) || !onShift(sim, i))) { report(sim, i); return false }
    if (state === S.Off) leisure(sim, i)
    else if (sim.pos[i] !== sim.target[i] && sim.stuck[i] < BLOCKED_REPLAN && paced(sim, i)) advance(sim, i)
    return true
  }
  if ((sim.tick + i) % POLL || sim.infect[i] > 0 || sim.carry[i]) return false
  // Only from standing by, or a patrol that is over: nobody walks off in the middle of a job.
  if (!(state === S.Standby || kind === A.Guard || (state === S.Patrol && sim.tick >= sim.until[i]))) return false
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
