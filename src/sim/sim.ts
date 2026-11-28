// The people and their day (docs/spec.md §2–5, §7.1–7.2): who lives where and works
// where, the clock, and each tick's polls and steps. All state is flat arrays by slot.

import { FAMILY_MAX, H, K, NONE, O, T, W, Z, isDoor, type City } from './city.ts'
import { int, seeded, type Rng } from './rng.ts'
import { createRoute, hop, type Route } from './route.ts'

export const TICK_HZ = 30
export const DAY_TICKS = 3600
export const TICKS_PER_HOUR = 150
export const START_HOUR = 6.5
export const NIGHT_HOME = 21
export const DAY_START = 6
// Wake and back: the hour, and up to this much later, fixed a person.
export const WAKE = [7, 2.5] as const
export const BACK = [16, 3] as const
export const POLL = 30
export const IDLE_SHUFFLE = 60

export const SECOND_ADULT_P = 0.7
export const STUDENT_P = 0.4
export const GRANDPARENT_P = 0.15
export const STUDENT_AGE = [18, 24] as const
export const WORKING_AGE = [18, 64] as const
export const OLD_AGE = [66, 88] as const
export const HOME_FILL = [0.85, 0.7, 0.6] as const
export const ZONE_WEIGHT = [3, 0.5, 0.2] as const
export const WORK_CANDIDATES = 3
export const CAPACITY_CELLS = 1.5
export const SENIOR_FILL = 0.3
export const NURSES_PER_ROOM = 1
export const OLD_EVERY = 2
export const OLD_OUT = 0.5
export const TRIP_P = 1 / 400
export const SHOP_STAY = [600, 1800] as const
export const ROAM_STAY = 300
export const STROLL_R = 12
// Where a grown-up works, by the zone of their home, as [kind, weight]; NONE is no job.
const WORK_ODDS = [
  [[NONE, 30], [K.Office, 50], [K.Shop, 20], [K.Senior, 3]],
  [[NONE, 45], [K.Office, 35], [K.Shop, 20], [K.Senior, 4]],
  [[NONE, 50], [K.Shop, 10], [K.Farm, 40], [K.Senior, 1]],
] as const
// The furniture a worker goes to stand on, by the kind of room (spec §1.4).
const SEAT: Partial<Record<number, number>> = {
  [K.Office]: O.Desk, [K.Shop]: O.Counter, [K.Station]: O.Desk, [K.Hospital]: O.Ward, [K.College]: O.Desk, [K.Senior]: O.Bed,
}
// Draws at a stroll for a street cell near the shop before its gate will do.
const STROLL_TRIES = 8
// A hold with no end set yet: someone on the way to a trip, till they get there.
const NEVER = 0x7fffffff
const SIM_SALT = 0x51ed270b
const ZONES: readonly number[] = [Z.Downtown, Z.Suburb, Z.Rural]

export const A = { Civ: 0, Police: 1, Zombie: 2, None: 3, Medic: 4, Guard: 5, Soldier: 6 } as const
export const S = { Idle: 0, Going: 1 } as const

export type Sim = {
  city: City
  route: Route
  rng: Rng
  tick: number
  // Slots in use: the people housed, which the housing may hold under the number asked for.
  n: number
  kind: Uint8Array
  pos: Int32Array
  target: Int32Array
  // Rooms; work is NONE for those without a job.
  home: Int32Array
  work: Int32Array
  state: Uint8Array
  // Polls wait for this tick: a stay somewhere, or NEVER on the way to one.
  until: Int32Array
  // The ticks to stay at the end of the trip under way.
  stay: Uint16Array
  age: Uint8Array
  // Ticks into the day.
  wake: Uint16Array
  back: Uint16Array
  // Per cell: how many stand on it.
  crowd: Uint16Array
  // Door cells opened or shut since the view last looked.
  changed: number[]
  shops: number[]
}

export const hourOf = (tick: number): number => tick % DAY_TICKS / TICKS_PER_HOUR
export const dayOf = (tick: number): number => Math.floor(tick / DAY_TICKS) + 1
export const isNight = (hour: number): boolean => hour >= NIGHT_HOME || hour < DAY_START
export const isOld = (age: number): boolean => age >= OLD_AGE[0]

