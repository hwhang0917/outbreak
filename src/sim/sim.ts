// The simulation's core (docs/spec.md §2–5, §7.1–7.2, §7.7): who lives where and works
// where, the civilian's day and flight, the steps every walker shares, and the tick.

import { FAMILY_MAX, H, K, NONE, O, PALETTE, SENIOR_FILL, T, W, Z, isDoor, pack, type City, isBunk } from './city.ts'
import { int, seeded, type Rng } from './rng.ts'
import { createRoute, hop } from './route.ts'
import { nearest, ray, rebuild } from './sense.ts'
import { call, dispatch, enlist, jailed, officer, rank, spectate } from './police.ts'
import { hive, zombie } from './zombie.ts'
import { feedInmate, lodge, supply } from './duty.ts'
import { TREASURY_PER_HEAD, dues, relieve, renurse, arms, buyCoffee, chores, clockIn, coffeeRun, dineOut, isCook, openVenues, sitDown, dawnPay, deliver, grow, lunch, nurse, sow, provide, provision, take, unload, unloadHaul } from './life.ts'
import { HEART_P, collapse, guard, medic, staff, ward } from './medic.ts'
import { FIRE_EVERY, SPRAY_TICKS, ablaze, alight, build, burnTick, dropJob, enlistBrigade, firefighter, frenzy, isBuilder, keepBack, seeFire, sendBrigade, takeJob } from './fire.ts'
import { MAX_SQUADS, command, meetArmy, soldier, toTheEdge } from './army.ts'
import { ARMS_PER_OFFICER, MUSTER_FLEE, RAID_FLEE, RAID_HOLD, armUp, atRack, raids } from './armory.ts'
import { HUNGRY, INMATES_MIN, INMATES_PER, MENACE_DAYS, MENACE_SHARE, A, ACT, ALARM_TICKS, AWARE_TICKS, BH, BITE_SLOW_MAX, BLOCKED_RANDOM, BLOCKED_REPLAN, BW, CAUSE, DAY_TICKS, DISPATCH_EVERY, EV, FEAR_HALF, FEAR_UNIT, FEAR_W, FIREFIGHTERS, FLASH_TICKS, GUARDS, IDLE_SHUFFLE, MAX_EVENTS, MEDICS, NEVER, OLD_AGE, OLD_EVERY, POLICE, POLL, S, REST_BED, REST_FLOOR, SCAN, SCARE_FADE, SCARE_HOME, SCARE_MAX, SIGHT, SPARE, STARVING, TIRED, TIRED_MAX, START_HOUR, TICKS_PER_HOUR, TRIP, ZOMBIE_FOOD, apart, bucketOf, dayOf, inMap, isNight, isOld, hourOf, type Sim, SHOTGUN_SHARE, GUN, HEALTH, healthOf, BLEED_EVERY } from './state.ts'

export * from './state.ts'

// Wake and back: the hour, and up to this much later, fixed a person.
export const WAKE = [7, 2.5] as const
export const BACK = [16, 3] as const
export const SECOND_ADULT_P = 0.7
export const STUDENT_P = 0.4
export const GRANDPARENT_P = 0.15
export const STUDENT_AGE = [18, 24] as const
export const WORKING_AGE = [18, 64] as const
// A bullet's harm and how hard its wound bleeds, a shotgun's as so many bullets, and a bite's. Bleeding is never more
// than BLEED_MOST. The chance a shot is to the head: a soldier's, and anyone else's.
export const SHOT_HARM = 70
export const SHOT_BLEED = 8
export const SHOTGUN_HARM = 2
export const BITE_HARM = 12
export const BITE_BLEED = 3
const BLEED_MOST = 12
export const HEADSHOT_P = 0.3
const HEADSHOT: Partial<Record<number, number>> = { [A.Soldier]: 0.5, [A.Civ]: 0.2 }
// The starving lose health a point every so many ticks (all of it by the time the belly is empty), and the whole and
// fed get one back every so many.
const STARVE_EVERY = STARVING / HEALTH
const MEND_EVERY = 60
// How many steps of the way ahead a walker sees a fire across it.
const FIRE_AHEAD = 4
// Not in the spec: a fire of this many cells shows over the roofs, and can be filmed from where it cannot be seen into.
export const WATCH_FLAMES = 6
// Not in the spec: the hour the services' canteens are filled.
export const SUPPLY_HOUR = 6
export const HOME_FILL = [0.85, 0.7, 0.6] as const
export const ZONE_WEIGHT = [3, 0.5, 0.2] as const
export const WORK_CANDIDATES = 3
export const CAPACITY_CELLS = 1.5
// Not in the spec: a shop, a café or a restaurant has a worker for every so many floor cells of a room, and at least so many.
export const VENUE_CELLS = 9
export const VENUE_STAFF_MIN = 2
const VENUES = new Set<number>([K.Shop, K.Cafe, K.Restaurant])
// Not in the spec either: the workplaces where everyone has a desk of their own.
const DESKED = new Set<number>([K.Office, K.College])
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
// From this much public fear nobody leaves home; under it the afraid go home early.
export const FEAR_LOCK = 0.5
export const FEAR_HOME_P = 0.02
export const FEAR_HOLD = 600
// A zombie in sight this near sets running anyone who is not: however long they have known of it.
export const FLEE_NEAR = 6
export const MOOD_P = 0.001
// What `armed` reads on a body with a gun by it, and on whoever takes that gun.
export const ARMED_BODY = 3
// Where a grown-up works, by the zone of their home, as [kind, weight]; NONE is no job.
const WORK_ODDS = [
  // (The spec has three to five in ten without a job; with every job that is asked for now found, that left half the
  // city idle. One or two in ten keep house or are between jobs.)
  [[NONE, 12], [K.Office, 50], [K.Shop, 20], [K.Senior, 3], [K.Cafe, 4], [K.Restaurant, 7]],
  [[NONE, 15], [K.Office, 35], [K.Shop, 20], [K.Senior, 4], [K.Cafe, 3], [K.Restaurant, 5]],
  [[NONE, 18], [K.Shop, 10], [K.Farm, 40], [K.Senior, 1], [K.Cafe, 1], [K.Restaurant, 2]],
] as const
// The furniture a worker goes to stand on, by the kind of room (spec §1.4).
const SEAT: Partial<Record<number, number>> = {
  [K.Office]: O.Desk, [K.Shop]: O.Counter, [K.Station]: O.Desk, [K.Hospital]: O.Ward, [K.College]: O.Desk, [K.Senior]: O.Bed,
  [K.Cafe]: O.Counter, [K.Works]: O.Desk,
}
// Draws at a stroll for a street cell near the shop before its gate will do.
const STROLL_TRIES = 8
const SIM_SALT = 0x51ed270b
const ZONES: readonly number[] = [Z.Downtown, Z.Suburb, Z.Rural]
const SIDES = [1, -1, W, -W] as const
const STAIN = pack(PALETTE.stain)
const STARVED = pack(PALETTE.starved)
const CHARCOAL = pack(PALETTE.char)
// The colour a cell takes when its tile is broken for good.
const BROKEN: Partial<Record<number, number>> = { [T.DoorBroken]: pack(PALETTE.doorBroken), [T.Hole]: pack(PALETTE.hole) }

