// The simulation's core (docs/spec.md §2–5, §7.1–7.2, §7.7): who lives where and works
// where, the civilian's day and flight, the steps every walker shares, and the tick.

import { FAMILY_MAX, H, K, NONE, O, PALETTE, T, W, Z, isDoor, pack, type City } from './city.ts'
import { int, seeded, type Rng } from './rng.ts'
import { createRoute, hop } from './route.ts'
import { nearest, rebuild } from './sense.ts'
import { call, dispatch, enlist, officer, rank } from './police.ts'
import { hive, zombie } from './zombie.ts'
import {
  A, ALARM_TICKS, AWARE_TICKS, BH, BITE_SLOW_MAX, BLOCKED_RANDOM, BLOCKED_REPLAN, BW, DAY_TICKS, DISPATCH_EVERY,
  FLASH_TICKS, IDLE_SHUFFLE, OLD_AGE, OLD_EVERY, POLICE, POLL, S, SCAN, SCARE_FADE, SCARE_HOME, SCARE_MAX, SIGHT, SPARE,
  START_HOUR, TICKS_PER_HOUR, ZOMBIE_FOOD, bucketOf, inMap, isNight, isOld, hourOf, type Sim,
} from './state.ts'

export * from './state.ts'

// Wake and back: the hour, and up to this much later, fixed a person.
export const WAKE = [7, 2.5] as const
export const BACK = [16, 3] as const
export const SECOND_ADULT_P = 0.7
export const STUDENT_P = 0.4
export const GRANDPARENT_P = 0.15
export const STUDENT_AGE = [18, 24] as const
export const WORKING_AGE = [18, 64] as const
export const HOME_FILL = [0.85, 0.7, 0.6] as const
export const ZONE_WEIGHT = [3, 0.5, 0.2] as const
export const WORK_CANDIDATES = 3
export const CAPACITY_CELLS = 1.5
export const SENIOR_FILL = 0.3
export const NURSES_PER_ROOM = 1
export const OLD_OUT = 0.5
export const TRIP_P = 1 / 400
export const SHOP_STAY = [600, 1800] as const
export const ROAM_STAY = 300
export const STROLL_R = 12
export const CALL_EVERY = 300
export const FLEE_HOME_R = 60
export const FLEE_HOME_FAR = 200
export const SPIRAL_FAR = 16
export const SPIRAL_MAX = 24
export const CORDON_HOLD = 900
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
const SIDES = [1, -1, W, -W] as const
const STAIN = pack(PALETTE.stain)
// The colour a cell takes when its tile is broken for good.
const BROKEN: Partial<Record<number, number>> = { [T.DoorBroken]: pack(PALETTE.doorBroken), [T.Hole]: pack(PALETTE.hole) }