// 0 by day, 1 at dawn and dusk, 2 in the evening, 3 in the dead of night (spec §3).
export function lightLevel(hour: number): number {
  if (hour >= 7 && hour < 19) return 0
  if (hour >= 6 && hour < 21) return 1
  return hour >= 21 && hour < 23 ? 2 : 3
}

export function createSim(city: City, hour: number = START_HOUR): Sim {
  const n = Math.max(0, city.people)
  const sim: Sim = {
    city, route: createRoute(city), rng: seeded(Math.imul(city.seed, 0x9e3779b1) ^ SIM_SALT),
    tick: Math.round(hour * TICKS_PER_HOUR), n: 0,
    kind: new Uint8Array(n).fill(A.None), pos: new Int32Array(n), target: new Int32Array(n),
    home: new Int32Array(n).fill(NONE), work: new Int32Array(n).fill(NONE), state: new Uint8Array(n),
    until: new Int32Array(n), stay: new Uint16Array(n), age: new Uint8Array(n),
    wake: new Uint16Array(n), back: new Uint16Array(n),
    crowd: new Uint16Array(W * H), changed: [],
    shops: city.rooms.flatMap((r, i) => r.kind === K.Shop ? [i] : []),
  }
  populate(sim)
  return sim
}

function shuffle<V>(rng: Rng, list: V[]): V[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

function pick(rng: Rng, odds: readonly (readonly [number, number])[]): number {
  let total = 0
  for (const [, w] of odds) total += w
  let r = rng() * total
  for (const [kind, w] of odds) if ((r -= w) < 0) return kind
  return odds[0][0]
}

// Spec §2: the care home first, then a family a home by the zones' weights, then jobs.
function populate(sim: Sim): void {
  const { city, rng } = sim
  const { rooms, buildings } = city
  const ask = sim.kind.length
  const settle = (room: number, age: readonly [number, number]): number => {
    const i = sim.n++
    sim.kind[i] = A.Civ
    sim.home[i] = room
    sim.age[i] = int(rng, age)
    return i
  }

  for (let r = 0; r < rooms.length; r++) {
    if (rooms[r].kind !== K.Senior) continue
    for (let k = Math.floor(rooms[r].cells * SENIOR_FILL); k > 0 && sim.n < ask; k--) settle(r, OLD_AGE)
  }

  const homes: number[][] = [[], [], []]
  const space = [0, 0, 0], weight = [0, 0, 0]
  const holds = (r: number): number => Math.min(FAMILY_MAX, Math.floor(rooms[r].cells * HOME_FILL[buildings[rooms[r].building].zone]))
  rooms.forEach((room, r) => {
    if (room.kind !== K.Home) return
    const zone = buildings[room.building].zone
    homes[zone].push(r)
    space[zone] += holds(r)
    weight[zone] += room.cells * ZONE_WEIGHT[zone]
  })
  // Each zone's share of those still to house, a full zone's overflow going to the others.
  const share = [0, 0, 0]
  let left = ask - sim.n
  for (let round = 0; round < homes.length && left > 0; round++) {
    const open = ZONES.filter(z => share[z] < space[z])
    const total = open.reduce((sum, z) => sum + weight[z], 0)
    const pool = left
    for (const z of open) {
      const more = Math.min(space[z] - share[z], Math.ceil(pool * weight[z] / total), left)
      share[z] += more
      left -= more
    }
  }

  const workers: number[] = [], students: number[] = []
  for (const zone of ZONES) {
    for (const r of shuffle(rng, homes[zone])) {
      let room = Math.min(holds(r), share[zone])
      if (room <= 0) continue
      share[zone] -= room
      workers.push(settle(r, WORKING_AGE))
      if (--room > 0 && rng() < SECOND_ADULT_P) { workers.push(settle(r, WORKING_AGE)); room-- }
      for (; room > 0; room--) {
        if (rng() < STUDENT_P) students.push(settle(r, STUDENT_AGE))
        else if (rng() < GRANDPARENT_P) settle(r, OLD_AGE)
        else workers.push(settle(r, WORKING_AGE))
      }
    }
  }

  const byKind = new Map<number, number[]>()
  rooms.forEach((room, r) => {
    if (!byKind.has(room.kind)) byKind.set(room.kind, [])
    byKind.get(room.kind)!.push(r)
  })
  const staff = new Uint16Array(rooms.length)
  // The nearest of a few rooms of the kind that has a place left, or no job.
  const hire = (i: number, kind: number): void => {
    const list = byKind.get(kind)
    if (!list) return
    const h = rooms[sim.home[i]]
    let best = NONE, least = Infinity
    for (let k = 0; k < WORK_CANDIDATES; k++) {
      const r = list[Math.floor(rng() * list.length)], room = rooms[r]
      const places = kind === K.Senior ? NURSES_PER_ROOM : Math.floor(room.cells / CAPACITY_CELLS)
      const far = Math.abs(room.x - h.x) + Math.abs(room.y - h.y)
      if (staff[r] < places && far < least) { least = far; best = r }
    }
    if (best === NONE) return
    staff[best]++
    sim.work[i] = best
    sim.wake[i] = Math.round((WAKE[0] + rng() * WAKE[1]) * TICKS_PER_HOUR)
    sim.back[i] = Math.round((BACK[0] + rng() * BACK[1]) * TICKS_PER_HOUR)
  }
  for (const i of workers) {
    const kind = pick(rng, WORK_ODDS[buildings[rooms[sim.home[i]].building].zone])
    if (kind !== NONE) hire(i, kind)
  }
  for (const i of students) hire(i, K.College)

  const night = isNight(hourOf(sim.tick))
  for (let i = 0; i < sim.n; i++) {
    const c = spot(sim, sim.home[i], night || rooms[sim.home[i]].kind === K.Senior ? O.Bed : O.None)
    sim.pos[i] = sim.target[i] = c
    sim.crowd[c]++
  }
}

const doorstep = (tile: Uint8Array, c: number): boolean =>
  isDoor(tile[c - 1]) || isDoor(tile[c + 1]) || isDoor(tile[c - W]) || isDoor(tile[c + W])

// A cell of the room to go and stand on: a free piece of the furniture asked for, else
// any bare floor off the doorsteps, else any cell at all.
function spot(sim: Sim, r: number, seat: number): number {
  const { tile, obj, rooms } = sim.city
  const room = rooms[r]
  let seatCell = NONE, seats = 0, floorCell = NONE, floors = 0
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
    const c = y * W + x
    // One of all that will do, each as likely as another, with no list kept.
    if (seat !== O.None && obj[c] === seat && sim.crowd[c] === 0) { if (sim.rng() * ++seats < 1) seatCell = c }
    else if (obj[c] === O.None && !doorstep(tile, c)) { if (sim.rng() * ++floors < 1) floorCell = c }
  }
  if (seatCell !== NONE) return seatCell
  if (floorCell !== NONE) return floorCell
  return (room.y + Math.floor(sim.rng() * room.h)) * W + room.x + Math.floor(sim.rng() * room.w)
}