export function createSim(city: City, { hour = START_HOUR, police = POLICE, medics = MEDICS, guards = GUARDS, firefighters = FIREFIGHTERS } = {}): Sim {
  const ask = Math.max(0, city.people)
  const cap = ask + police + medics + guards + firefighters + SPARE
  const rooms = city.rooms.length
  const ofKind = (kind: number): number[] => city.rooms.flatMap((r, i) => r.kind === kind ? [i] : [])
  const buckets = BW * BH
  const sim: Sim = {
    city, route: createRoute(city), rng: seeded(Math.imul(city.seed, 0x9e3779b1) ^ SIM_SALT),
    tick: Math.round(hour * TICKS_PER_HOUR), n: 0, start: 0,
    kind: new Uint8Array(cap).fill(A.None), was: new Uint8Array(cap).fill(A.None),
    pos: new Int32Array(cap), target: new Int32Array(cap),
    home: new Int32Array(cap).fill(NONE), work: new Int32Array(cap).fill(NONE), state: new Uint8Array(cap),
    menace: new Uint8Array(cap), until: new Int32Array(cap), lodge: new Int32Array(cap).fill(NONE), stay: new Uint16Array(cap), age: new Uint8Array(cap),
    wake: new Uint16Array(cap), back: new Uint16Array(cap),
    seen: new Int32Array(cap), zpos: new Int32Array(cap), aware: new Uint16Array(cap), infect: new Uint16Array(cap),
    cool: new Uint8Array(cap), bites: new Uint8Array(cap), stuck: new Uint8Array(cap), side: new Int16Array(cap),
    food: new Int32Array(cap), fright: new Uint8Array(cap), mark: new Int32Array(cap), cause: new Uint8Array(cap),
    money: new Int32Array(cap), paid: new Int16Array(cap), trip: new Uint8Array(cap), haul: new Uint16Array(cap),
    loot: new Uint16Array(cap), crime: new Uint8Array(cap), record: new Uint8Array(cap), crook: new Uint8Array(cap),
    errand: new Int32Array(cap).fill(NONE), armed: new Uint8Array(cap), gun: new Uint8Array(cap), carry: new Int32Array(cap), quarry: new Int32Array(cap),
    tired: new Uint16Array(cap), night: isNight(hour), act: new Uint8Array(cap), crop: new Uint8Array(W * H), fields: new Int32Array(0),
    parks: ofKind(K.Park), cafes: ofKind(K.Cafe), kitchens: [], dining: [], kitchen: new Int32Array(city.buildings.length).fill(NONE),
    cup: new Uint16Array(cap), tended: new Int32Array(rooms),
    cure: new Float32Array(cap), burn: new Uint8Array(cap), hurt: new Uint8Array(cap), harm: new Uint16Array(cap), bleed: new Uint8Array(cap), trapped: new Int32Array(cap), builder: new Uint8Array(cap),
    squad: new Uint8Array(cap), dread: new Uint8Array(cap), soldiers: 0, army: 0, trust: true, convoy: [],
    grace: new Int32Array(MAX_SQUADS), swept: new Int32Array(rooms),
    fire: new Uint8Array(W * H), charred: new Uint8Array(W * H), soil: new Uint8Array(W * H), broken: new Uint8Array(W * H), hose: new Uint8Array(W * H),
    roomFire: new Uint16Array(rooms), bFire: new Uint16Array(buckets), fireCalled: new Int32Array(buckets).fill(-CALL_EVERY),
    blaze: [], alarms: [], damage: [], sprays: [], firefighters: 0,
    body: new Int32Array(W * H), ground: city.base.slice(),
    stock: new Int32Array(rooms), heads: new Uint16Array(rooms), till: new Int32Array(rooms),
    crowd: new Uint16Array(W * H), zed: new Uint16Array(W * H), line: new Uint8Array(W * H), hp: new Uint16Array(W * H),
    ways: new Uint16Array(city.rooms.length),
    bStart: new Int32Array(buckets + 1), bSplit: new Int32Array(buckets), bList: new Int32Array(cap),
    bLive: new Int32Array((BW + 1) * (BH + 1)), bDead: new Int32Array((BW + 1) * (BH + 1)),
    alarm: new Int32Array(buckets), called: new Int32Array(buckets).fill(-CALL_EVERY), cordon: new Int32Array(buckets),
    alive: 0, infected: 0, zombies: 0, police: 0, medics: 0, guards: 0, dead: 0, midX: 0, midY: 0,
    toll: new Int32Array(Object.keys(CAUSE).length), tally: new Int32Array(FEAR_W.length), fear: 0, events: [],
    downs: [], restrained: [], bodies: [], free: [],
    rack: city.obj.indexOf(O.Rack), treasury: 0, arms: ARMS_PER_OFFICER * police, shotguns: Math.round(ARMS_PER_OFFICER * police * SHOTGUN_SHARE), callup: false, guards0: 0, police0: police, breakOut: false,
    rank: 0, locked: false, ruin: false, outbreak: false,
    calls: [], flashes: [], changed: [], repaint: false,
    runner: false, instant: false, swarm: false, hivePrey: NONE, hiveSeen: -NEVER, heading: NONE, headingAt: -NEVER,
    shops: ofKind(K.Shop), station: ofKind(K.Station), hospital: wards(city), prison: ofKind(K.Prison),
    firehouse: ofKind(K.FireStation),
  }
  populate(sim, ask)
  provision(sim)
  sim.treasury = TREASURY_PER_HEAD * sim.n
  imprison(sim)
  sow(sim)
  openVenues(sim)
  enlist(sim, police)
  staff(sim, medics, guards)
  enlistBrigade(sim, firefighters)
  lodge(sim)
  // The builders are the city's own: drawn from the office workers as ever, they work out of the public works, shared
  // among its rooms, where it has one (a city too small for one leaves them at their office desks).
  const works = ofKind(K.Works)
  for (let i = 0, k = 0; i < sim.n; i++) {
    sim.builder[i] = +isBuilder(sim, i)
    if (sim.builder[i] && works.length) sim.work[i] = works[k++ % works.length]
  }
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
  // A home holds no more than it has beds for: nobody is settled where they would sleep on the floor.
  const bedsIn = (r: number): number => {
    const room = rooms[r]
    let beds = 0
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (city.obj[y * W + x] === O.Bed) beds++
    return isBunk(city, r) ? beds * 2 : beds
  }
  const held = new Map<number, number>()
  const holds = (r: number): number => {
    if (!held.has(r)) held.set(r, Math.min(FAMILY_MAX, bedsIn(r), Math.floor(rooms[r].cells * HOME_FILL[buildings[rooms[r].building].zone])))
    return held.get(r)!
  }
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
  const desks = new Map<number, number>()
  const desksIn = (r: number): number => {
    if (!desks.has(r)) {
      const room = rooms[r]
      let count = 0
      for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (city.obj[y * W + x] === O.Desk) count++
      desks.set(r, count)
    }
    return desks.get(r)!
  }
  const hire = (i: number, kind: number, all = false): void => {
    const list = byKind.get(kind)
    if (!list) return
    const h = rooms[sim.home[i]]
    let best = NONE, least = Infinity
    // A few places drawn at random, as the spec has it; `all` looks at every one, for someone those turned away.
    for (let k = 0; k < (all ? list.length : WORK_CANDIDATES); k++) {
      const r = all ? list[k] : list[Math.floor(rng() * list.length)], room = rooms[r]
      // A shop, a café or a restaurant takes far fewer hands for its floor than an office or a field: they were standing in each other's way.
      // An office or a college has a place for every desk and no more: the rest stood about in a knot.
      const places = kind === K.Senior ? NURSES_PER_ROOM : DESKED.has(kind) ? Math.max(1, desksIn(r)) : VENUES.has(kind) ? Math.max(VENUE_STAFF_MIN, Math.floor(room.cells / VENUE_CELLS)) : Math.floor(room.cells / CAPACITY_CELLS)
      const far = Math.abs(room.x - h.x) + Math.abs(room.y - h.y)
      if (staff[r] < places && far < least) { least = far; best = r }
    }
    if (best === NONE) return
    staff[best]++
    sim.work[i] = best
    sim.wake[i] = Math.round((WAKE[0] + rng() * WAKE[1]) * TICKS_PER_HOUR)
    sim.back[i] = Math.round((BACK[0] + rng() * BACK[1]) * TICKS_PER_HOUR)
  }
  // Every room of the care home has its nurse, and she lives near: one who crossed the
  // city would arrive after the shops shut, and her residents would go hungry.
  for (const r of byKind.get(K.Senior) ?? []) {
    if (staff[r]) continue
    // Someone without a job for choice; with everyone in work, whoever lives nearest leaves theirs for it.
    let best = NONE, least = Infinity
    for (const idle of [true, false]) {
      for (const i of workers) {
        const h = rooms[sim.home[i]]
        const far = Math.abs(h.x - rooms[r].x) + Math.abs(h.y - rooms[r].y)
        if ((sim.work[i] === NONE) === idle && (sim.work[i] === NONE || rooms[sim.work[i]].kind !== K.Senior) && far < least) { least = far; best = i }
      }
      if (best !== NONE) break
    }
    if (best === NONE) break
    if (sim.work[best] !== NONE) staff[sim.work[best]]--
    staff[r]++
    sim.work[best] = r
    sim.wake[best] = Math.round((WAKE[0] + rng() * WAKE[1]) * TICKS_PER_HOUR)
    sim.back[best] = Math.round((BACK[0] + rng() * BACK[1]) * TICKS_PER_HOUR)
  }
  const employ = (i: number): void => {
    if (sim.work[i] !== NONE) return
    const kind = pick(rng, WORK_ODDS[buildings[rooms[sim.home[i]].building].zone])
    if (kind === NONE) return
    hire(i, kind)
    // Not in the spec: with desks and counters now rationed, the three places drawn are often full. Rather than no job
    // at all, anywhere of that kind with room, and failing that the fields, which always want hands and feed the city.
    if (sim.work[i] === NONE) hire(i, kind, true)
    if (sim.work[i] === NONE && kind !== K.Farm) hire(i, K.Farm, true)
  }
  for (const i of workers) employ(i)
  // The college has a desk for some of the young; the rest look for work like anyone.
  for (const i of students) { hire(i, K.College); if (sim.work[i] === NONE) hire(i, K.College, true); if (sim.work[i] === NONE) employ(i) }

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
  // A poor home's beds are bunks: two sleep on each.
  const bunks = seat === O.Bed && isBunk(sim.city, r)
  let seatCell = NONE, seats = 0, floorCell = NONE, floors = 0, clearCell = NONE, clears = 0
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
    const c = y * W + x
    // One of all that will do, each as likely as another, with no list kept.
    if (seat !== O.None && obj[c] === seat && (sim.crowd[c] === 0 || (bunks && sim.crowd[c] === 1))) { if (sim.rng() * ++seats < 1) seatCell = c }
    else if (obj[c] === O.None && !doorstep(tile, c)) {
      if (sim.rng() * ++floors < 1) floorCell = c
      // Bare floor nobody stands on is taken before floor someone does: people spread out over a room.
      if (sim.crowd[c] === 0 && sim.rng() * ++clears < 1) clearCell = c
    }
  }
  if (seatCell !== NONE) return seatCell
  if (clearCell !== NONE) return clearCell
  if (floorCell !== NONE) return floorCell
  return (room.y + Math.floor(sim.rng() * room.h)) * W + room.x + Math.floor(sim.rng() * room.w)
}