export function createSim(city: City, { hour = START_HOUR, police = POLICE } = {}): Sim {
  const ask = Math.max(0, city.people)
  const cap = ask + police + SPARE
  const buckets = BW * BH
  const sim: Sim = {
    city, route: createRoute(city), rng: seeded(Math.imul(city.seed, 0x9e3779b1) ^ SIM_SALT),
    tick: Math.round(hour * TICKS_PER_HOUR), n: 0, start: 0,
    kind: new Uint8Array(cap).fill(A.None), was: new Uint8Array(cap).fill(A.None),
    pos: new Int32Array(cap), target: new Int32Array(cap),
    home: new Int32Array(cap).fill(NONE), work: new Int32Array(cap).fill(NONE), state: new Uint8Array(cap),
    until: new Int32Array(cap), stay: new Uint16Array(cap), age: new Uint8Array(cap),
    wake: new Uint16Array(cap), back: new Uint16Array(cap),
    seen: new Int32Array(cap), zpos: new Int32Array(cap), aware: new Uint16Array(cap), infect: new Uint16Array(cap),
    cool: new Uint8Array(cap), bites: new Uint8Array(cap), stuck: new Uint8Array(cap), side: new Int16Array(cap),
    food: new Int32Array(cap), fright: new Uint8Array(cap), mark: new Int32Array(cap), cause: new Uint8Array(cap),
    crowd: new Uint16Array(W * H), zed: new Uint16Array(W * H), line: new Uint8Array(W * H), hp: new Uint16Array(W * H),
    ways: new Uint16Array(city.rooms.length),
    bStart: new Int32Array(buckets + 1), bSplit: new Int32Array(buckets), bList: new Int32Array(cap),
    alarm: new Int32Array(buckets), called: new Int32Array(buckets).fill(-CALL_EVERY), cordon: new Int32Array(buckets),
    alive: 0, infected: 0, zombies: 0, police: 0, dead: 0, midX: 0, midY: 0,
    rank: 0, locked: false, ruin: false, outbreak: false,
    calls: [], flashes: [], changed: [], repaint: false,
    runner: false, instant: false, swarm: false, hivePrey: NONE, hiveSeen: -NEVER, heading: NONE, headingAt: -NEVER,
    shops: city.rooms.flatMap((r, i) => r.kind === K.Shop ? [i] : []),
    station: city.rooms.flatMap((r, i) => r.kind === K.Station ? [i] : []),
  }
  populate(sim, ask)
  enlist(sim, police)
  sim.start = sim.n
  rebuild(sim)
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
function populate(sim: Sim, ask: number): void {
  const { city, rng } = sim
  const { rooms, buildings } = city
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
export function spot(sim: Sim, r: number, seat: number): number {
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

// A tile changes: the rooms beside it count their open ways again, and the view is told.
export function setTile(sim: Sim, c: number, t: number): void {
  const { tile, id, base } = sim.city
  const open = (k: number): boolean => k === T.DoorOpen || k === T.DoorBroken || k === T.Hole
  const by = +open(t) - +open(tile[c])
  tile[c] = t
  if (by) for (const side of SIDES) if (tile[c + side] === T.Floor) sim.ways[id[c + side]] += by
  if (BROKEN[t] !== undefined) { base[c] = BROKEN[t]; sim.repaint = true }
  sim.changed.push(c)
}

export function moveTo(sim: Sim, i: number, n: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  if (sim.kind[i] === A.Zombie) { sim.zed[c]--; sim.zed[n]++ }
  // The last one through shuts the door.
  if (--sim.crowd[c] === 0 && tile[c] === T.DoorOpen) setTile(sim, c, T.DoorClosed)
  if (sim.crowd[n]++ === 0 && tile[n] === T.DoorClosed) setTile(sim, n, T.DoorOpen)
  sim.pos[i] = n
}

// One step of a living walker towards their target: not onto a zombie or a police line.
// Blocked, they step aside at random now and then; the caller gives up at BLOCKED_REPLAN.
export function advance(sim: Sim, i: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  const n = hop(sim.route, sim.crowd, c, sim.target[i])
  if (n !== c && !sim.zed[n] && !sim.line[n]) {
    sim.stuck[i] = 0
    moveTo(sim, i, n)
    return
  }
  // ponytail: the next step is routed afresh from wherever the sidestep lands, so no axis
  // is remembered here as it is for the zombies, who walk straight at things.
  if (++sim.stuck[i] % BLOCKED_RANDOM) return
  const s = c + SIDES[Math.floor(sim.rng() * SIDES.length)], t = tile[s]
  if ((t === T.Street || t === T.Ground || t === T.Field || t === T.Floor) && !sim.zed[s] && !sim.line[s]) moveTo(sim, i, s)
}

// Whether this is a tick to step on: the old every other tick, the bitten slower a bite.
export function paced(sim: Sim, i: number): boolean {
  const every = Math.min(BITE_SLOW_MAX, (isOld(sim.age[i]) ? OLD_EVERY : 1) + Math.max(0, sim.bites[i] - 1))
  return (sim.tick + i) % every === 0
}

// Spec §8.1: turning disarms, and clears the fright and whatever one was about.
export function turn(sim: Sim, i: number): void {
  const c = sim.pos[i]
  if (sim.line[c] && sim.state[i] === S.Hold) sim.line[c] = 0
  sim.was[i] = sim.kind[i]
  sim.kind[i] = A.Zombie
  sim.state[i] = S.Wander
  sim.target[i] = c
  sim.infect[i] = sim.aware[i] = sim.fright[i] = sim.cool[i] = sim.stuck[i] = sim.until[i] = sim.stay[i] = 0
  sim.food[i] = ZOMBIE_FOOD
  sim.zed[c]++
  sim.outbreak = true
}

// The slot becomes a body that keeps its place; a dead zombie leaves a stain.
export function die(sim: Sim, i: number, cause: number): void {
  const { tile, base } = sim.city
  const c = sim.pos[i]
  if (sim.kind[i] === A.Zombie) {
    sim.zed[c]--
    if (tile[c] !== T.DoorOpen && tile[c] !== T.DoorBroken) { base[c] = STAIN; sim.repaint = true }
  }
  if (--sim.crowd[c] === 0 && tile[c] === T.DoorOpen) setTile(sim, c, T.DoorClosed)
  sim.was[i] = sim.kind[i]
  sim.kind[i] = A.None
  sim.cause[i] = cause
  sim.dead++
}

function arrive(sim: Sim, i: number): void {
  sim.state[i] = sim.state[i] === S.Flee ? S.Hide : S.Idle
  sim.target[i] = sim.pos[i]
  sim.stuck[i] = 0
  if (sim.stay[i]) { sim.until[i] = sim.tick + sim.stay[i]; sim.stay[i] = 0 }
}

// The nearest room of a building within SPIRAL_MAX cells, looked for in widening squares
// from `from` cells out, leaving out the building one is running from.
function shelter(sim: Sim, c: number, from: number, avoid: number): number {
  const { tile, id, rooms } = sim.city
  const cx = c % W, cy = Math.floor(c / W)
  for (let r = from; r <= SPIRAL_MAX; r++) {
    for (let k = -r; k <= r; k++) {
      for (const [x, y] of [[cx + k, cy - r], [cx + k, cy + r], [cx - r, cy + k], [cx + r, cy + k]]) {
        if (!inMap(x, y) || tile[y * W + x] !== T.Floor) continue
        const room = id[y * W + x]
        if (rooms[room].building !== avoid) return room
      }
    }
  }
  return NONE
}

// Spec §7.7: home if it is near, else the nearest building; inside, one hides. `out`
// is for someone found where they hid: they leave the building for another.
export function flee(sim: Sim, i: number, out = false): void {
  const { tile, id, rooms } = sim.city
  const c = sim.pos[i], home = sim.home[i]
  const here = tile[c] === T.Floor ? id[c] : NONE
  sim.stay[i] = sim.until[i] = sim.stuck[i] = 0
  if (here !== NONE && !out) {
    sim.state[i] = S.Hide
    sim.target[i] = c
    return
  }
  // An officer at the scene sends the scared farther off.
  const directed = sim.cordon[bucketOf(c)] > sim.tick
  const h = rooms[home]
  const near = Math.abs(h.x - c % W) + Math.abs(h.y - Math.floor(c / W)) <= (directed ? FLEE_HOME_FAR : FLEE_HOME_R)
  let room = near && home !== here ? home : shelter(sim, c, directed ? SPIRAL_FAR : 1, here === NONE ? NONE : rooms[here].building)
  if (room === NONE) room = home
  sim.state[i] = S.Flee
  sim.target[i] = spot(sim, room, O.None)
}

// Spec §7.7: the scan. A zombie in sight is awareness, an alarm for those near, a full
// fright and a call to the police; the screams of others do for those who see nothing.
function look(sim: Sim, i: number): void {
  const { tile, id } = sim.city
  const c = sim.pos[i], b = bucketOf(c)
  const z = nearest(sim, c, SIGHT[A.Civ], true)
  if (z !== NONE) {
    const fresh = sim.aware[i] === 0
    sim.aware[i] = AWARE_TICKS
    sim.zpos[i] = sim.pos[z]
    sim.seen[i] = sim.tick
    sim.fright[i] = SCARE_MAX
    sim.alarm[b] = sim.tick + ALARM_TICKS
    if (!sim.ruin && sim.tick - sim.called[b] >= CALL_EVERY) call(sim, c)
    // Seen from where one hid, it is time to break for somewhere else.
    if (fresh || sim.state[i] === S.Hide) flee(sim, i, !fresh)
  } else if (sim.aware[i] === 0) {
    if (sim.alarm[b] > sim.tick) {
      sim.aware[i] = AWARE_TICKS
      flee(sim, i)
    } else if (sim.cordon[b] > sim.tick && sim.state[i] === S.Going) {
      const t = sim.target[i]
      if (tile[t] === T.Floor && id[t] === sim.home[i]) return
      // Walked into a cordon: turned back home, to stay a while.
      sim.stay[i] = 0
      sim.until[i] = sim.tick + CORDON_HOLD
      go(sim, i, spot(sim, sim.home[i], O.None))
    }
  }
}

// Spec §7.1 and §7.2: where one ought to be by the clock, and now and then a trip.
function poll(sim: Sim, i: number): void {
  sim.fright[i] = Math.max(0, sim.fright[i] - SCARE_FADE)
  if (sim.tick < sim.until[i]) return
  const { tile, id, obj, rooms, buildings } = sim.city
  const now = sim.tick % DAY_TICKS
  const night = isNight(now / TICKS_PER_HOUR)
  // Lockdown, ruin or a fright past the line: home is where one wants to be.
  const indoors = sim.locked || sim.ruin || sim.fright[i] > SCARE_HOME
  const home = sim.home[i], work = sim.work[i]
  const working = !night && !indoors && work !== NONE && now >= sim.wake[i] && now < sim.back[i]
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
  if (indoors || rooms[home].kind === K.Senior || !sim.shops.length) return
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
    if (inMap(x, y) && tile[y * W + x] === T.Street) { street = y * W + x; break }
  }
  sim.stay[i] = ROAM_STAY
  go(sim, i, street)
}

function walk(sim: Sim, i: number): void {
  const { tile, id } = sim.city
  const c = sim.pos[i], t = sim.target[i]
  // Arrival (spec §5): on the cell, or in its room off a doorstep when the cell is taken.
  // Blocked for too long, one gives up where one stands and thinks again at the next poll.
  if (c === t || sim.stuck[i] >= BLOCKED_REPLAN
    || (sim.crowd[t] > 0 && tile[c] === T.Floor && tile[t] === T.Floor && id[c] === id[t] && !doorstep(tile, c))) {
    arrive(sim, i)
    return
  }
  advance(sim, i)
}

// The idle shuffle: a step to a bare cell beside one, in the same room or street.
function shuffleStep(sim: Sim, i: number): void {
  const { tile, id, obj } = sim.city
  const c = sim.pos[i]
  if (obj[c] !== O.None || isDoor(tile[c])) return
  const n = c + SIDES[Math.floor(sim.rng() * SIDES.length)]
  if (tile[n] === tile[c] && id[n] === id[c] && obj[n] === O.None && !sim.zed[n] && !doorstep(tile, n)) moveTo(sim, i, n)
}

function civilian(sim: Sim, i: number): void {
  if (sim.infect[i] > 0 && --sim.infect[i] === 0) { turn(sim, i); return }
  const beat = sim.tick + i
  if (sim.zombies > 0 && beat % SCAN === 0) look(sim, i)
  if (sim.aware[i] > 0) {
    // Awareness runs out, and the hiding with it; the next poll says where to be.
    if (--sim.aware[i] === 0) sim.state[i] = sim.state[i] === S.Flee ? S.Going : S.Idle
  } else if (beat % POLL === 0) poll(sim, i)
  const state = sim.state[i]
  if (state === S.Going || state === S.Flee) { if (paced(sim, i)) walk(sim, i) }
  else if (state === S.Idle && beat % IDLE_SHUFFLE === 0) shuffleStep(sim, i)
}

export function step(sim: Sim): void {
  const tick = ++sim.tick
  rebuild(sim)
  if (tick % DISPATCH_EVERY === 0) {
    rank(sim)
    dispatch(sim)
  }
  hive(sim)
  while (sim.flashes.length && tick - sim.flashes[2] > FLASH_TICKS) sim.flashes.splice(0, 3)
  for (let i = 0; i < sim.n; i++) {
    const kind = sim.kind[i]
    if (kind === A.Civ) civilian(sim, i)
    else if (kind === A.Zombie) zombie(sim, i)
    else if (kind === A.Police) officer(sim, i)
  }
}