function go(sim: Sim, i: number, cell: number): void {
  sim.target[i] = cell
  sim.state[i] = sim.pos[i] === cell ? S.Idle : S.Going
}

function moveTo(sim: Sim, i: number, n: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  // The last one through shuts the door.
  if (--sim.crowd[c] === 0 && tile[c] === T.DoorOpen) { tile[c] = T.DoorClosed; sim.changed.push(c) }
  if (sim.crowd[n]++ === 0 && tile[n] === T.DoorClosed) { tile[n] = T.DoorOpen; sim.changed.push(n) }
  sim.pos[i] = n
}

function arrive(sim: Sim, i: number): void {
  sim.state[i] = S.Idle
  sim.target[i] = sim.pos[i]
  if (sim.stay[i]) { sim.until[i] = sim.tick + sim.stay[i]; sim.stay[i] = 0 }
}

// Spec §7.1 and §7.2: where one ought to be by the clock, and now and then a trip.
function poll(sim: Sim, i: number): void {
  if (sim.tick < sim.until[i]) return
  const { tile, id, obj, rooms, buildings } = sim.city
  const now = sim.tick % DAY_TICKS
  const night = isNight(now / TICKS_PER_HOUR)
  const home = sim.home[i], work = sim.work[i]
  const working = !night && work !== NONE && now >= sim.wake[i] && now < sim.back[i]
  const want = working ? work : home
  const t = sim.target[i]
  if ((tile[t] === T.Floor || tile[t] === T.Field ? id[t] : NONE) !== want) {
    go(sim, i, spot(sim, want, working ? SEAT[rooms[want].kind] ?? O.None : night ? O.Bed : O.None))
    return
  }
  const c = sim.pos[i]
  if (working || sim.state[i] !== S.Idle || tile[c] !== T.Floor || id[c] !== home) return
  if (night) {
    // Home before dark and standing about: to bed, if one is free.
    if (obj[c] === O.Bed) return
    const bed = spot(sim, home, O.Bed)
    if (obj[bed] === O.Bed) go(sim, i, bed)
    return
  }
  if (rooms[home].kind === K.Senior || !sim.shops.length) return
  if (sim.rng() >= TRIP_P * (isOld(sim.age[i]) ? OLD_OUT : 1)) return
  const shop = sim.shops[Math.floor(sim.rng() * sim.shops.length)]
  sim.until[i] = NEVER
  if (sim.rng() < 0.5) {
    sim.stay[i] = int(sim.rng, SHOP_STAY)
    go(sim, i, spot(sim, shop, O.None))
    return
  }
  // A stroll: a street cell near the shop's door, or the street at its door.
  const { gates } = buildings[rooms[shop].building]
  const gate = gates[Math.floor(sim.rng() * gates.length)]
  let street = gate
  for (let k = 0; k < STROLL_TRIES; k++) {
    const x = gate % W + int(sim.rng, [-STROLL_R, STROLL_R]), y = Math.floor(gate / W) + int(sim.rng, [-STROLL_R, STROLL_R])
    if (x >= 0 && x < W && y >= 0 && y < H && tile[y * W + x] === T.Street) { street = y * W + x; break }
  }
  sim.stay[i] = ROAM_STAY
  go(sim, i, street)
}