export function go(sim: Sim, i: number, cell: number): void {
  sim.act[i] = ACT.None
  sim.target[i] = cell
  sim.state[i] = sim.pos[i] === cell ? S.Idle : S.Going
}

export function goHome(sim: Sim, i: number): void {
  sim.trip[i] = sim.stay[i] = sim.stuck[i] = 0
  go(sim, i, spot(sim, sim.home[i], O.None))
}

// The room of a floor or field cell, or NONE.
export const roomAt = (city: City, c: number): number => city.tile[c] === T.Floor || city.tile[c] === T.Field ? city.id[c] : NONE

// Something worth telling happened: public fear moves by its weight, and it is counted and queued.
export function emit(sim: Sim, ev: number, slot: number): void {
  sim.fear = Math.min(1, Math.max(0, sim.fear + FEAR_W[ev] * FEAR_UNIT))
  sim.tally[ev]++
  if (sim.events.length < 2 * MAX_EVENTS) sim.events.push(ev, slot)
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

// Not in the spec: furniture can be broken, by the player's hammer or by a zombie blundering through it.
// What is left is debris: nobody sleeps, sits or works at it till a builder mends it, and a fridge's food is lost with it.
// The armory's rack and the holding cells are built to last.
export function wreck(sim: Sim, c: number): boolean {
  const { obj, tile, id } = sim.city
  const o = obj[c]
  if (o === O.None || o === O.Debris || o === O.Cell || o === O.Rack || o === O.RackShot) return false
  if (o === O.Fridge && tile[c] === T.Floor) sim.stock[id[c]] = 0
  obj[c] = O.Debris
  // Remembered, and put on the builders' list: they mend furniture as they mend walls.
  sim.broken[c] = o
  sim.damage.push(c)
  sim.changed.push(c)
  return true
}
// What the player's hammer made of a cell: nothing there to break, broken, or something that does not break.
export const HIT = { Nothing: 0, Broken: 1, Proof: 2 } as const
// The player's hammer: a wall to a hole, a door to splinters, furniture to debris. The prison's walls and doors and the
// armory's are proof against it, as are the armory's racks and the holding cells.
export function demolish(sim: Sim, c: number): number {
  const { tile, obj, id, rooms } = sim.city
  const t = tile[c], o = obj[c]
  if (t === T.Wall || t === T.DoorClosed || t === T.DoorOpen) {
    // A wall or a door is the prison's or the armory's if any room it stands against is.
    const vault = sim.rack !== NONE && sim.station.length > 1 ? id[sim.rack] : NONE
    for (const n of [c - 1, c + 1, c - W, c + W, c - W - 1, c - W + 1, c + W - 1, c + W + 1]) {
      if (tile[n] === T.Floor && (rooms[id[n]].kind === K.Prison || id[n] === vault)) return HIT.Proof
    }
    setTile(sim, c, t === T.Wall ? T.Hole : T.DoorBroken)
    sim.damage.push(c)
    return HIT.Broken
  }
  if (o === O.Rack || o === O.RackShot || o === O.Cell) return HIT.Proof
  return wreck(sim, c) ? HIT.Broken : HIT.Nothing
}

export function moveTo(sim: Sim, i: number, n: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  if (sim.kind[i] === A.Zombie) { sim.zed[c]--; sim.zed[n]++ }
  else if (sim.kind[i] === A.Fire) { sim.hose[c]--; sim.hose[n]++ }
  // The last one through shuts the door.
  if (--sim.crowd[c] === 0 && tile[c] === T.DoorOpen) setTile(sim, c, T.DoorClosed)
  if (sim.crowd[n]++ === 0 && tile[n] === T.DoorClosed) setTile(sim, n, T.DoorOpen)
  sim.pos[i] = n
}

// What a living walker will not step onto: a zombie, a police line, a burning cell, and for an ordinary
// person a human body, unless it lies in a doorway (a body seals nothing).
function barred(sim: Sim, i: number, n: number): boolean {
  if (sim.zed[n] || sim.line[n] || sim.fire[n]) return true
  const b = sim.body[n] - 1
  if (b < 0 || sim.was[b] === A.Zombie || isDoor(sim.city.tile[n])) return false
  // Not in the spec: hunger gets the better of it. A body on the one way to a front door, or beside a fridge, kept a
  // whole household from its food till it starved on the step.
  return sim.kind[i] === A.Civ && !sim.armed[i] && !sim.crook[i] && sim.state[i] !== S.Flee && sim.food[i] >= HUNGRY
}

// The hospital's rooms that are wards: where its beds are, the medics are based and the bitten are brought. Its reception and
// its theatre are the hospital's too, but nobody is nursed there.
function wards(city: City): number[] {
  const out: number[] = []
  city.rooms.forEach((room, r) => {
    if (room.kind !== K.Hospital) return
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (city.obj[y * W + x] === O.Ward) { out.push(r); return }
  })
  return out
}

// The prison's first inmates: residents taken from their homes to its cells before the city opens, each with a
// danger of their own and the days of it still to serve. The serious and the dangerous are criminals for good.
function imprison(sim: Sim): void {
  const { obj } = sim.city
  if (!sim.prison.length) return
  const cells: number[] = []
  for (let c = 0; c < obj.length; c++) if (obj[c] === O.Cell && sim.city.rooms[sim.city.id[c]].kind === K.Prison) cells.push(c)
  const want = Math.min(cells.length, Math.max(INMATES_MIN, Math.round(sim.n / INMATES_PER)))
  for (let k = 0, tries = 0; k < want && tries < sim.n; tries++) {
    const i = Math.floor(sim.rng() * sim.n)
    if (sim.kind[i] !== A.Civ || sim.menace[i] || sim.age[i] < WORKING_AGE[0] || sim.age[i] > WORKING_AGE[1]) continue
    const roll = sim.rng()
    const menace = roll < MENACE_SHARE[0] ? 1 : roll < MENACE_SHARE[1] ? 2 : 3
    sim.menace[i] = sim.record[i] = menace
    if (menace > 1) sim.crook[i] = 2
    moveTo(sim, i, cells[Math.floor(sim.rng() * cells.length)])
    sim.state[i] = S.Jailed
    sim.target[i] = sim.pos[i]
    sim.until[i] = sim.tick + DAY_TICKS * MENACE_DAYS[menace]
    k++
  }
}

// A step, and with it whoever one carries.
function stepTo(sim: Sim, i: number, n: number): void {
  moveTo(sim, i, n)
  if (sim.carry[i]) moveTo(sim, sim.carry[i] - 1, n)
}

// One step of a living walker towards their target. Blocked, they step aside at random
// now and then; the caller gives up at BLOCKED_REPLAN.
export function advance(sim: Sim, i: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  const n = hop(sim.route, sim.crowd, c, sim.target[i])
  if (n !== c && !barred(sim, i, n)) {
    sim.stuck[i] = 0
    stepTo(sim, i, n)
    return
  }
  // ponytail: the next step is routed afresh from wherever the sidestep lands, so no axis
  // is remembered here as it is for the zombies, who walk straight at things.
  if (++sim.stuck[i] % BLOCKED_RANDOM) return
  const s = c + SIDES[Math.floor(sim.rng() * SIDES.length)], t = tile[s]
  if ((t === T.Street || t === T.Ground || t === T.Field || t === T.Floor) && !barred(sim, i, s)) stepTo(sim, i, s)
}

// Whether this is a tick to step on: the old every other tick, the bitten slower a bite, the tired slower still.

// Asleep: idle on a bed at any hour, or idle at home through the night (on the floor, for want of a bed).
export function asleep(sim: Sim, i: number): boolean {
  if (sim.kind[i] !== A.Civ || sim.state[i] !== S.Idle || sim.aware[i] > 0) return false
  const c = sim.pos[i]
  if (sim.city.obj[c] === O.Bed) return true
  return sim.night && sim.city.tile[c] === T.Floor && sim.city.id[c] === sim.home[i]
}

export function paced(sim: Sim, i: number): boolean {
  // The tired are a step slower, like the old and the bitten.
  const weary = sim.kind[i] === A.Civ && sim.tired[i] >= TIRED ? 1 : 0
  const every = Math.min(BITE_SLOW_MAX, (isOld(sim.age[i]) ? OLD_EVERY : 1) + Math.max(0, sim.bites[i] - 1) + weary)
  return (sim.tick + i) % every === 0
}

// Whoever one carries is set down where one stands.
export function drop(sim: Sim, i: number): void {
  const q = sim.carry[i] - 1
  sim.carry[i] = 0
  if (q >= 0 && sim.state[q] === S.Carried) sim.state[q] = sim.kind[q] === A.Civ ? S.Idle : S.Standby
}

// Spec §8.1: turning disarms, drops whoever is carried, and clears the loot, the fright
// and whatever one was about. In a hospital room one turns strapped to the bed.
export function turn(sim: Sim, i: number): void {
  const c = sim.pos[i]
  // Only a patient lying in a ward bed turns strapped down. Anyone else who turns in the hospital (a visitor, a medic,
  // a zombie the player sets down there) is loose in it: the straps were on the beds, not on the building.
  const strapped = sim.state[i] === S.Quarantine
  if (sim.line[c] && sim.state[i] === S.Hold) sim.line[c] = 0
  drop(sim, i)
  if (sim.kind[i] === A.Fire) sim.hose[c]--
  sim.was[i] = sim.kind[i]
  sim.kind[i] = A.Zombie
  sim.target[i] = c
  sim.infect[i] = sim.aware[i] = sim.fright[i] = sim.cool[i] = sim.stuck[i] = sim.until[i] = sim.stay[i] = 0
  sim.trip[i] = sim.loot[i] = sim.haul[i] = sim.armed[i] = sim.quarry[i] = sim.crime[i] = 0
  // Whatever was wrong with them is wrong no longer: the dead get up whole.
  sim.harm[i] = sim.bleed[i] = 0
  sim.food[i] = ZOMBIE_FOOD
  sim.zed[c]++
  sim.outbreak = true
  const here = roomAt(sim.city, c)
  if (strapped && here !== NONE && sim.city.rooms[here].kind === K.Hospital) {
    sim.state[i] = S.Restrained
    sim.restrained.push(i)
  } else sim.state[i] = S.Wander
  emit(sim, EV.Turned, i)
}

// Harm done to someone, of a cause. True when it is the end of them: dead of it, or, when it is of a bite, up again as one of the dead.
export function harm(sim: Sim, i: number, amount: number, cause: number): boolean {
  if (amount < healthOf(sim, i)) { sim.harm[i] += amount; return false }
  if (cause === CAUSE.Eaten && sim.kind[i] !== A.Zombie && sim.state[i] !== S.Carried) turn(sim, i)
  else die(sim, i, cause)
  return true
}

// A wound: harm at once, and bleeding after (a zombie does not bleed). What it is of is kept, for if they bleed out.
export function wound(sim: Sim, i: number, amount: number, bleeding: number, cause: number): boolean {
  if (sim.kind[i] !== A.Zombie) { sim.bleed[i] = Math.min(BLEED_MOST, sim.bleed[i] + bleeding); sim.cause[i] = cause }
  return harm(sim, i, amount, cause)
}

// A shot that has found its mark. One to the head kills, a zombie too, and how often it is one is the shooter's
// training; anywhere else it wounds, and a zombie takes a few of those. A shotgun's is twice a bullet's. True when it killed.
export function shot(sim: Sim, by: number, at: number, cause: number): boolean {
  if (sim.rng() < (HEADSHOT[sim.kind[by]] ?? HEADSHOT_P)) { die(sim, at, cause); return true }
  return wound(sim, at, sim.kind[by] !== A.Soldier && sim.gun[by] === GUN.Shotgun ? SHOT_HARM * SHOTGUN_HARM : SHOT_HARM, SHOT_BLEED, cause)
}

// Every tick, for the living and the dead who walk: wounds bleed and close, the starving waste, and the rest mend.
// True when it has ended them.
function ail(sim: Sim, i: number): boolean {
  if (sim.kind[i] === A.Zombie) return false
  const beat = sim.tick + i
  if (sim.bleed[i] && beat % BLEED_EVERY === 0) return harm(sim, i, sim.bleed[i]--, sim.cause[i] || CAUSE.Shot)
  const starving = sim.food[i] > 0 && sim.food[i] < STARVING
  if (starving && beat % STARVE_EVERY === 0) return harm(sim, i, 1, CAUSE.Starved)
  if (sim.harm[i] && !sim.bleed[i] && !starving && !sim.burn[i] && beat % MEND_EVERY === 0) sim.harm[i]--
  return false
}

// The slot becomes a body that keeps its place and its name. A gun stays with it; one
// body a cell, so a second landing there frees the first.
export function die(sim: Sim, i: number, cause: number): void {
  const { tile, base } = sim.city
  const c = sim.pos[i], kind = sim.kind[i]
  drop(sim, i)
  if (kind === A.Zombie) sim.zed[c]--
  else if (kind === A.Fire) sim.hose[c]--
  if (sim.line[c] && sim.state[i] === S.Hold) sim.line[c] = 0
  if (--sim.crowd[c] === 0 && tile[c] === T.DoorOpen) setTile(sim, c, T.DoorClosed)
  sim.was[i] = kind
  // What was in the purse goes to the city.
  sim.treasury += sim.money[i]
  sim.money[i] = 0
  sim.kind[i] = A.None
  sim.state[i] = S.Idle
  sim.cause[i] = cause
  // (The fire on them is out with them: a body does not burn on, nor does whoever is given its slot start alight.)
  sim.harm[i] = sim.bleed[i] = sim.burn[i] = 0
  sim.dead++
  sim.toll[cause]++
  sim.armed[i] = sim.armed[i] || kind === A.Police || kind === A.Guard || kind === A.Soldier ? ARMED_BODY : 0
  const under = sim.body[c] - 1
  if (under >= 0) { sim.armed[under] = 0; sim.free.push(under) }
  sim.body[c] = i + 1
  sim.bodies.push(i)
  if (!isDoor(tile[c])) { base[c] = cause === CAUSE.Burned ? CHARCOAL : kind === A.Zombie ? STAIN : STARVED; sim.repaint = true }
}

// Arrival, and what one came for: the shop's shelves, the harvest set down, the loot put
// away at home, the day's wage at work.
function arrive(sim: Sim, i: number): void {
  const trip = sim.trip[i]
  // Come to look (at a scene, or at one's own house burning), one stands and watches; from a zombie one hides.
  sim.state[i] = sim.state[i] === S.Flee && trip !== TRIP.Gawk ? S.Hide : S.Idle
  // The phone comes up only with a view of it, or with a fire big enough to show over the roofs: nobody films a wall.
  if (trip === TRIP.Gawk && (ray(sim, sim.pos[i], sim.zpos[i], false) || sim.blaze.length >= WATCH_FLAMES)) sim.act[i] = ACT.Watch
  sim.target[i] = sim.pos[i]
  sim.stuck[i] = sim.trip[i] = 0
  if (sim.stay[i]) { sim.until[i] = sim.tick + sim.stay[i]; sim.stay[i] = 0 }
  else if (trip) sim.until[i] = 0
  const r = roomAt(sim.city, sim.pos[i])
  if (r === NONE) return
  if (trip === TRIP.Food) { if (r !== sim.home[i]) take(sim, i, r) }
  else if (trip === TRIP.Coffee) { if (sim.city.rooms[r].kind === K.Cafe) buyCoffee(sim, i, r) }
  else if (trip === TRIP.Dine) { if (sim.city.rooms[r].kind === K.Restaurant) sitDown(sim, i, r) }
  else if (trip === TRIP.Deliver) { if (sim.city.rooms[r].kind === K.Shop || sim.kitchens.includes(r)) unloadHaul(sim, i, r) }
  else if (r === sim.home[i]) { if (sim.loot[i]) unload(sim, i) }
  else if (r === sim.work[i]) clockIn(sim, i)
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
  sim.stay[i] = sim.until[i] = sim.stuck[i] = sim.trip[i] = sim.act[i] = 0
  if (here !== NONE && !out) {
    sim.state[i] = S.Hide
    sim.target[i] = c
    return
  }
  if (here === NONE) {
    const edge = toTheEdge(sim, i)
    if (edge !== NONE) { sim.state[i] = S.Flee; sim.target[i] = edge; return }
  }
  // An officer at the scene sends the scared farther off.
  const directed = sim.cordon[bucketOf(c)] > sim.tick
  const h = rooms[home]
  const near = Math.abs(h.x - c % W) + Math.abs(h.y - Math.floor(c / W)) <= (directed ? FLEE_HOME_FAR : FLEE_HOME_R)
  let room = near && home !== here && !sim.roomFire[home] ? home : shelter(sim, c, directed ? SPIRAL_FAR : 1, here === NONE ? NONE : rooms[here].building)
  if (room === NONE) room = home
  sim.state[i] = S.Flee
  sim.target[i] = spot(sim, room, O.None)
}

// Spec §7.7: the scan. A zombie in sight is awareness, an alarm for those near, a full
// fright and a call to the police; the screams of others do for those who see nothing.
function look(sim: Sim, i: number): void {
  const { tile, id } = sim.city
  const c = sim.pos[i], b = bucketOf(c), state = sim.state[i]
  const z = nearest(sim, c, SIGHT[A.Civ], true)
  if (z !== NONE) {
    // The called-up and those breaking in keep on, unless it is close.
    const far = apart(c, sim.pos[z])
    if ((state === S.Muster && far > MUSTER_FLEE) || (state === S.Raid && far > RAID_FLEE)) return
    const fresh = sim.aware[i] === 0
    sim.aware[i] = AWARE_TICKS
    sim.zpos[i] = sim.pos[z]
    sim.seen[i] = sim.tick
    sim.fright[i] = SCARE_MAX
    sim.alarm[b] = sim.tick + ALARM_TICKS
    if (fresh) emit(sim, EV.Scared, i)
    if (!sim.ruin) call(sim, c, i)
    if (state === S.Muster || state === S.Raid) {
      flee(sim, i, true)
      // A raider waits a while before trying the rack again.
      if (state === S.Raid) sim.until[i] = sim.tick + RAID_HOLD
    } else if (fresh && raids(sim, i)) return
    // Seen from where one hid, it is time to break for somewhere else. (Not in the spec: so it is for anyone not
    // already running with a zombie this close; the bitten and the frightened used to walk on, or stand, beside one.)
    else if (fresh || state === S.Hide || (far <= FLEE_NEAR && state !== S.Flee)) flee(sim, i, !fresh)
  } else if (sim.aware[i] === 0 && state !== S.Muster && state !== S.Raid) {
    if (sim.alarm[b] > sim.tick) {
      sim.aware[i] = AWARE_TICKS
      if (!raids(sim, i)) flee(sim, i)
    } else if (sim.cordon[b] > sim.tick && state === S.Going) {
      const t = sim.target[i]
      if (tile[t] === T.Floor && id[t] === sim.home[i]) return
      // Walked into a cordon: turned back home, to stay a while.
      sim.until[i] = sim.tick + CORDON_HOLD
      goHome(sim, i)
    }
  }
}

// Spec §7.1–7.6 on the poll: the pay, the fear, where one ought to be by the clock, the
// fridge and the shops, and now and then a trip.
function poll(sim: Sim, i: number): void {
  sim.fright[i] = Math.max(0, sim.fright[i] - SCARE_FADE)
  const state = sim.state[i]
  if (state === S.Muster || state === S.Raid || state === S.Build) return
  const { city } = sim
  const { tile, obj, rooms, buildings } = city
  const c = sim.pos[i], home = sim.home[i], work = sim.work[i]
  const here = roomAt(city, c), bound = roomAt(city, sim.target[i])
  const now = sim.tick % DAY_TICKS
  const night = isNight(now / TICKS_PER_HOUR)
  if (isOld(sim.age[i]) && sim.rng() < HEART_P) { collapse(sim, i); return }
  if (!night && !sim.ruin && work === NONE && sim.paid[i] !== dayOf(sim.tick)) dawnPay(sim, i)
  // Fear is the worse of the city's and one's own.
  const dread = Math.max(sim.fear, sim.fright[i] / SCARE_MAX)
  const errand = sim.trip[i] === TRIP.Food || sim.trip[i] === TRIP.Deliver
  if (here !== home && bound !== home && !errand && sim.rng() < dread * FEAR_HOME_P) {
    // Out and about, and afraid: home early, to stay a while.
    sim.until[i] = sim.tick + FEAR_HOLD
    goHome(sim, i)
    return
  }
  if (sim.tick < sim.until[i]) return
  if (sim.builder[i] && state === S.Idle && !night && sim.damage.length && takeJob(sim, i)) return
  // Lockdown, ruin, a panic or a fright past the line: home is where one wants to be.
  // (Not in the spec: the city's fear keeps people home only once there is an outbreak to be afraid of. In peace a bad
  // fire or a murder could frighten the whole city indoors for days, and with nobody at work the care homes starved.)
  // (Nor is this: the bitten are in no state for a day's work or a walk, and take to their beds.)
  const sick = sim.infect[i] > 0
  const indoors = sick || sim.locked || sim.ruin || (sim.outbreak && sim.fear >= FEAR_LOCK) || sim.fright[i] > SCARE_HOME
  // Not in the spec: nobody goes to work a day from starving, or too tired to stand. With a long way to go and a slow
  // walk for being tired, a worker could spend every hour between the job and the road, never home long enough to
  // eat or sleep, and starve with food in the fridge and coins in the purse. Such a day is spent at home instead.
  const spent = sim.food[i] < STARVING || sim.tired[i] >= TIRED_MAX
  const working = !night && !indoors && !spent && work !== NONE && now >= sim.wake[i] && now < sim.back[i]
  const want = working ? work : home
  // Nobody is sent into a building that burns, home or work: they wait where they are till it is cold.
  if (here !== want && sim.blaze.length && ablaze(sim, want)) return
  if (bound !== want) {
    // The day's harvest goes to a shop on the way home.
    if (!working && sim.haul[i] > 0 && deliver(sim, i)) return
    // A coffee on the way to work, some mornings.
    if (working && here === home && coffeeRun(sim, i)) return
    // A cook's place is at a stove; a waiter's on the floor; the rest by the kind of room.
    const seat = rooms[want].kind === K.Restaurant ? (isCook(sim, i) ? O.Stove : O.None) : SEAT[rooms[want].kind] ?? O.None
    go(sim, i, spot(sim, want, working ? seat : night || sick ? O.Bed : O.Sofa))
    return
  }
  if (state !== S.Idle) return
  if (working) { if (here === work && !nurse(sim, i) && !lunch(sim, i) && !dineOut(sim, i)) chores(sim, i); return }
  if (here !== home || tile[c] !== T.Floor) return
  if (provide(sim, i, night, indoors)) return
  if (!indoors && dineOut(sim, i)) return
  // Idle thoughts, more of them the more afraid the city is.
  if (sim.rng() < MOOD_P * (1 + 4 * sim.fear)) emit(sim, EV.Mood, i)
  if (night) {
    // Home before dark and standing about: to bed, if one is free.
    if (obj[c] === O.Bed) return
    const bed = spot(sim, home, O.Bed)
    if (obj[bed] === O.Bed) go(sim, i, bed)
    return
  }
  if (indoors || rooms[home].kind === K.Senior || !sim.shops.length) return
  if (sim.rng() >= TRIP_P * (isOld(sim.age[i]) ? OLD_OUT : 1) * (1 - dread)) return
  const shop = sim.shops[Math.floor(sim.rng() * sim.shops.length)]
  sim.until[i] = NEVER
  if (sim.rng() < 0.5) {
    sim.trip[i] = TRIP.Browse
    sim.stay[i] = int(sim.rng, SHOP_STAY)
    go(sim, i, spot(sim, shop, O.None))
    return
  }
  sim.trip[i] = TRIP.Stroll
  sim.stay[i] = ROAM_STAY
  // A stroll: half the time in a park, if the city has one.
  if (sim.parks.length && sim.rng() < 0.5) {
    go(sim, i, spot(sim, sim.parks[Math.floor(sim.rng() * sim.parks.length)], O.None))
    return
  }
  // Else a street cell near the shop's door, or the street at its door.
  const { gates } = buildings[rooms[shop].building]
  const gate = gates[Math.floor(sim.rng() * gates.length)]
  let street = gate
  for (let k = 0; k < STROLL_TRIES; k++) {
    const x = gate % W + int(sim.rng, [-STROLL_R, STROLL_R]), y = Math.floor(gate / W) + int(sim.rng, [-STROLL_R, STROLL_R])
    if (inMap(x, y) && tile[y * W + x] === T.Street) { street = y * W + x; break }
  }
  sim.trip[i] = TRIP.Stroll
  sim.stay[i] = ROAM_STAY
  go(sim, i, street)
}

function walk(sim: Sim, i: number): void {
  const { tile, id } = sim.city
  const c = sim.pos[i], t = sim.target[i], state = sim.state[i]
  if (state === S.Muster || state === S.Raid) {
    if (atRack(sim, c)) armUp(sim, i)
    else if (sim.stuck[i] >= BLOCKED_REPLAN) goHome(sim, i)
    else advance(sim, i)
    return
  }
  // Not in the spec: a diner whose table was taken on the way finds another, or failing that some clear floor, and
  // goes on to it. By the rule below they had "arrived" the moment they were through the door, and ate standing
  // there: a knot of people in the doorway of every busy restaurant.
  if (sim.trip[i] === TRIP.Dine && c !== t && sim.crowd[t] > 0 && tile[c] === T.Floor && tile[t] === T.Floor && id[c] === id[t]) {
    sim.target[i] = spot(sim, id[t], O.Table)
    advance(sim, i)
    return
  }
  // The next step is into fire (a door alight, a room between): nobody stands at the edge of it waiting. Back, and well back.
  // (Seen a few steps ahead, so that they turn before they are beside it.)
  if (sim.blaze.length) {
    for (let k = 0, n = c; k < FIRE_AHEAD && n !== t; k++) {
      const on = hop(sim.route, sim.crowd, n, t)
      if (on === n) break
      if (sim.fire[on]) { keepBack(sim, i, on); return }
      n = on
    }
  }
  // Arrival (spec §5): on the cell, or in its room off a doorstep when the cell is taken. A bunk is not taken by one sleeper.
  // Blocked for too long, one gives up where one stands and thinks again at the next poll.
  if (c === t || sim.stuck[i] >= BLOCKED_REPLAN
    || (sim.crowd[t] > (sim.city.obj[t] === O.Bed && isBunk(sim.city, id[t]) ? 1 : 0) && tile[c] === T.Floor && tile[t] === T.Floor && id[c] === id[t] && !doorstep(tile, c))) {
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
  const held = sim.state[i]
  // On someone's back the clock runs on, but never out; in a ward bed it ends there.
  if (held === S.Carried) { if (sim.infect[i] > 1) sim.infect[i]--; return }
  if (held === S.Quarantine) { ward(sim, i); return }
  if (sim.infect[i] > 0 && --sim.infect[i] === 0) { turn(sim, i); return }
  // An inmate is fed from the prison's canteen, while it has anything to give.
  if (held === S.Jailed) { if (feedInmate(sim, i)) jailed(sim, i); return }
  if (--sim.food[i] <= 0) { die(sim, i, CAUSE.Starved); return }
  if (sim.cup[i] > 0) sim.cup[i]--
  if (sim.food[i] === STARVING) emit(sim, EV.Starving, i)
  // Tiring awake, resting asleep.
  if (asleep(sim, i)) sim.tired[i] = Math.max(0, sim.tired[i] - (sim.city.obj[sim.pos[i]] === O.Bed ? REST_BED : REST_FLOOR))
  else if (sim.tired[i] < TIRED_MAX) sim.tired[i]++
  if (held === S.Down) { if (sim.tick >= sim.until[i]) die(sim, i, sim.hurt[i] ? CAUSE.Burned : CAUSE.Heart); return }
  const beat = sim.tick + i
  if (sim.cool[i] > 0) sim.cool[i]--
  if (beat % SCAN === 0) {
    if (sim.zombies > 0) look(sim, i)
    if (sim.armed[i] || sim.outbreak) arms(sim, i)
    if (sim.kind[i] !== A.Civ) return
    if (sim.soldiers && meetArmy(sim, i)) {
      // The trust gone, a soldier in sight is a zombie in sight. (Not in the spec: to everyone who is not already
      // running, not only to those who had seen nothing yet: by the time the army comes most have, and they stood
      // where they were to be shot. And one with a gun does not run: they close with the soldiers and fire.)
      const fresh = sim.aware[i] === 0
      sim.aware[i] = AWARE_TICKS
      sim.fright[i] = SCARE_MAX
      if (!sim.armed[i] && sim.state[i] !== S.Flee) flee(sim, i, !fresh)
    }
    // Someone looking on leaves when it stops being safe to.
    if (sim.act[i] === ACT.Watch && spectate(sim, i)) return
    if (sim.blaze.length && sim.state[i] !== S.Muster && sim.state[i] !== S.Raid) seeFire(sim, i)
    // A builder frightened off the job gives it back.
    if (sim.quarry[i] && sim.state[i] !== S.Build) dropJob(sim, i)
  }
  if (sim.aware[i] > 0) {
    // Awareness runs out, and the hiding with it; the next poll says where to be.
    if (--sim.aware[i] === 0) {
      if (sim.dread[i] === 2) sim.dread[i] = 0
      if (sim.state[i] === S.Flee) sim.state[i] = S.Going
      else if (sim.state[i] === S.Hide) sim.state[i] = S.Idle
    }
  } else if (beat % POLL === 0) poll(sim, i)
  const state = sim.state[i]
  if (state === S.Going || state === S.Flee || state === S.Muster || state === S.Raid) { if (paced(sim, i)) walk(sim, i) }
  else if (state === S.Build) { if (sim.aware[i] > 0) dropJob(sim, i); else build(sim, i) }
  else if (state === S.Idle && beat % IDLE_SHUFFLE === 0) shuffleStep(sim, i)
}

// Public fear halves every FEAR_HALF ticks.
const FEAR_KEEP = 0.5 ** (1 / FEAR_HALF)

export function step(sim: Sim): void {
  const tick = ++sim.tick
  sim.night = isNight(hourOf(tick))
  rebuild(sim)
  // The canteens' delivery, at six each morning.
  if (tick % DAY_TICKS === SUPPLY_HOUR * TICKS_PER_HOUR) { supply(sim); dues(sim); renurse(sim); relieve(sim) }
  if (tick % DISPATCH_EVERY === 0) {
    rank(sim)
    dispatch(sim)
    sendBrigade(sim)
    command(sim)
  }
  if (tick % FIRE_EVERY === 0) burnTick(sim)
  hive(sim)
  grow(sim)
  sim.fear *= FEAR_KEEP
  while (sim.flashes.length && tick - sim.flashes[2] > FLASH_TICKS) sim.flashes.splice(0, 3)
  while (sim.sprays.length && tick - sim.sprays[2] > SPRAY_TICKS) sim.sprays.splice(0, 3)
  for (let i = 0; i < sim.n; i++) {
    const kind = sim.kind[i]
    if (kind === A.None) continue
    if ((sim.harm[i] || sim.bleed[i] || sim.food[i] < STARVING) && ail(sim, i)) continue
    // Fire next, for every kind: a slot alight may die of it, and a burning person only runs.
    if (sim.burn[i] || sim.fire[sim.pos[i]]) {
      if (alight(sim, i)) continue
      if (sim.burn[i] && kind !== A.Zombie) { frenzy(sim, i); continue }
    }
    if (kind === A.Civ) civilian(sim, i)
    else if (kind === A.Zombie) zombie(sim, i)
    else if (kind === A.Police) officer(sim, i)
    else if (kind === A.Medic) medic(sim, i)
    else if (kind === A.Guard) guard(sim, i)
    else if (kind === A.Fire) firefighter(sim, i)
    else if (kind === A.Soldier) soldier(sim, i)
  }
}