function walk(sim: Sim, i: number): void {
  const { tile, id } = sim.city
  const c = sim.pos[i], t = sim.target[i]
  // Arrival (spec §5): on the cell, or in its room off a doorstep when the cell is taken.
  if (c === t || (sim.crowd[t] > 0 && tile[c] === T.Floor && tile[t] === T.Floor && id[c] === id[t] && !doorstep(tile, c))) {
    arrive(sim, i)
    return
  }
  // ponytail: nothing stands in a walker's way yet; the sidestep and the replan (BLOCKED_RANDOM,
  // BLOCKED_REPLAN) come with the zombies and the police lines.
  const n = hop(sim.route, sim.crowd, c, t)
  if (n !== c) moveTo(sim, i, n)
}

// The idle shuffle: a step to a bare cell beside one, in the same room or street.
function shuffleStep(sim: Sim, i: number): void {
  const { tile, id, obj } = sim.city
  const c = sim.pos[i]
  if (obj[c] !== O.None || isDoor(tile[c])) return
  const n = c + [1, -1, W, -W][Math.floor(sim.rng() * 4)]
  if (tile[n] === tile[c] && id[n] === id[c] && obj[n] === O.None && !doorstep(tile, n)) moveTo(sim, i, n)
}

export function step(sim: Sim): void {
  const tick = ++sim.tick
  for (let i = 0; i < sim.n; i++) {
    if (sim.kind[i] !== A.Civ) continue
    if ((tick + i) % POLL === 0) poll(sim, i)
    if (sim.state[i] === S.Going) {
      if (!isOld(sim.age[i]) || (tick + i) % OLD_EVERY === 0) walk(sim, i)
    } else if ((tick + i) % IDLE_SHUFFLE === 0) shuffleStep(sim, i)
  }
}
