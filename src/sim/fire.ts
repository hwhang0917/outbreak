// Fire (docs/spec.md §7a), the brigade that puts it out (§9.5) and the builders who mend
// what it and the horde leave (§7.5a).

import { rota } from './duty.ts'
import { K, NONE, O, PALETTE, T, W, Z, isDoor, isOpenLot, pack, zoneAt, type City } from './city.ts'
import { hash, int } from './rng.ts'
import { find, nearest } from './sense.ts'
import { CALL_EVERY, advance, die, drop, emit, harm, moveTo, roomAt, setTile, spot, turn } from './sim.ts'
import {
  A, AWARE_TICKS, BH, BLOCKED_REPLAN, BUCKET, BW, CAUSE, EV, TRIP, FORCE_AGE, HUNGRY, RANK_LINES, S, SCAN, SCARE_HOME, SIGHT, SOIL, apart, bucketOf,
  inMap, type Sim,
} from './state.ts'
import { DOWN_TICKS, MEDIC_CLEAR, MEDIC_WAIT, ward } from './medic.ts'
import { KITCHEN_LEFT, KITCHEN_MULT } from './life.ts'
import { CALL_STALE, RESPOND_LINGER, RESPOND_NEAR, call } from './police.ts'

export const FIRE_EVERY = 10
export const FUEL_FLOOR = 45
export const FUEL_DOOR = 30
export const FUEL_WALL = 120
export const SPREAD_P = 0.06
// Not in the spec: open ground burns too. A standing crop and grass (a park's, and the lawns outside downtown) catch
// and burn out quickly, the fire running on from cell to cell faster than it does indoors; bare soil and paving stop
// it. A burning wall lights the grass at its foot, but grass does not light a building.
export const FUEL_CROP = 12
export const FUEL_GRASS = 6
// The ground between a field's rows: stubble and weeds, which carry the fire from one row of crop to the next.
export const FUEL_STUBBLE = 5
export const SPREAD_OPEN_P = 0.14
// The lawns round the houses are short grass, and join one house's wall to the next all through the suburbs: a fire
// creeps across a patch of them and dies, where in a field or a park (which streets bound) it runs. With lawns as
// ready to burn as a crop, one house fire blackened a whole district and doubled a month's dead.
export const SPREAD_LAWN_P = 0.035
export const WALL_TO_LAWN_P = 0.02
export const WALL_CATCH = 0.1
export const EMBER_P = 0.01
// An ember carries from a wall across this many cells of ground at most.
export const EMBER_GAP = 2
// (The spec's one in a thousand a round made a fire most days, and two or three dozen dead of them in a month of
// peace. This is a fire or two a week.)
export const FIRE_P = 0.0003
export const EMPTY_MULT = 3
export const BURN_TICKS = 120
const BURN_HARM = 1
// How long someone whose way is through fire keeps back from it before trying the way again.
const KEEP_BACK = 150
export const CATCH_CELL = 0.02
export const CATCH_P = 0.003
export const FRENZY_EVERY = 15
export const FRENZY_R = 8
export const SCARE_FIRE = 128
export const FIRE_PER_CALL = 4
export const SPRAY_EVERY = 5
export const SPRAY_HIT = 15
export const SPRAY_R = 4
export const SPRAY_REACH = 2
export const SPRAY_TICKS = 4
// Not in the spec: a crew whose building is cold looks this far for another that burns, before standing down.
export const NEXT_FIRE_R = 24
// Not in the spec either: a firefighter who has seen a zombie close runs from it for this many ticks before walking home.
export const RUN_TICKS = 30
// Those who run out of a burning building stand within this many cells of its door to watch.
export const STAND_R = 7
const STAND_TRIES = 8
export const BUILDER_P = 0.1
export const BUILDER_SALT = 11
export const REPAIR_TICKS = 150
export const BUILD_BUDGET = 900
// How far round the cell a builder mends in a burnt park the new turf reaches.
export const TURF_PATCH = 2
const SIDES = [1, -1, W, -W] as const
const CHAR = pack(PALETTE.char)

const isOpen = (t: number): boolean => t === T.Field || t === T.Ground
const fuel = (sim: Sim, c: number): number => {
  const { city } = sim
  const t = city.tile[c]
  if (t === T.Floor) return sim.charred[c] ? 0 : FUEL_FLOOR
  // A farm's field burns all over, the crop longest, till it is black (and can again once it is sown); burnt grass does not burn again.
  if (t === T.Field && city.rooms[city.id[c]].kind === K.Farm) return sim.soil[c] ? 0 : sim.crop[c] ? FUEL_CROP : FUEL_STUBBLE
  if (t === T.Field) return sim.charred[c] ? 0 : FUEL_GRASS
  if (t === T.Ground) return sim.charred[c] || zoneAt(city, c % W, Math.floor(c / W)) === Z.Downtown ? 0 : FUEL_GRASS
  return t === T.Wall ? FUEL_WALL : t === T.DoorClosed || t === T.DoorOpen ? FUEL_DOOR : 0
}
// The building a floor, wall or door cell is part of, or NONE. A farm's field and a park are buildings too, with no
// walls: a fire in one is the brigade's to answer like any other. (A lawn is nobody's, and burns out by itself.)
export const buildingOf = (city: City, c: number): number =>
  city.tile[c] === T.Floor || city.tile[c] === T.Field ? city.rooms[city.id[c]].building : city.tile[c] === T.Wall || isDoor(city.tile[c]) ? city.id[c] : NONE
const cheb = (a: number, b: number): number => Math.max(Math.abs(a % W - b % W), Math.abs(Math.floor(a / W) - Math.floor(b / W)))

// A cell with fuel catches. False when it has none, or burns already.
export function ignite(sim: Sim, c: number): boolean {
  const f = fuel(sim, c)
  if (!f || sim.fire[c]) return false
  if (!sim.blaze.length) emit(sim, EV.Blaze, NONE)
  sim.fire[c] = f
  sim.blaze.push(c)
  sim.bFire[bucketOf(c)]++
  if (sim.city.tile[c] === T.Floor) sim.roomFire[sim.city.id[c]]++
  return true
}

// Off the blaze, put out or burnt out.
function cold(sim: Sim, c: number): void {
  sim.fire[c] = 0
  sim.blaze.splice(sim.blaze.indexOf(c), 1)
  sim.bFire[bucketOf(c)]--
  if (sim.city.tile[c] === T.Floor) sim.roomFire[sim.city.id[c]]--
}

// Every FIRE_EVERY ticks: each burning cell burns down one and may light a neighbour;
// burnt out, a floor is charred, a door broken, a wall a hole. Then, now and then, a new fire.
export function burnTick(sim: Sim): void {
  const { city, blaze, rng } = sim
  const { tile, base, rooms } = city
  for (let k = blaze.length - 1; k >= 0; k--) {
    const c = blaze[k], b = buildingOf(city, c)
    for (const side of SIDES) {
      const n = c + side
      // Open ground: from crop to crop and grass to grass, and from a burning wall or door to the grass beside it.
      if (isOpen(tile[n]) || isOpen(tile[c])) {
        if (!isOpen(tile[n]) || sim.fire[n] || sim.hose[n] || !fuel(sim, n)) continue
        // One farm's fire stops at its boundary: the fields lie side by side, and without this one fire took most of a city's farmland.
        if (tile[n] === T.Field && tile[c] === T.Field && city.id[n] !== city.id[c]) continue
        const lawn = tile[n] === T.Ground
        if (isOpen(tile[c]) ? rng() < (lawn ? SPREAD_LAWN_P : SPREAD_OPEN_P) : (tile[c] === T.Wall || isDoor(tile[c])) && rng() < (lawn ? WALL_TO_LAWN_P : SPREAD_P)) ignite(sim, n)
        continue
      }
      // A cell a firefighter stands on never catches from a neighbour.
      if (!sim.fire[n] && !sim.hose[n] && fuel(sim, n) && buildingOf(city, n) === b) {
        if (rng() < SPREAD_P * (tile[n] === T.Wall ? WALL_CATCH : 1)) ignite(sim, n)
        continue
      }
      // From a wall or a door an ember may reach the wall of the house next door, touching or
      // across a little ground. Never across a street.
      if (tile[c] !== T.Wall && !isDoor(tile[c])) continue
      let m = n
      for (let gap = 0; gap < EMBER_GAP && tile[m] === T.Ground; gap++) m += side
      if (tile[m] === T.Wall && buildingOf(city, m) !== b && !sim.hose[m] && rng() < EMBER_P * WALL_CATCH) ignite(sim, m)
    }
    if (--sim.fire[c] > 0) continue
    cold(sim, c)
    if (isOpen(tile[c])) {
      // The crop is gone and the ground black; a field is sown again by its hands.
      if (tile[c] === T.Field && rooms[city.id[c]].kind === K.Farm) { sim.crop[c] = 0; sim.soil[c] = SOIL.Burnt }
      else {
        sim.charred[c] = 1
        // A park is the builders' to put right: new turf, and the trees and benches replaced. (A lawn stays burnt.)
        if (tile[c] === T.Field) sim.damage.push(c)
      }
      base[c] = CHAR
      sim.repaint = true
      sim.changed.push(c)
      continue
    }
    if (tile[c] === T.Floor) { sim.charred[c] = 1; base[c] = CHAR; sim.repaint = true; sim.changed.push(c) }
    else setTile(sim, c, tile[c] === T.Wall ? T.Hole : T.DoorBroken)
    sim.damage.push(c)
  }
  // One room drawn at random may catch, an empty one more readily.
  const r = Math.floor(rng() * rooms.length), room = rooms[r]
  if (isOpenLot(room.kind)) return
  let empty = true
  for (let y = room.y; y < room.y + room.h && empty; y++) for (let x = room.x; x < room.x + room.w; x++) if (sim.crowd[y * W + x]) { empty = false; break }
  // A kitchen no cook has stood in for a while is a hazard of its own.
  const left = sim.kitchen[room.building] === r && sim.tick - sim.tended[r] > KITCHEN_LEFT
  if (rng() < FIRE_P * (empty ? EMPTY_MULT : 1) * (left ? KITCHEN_MULT : 1)) ignite(sim, (room.y + Math.floor(rng() * room.h)) * W + room.x + Math.floor(rng() * room.w))
}

// A cold slot catches: BURN_TICKS to live. A person drops what they carry and runs.
export function catchFire(sim: Sim, i: number): void {
  if (sim.burn[i]) return
  sim.burn[i] = BURN_TICKS
  emit(sim, EV.Burning, i)
  if (sim.kind[i] === A.Zombie) return
  drop(sim, i)
  if (sim.line[sim.pos[i]] && sim.state[i] === S.Hold) sim.line[sim.pos[i]] = 0
  sim.state[i] = S.Frenzy
  sim.target[i] = sim.pos[i]
  sim.until[i] = sim.stay[i] = sim.trip[i] = sim.quarry[i] = 0
}

// Run first for every slot each tick. A slot on a burning cell catches; one alight burns
// down, lights what it crosses now and then, and dies as charcoal. True when it has died.
export function alight(sim: Sim, i: number): boolean {
  const c = sim.pos[i]
  if (!sim.burn[i]) {
    // A firefighter never catches from the cell underfoot.
    if (sim.fire[c] && sim.kind[i] !== A.Fire) catchFire(sim, i)
    return false
  }
  // Burning costs health every tick, till there is none: a zombie, with more of it, burns the longer.
  if (harm(sim, i, BURN_HARM, CAUSE.Burned)) return true
  if ((sim.tick + i) % SCAN) return false
  if (!sim.hose[c] && sim.rng() < CATCH_CELL) ignite(sim, c)
  if (sim.rng() < CATCH_P) {
    // Every person on or beside its cell, never a zombie.
    const b = bucketOf(c)
    for (let k = sim.bStart[b]; k < sim.bSplit[b]; k++) {
      const j = sim.bList[k]
      if (j !== i && sim.kind[j] !== A.None && sim.kind[j] !== A.Zombie && apart(sim.pos[j], c) <= 1) catchFire(sim, j)
    }
  }
  return false
}

// A burning person runs anywhere and does nothing else: a new place to run to every
// FRENZY_EVERY ticks or on getting there, a step every tick, through anything but a wall.
export function frenzy(sim: Sim, i: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  if (c === sim.target[i] || (sim.tick + i) % FRENZY_EVERY === 0) {
    const x = c % W + int(sim.rng, [-FRENZY_R, FRENZY_R]), y = Math.floor(c / W) + int(sim.rng, [-FRENZY_R, FRENZY_R])
    if (inMap(x, y) && tile[y * W + x] !== T.Wall && tile[y * W + x] !== T.Hole) sim.target[i] = y * W + x
  }
  const t = sim.target[i]
  const dx = t % W - c % W, dy = Math.floor(t / W) - Math.floor(c / W)
  const sx = Math.sign(dx), sy = Math.sign(dy) * W
  for (const way of Math.abs(dx) >= Math.abs(dy) ? [sx, sy] : [sy, sx]) {
    const n = c + way
    if (!way || tile[n] === T.Wall || tile[n] === T.Hole || sim.zed[n] || sim.line[n]) continue
    moveTo(sim, i, n)
    return
  }
}

// Put out by a firefighter: the force is back on duty at once; a resident is down with
// burns, waiting for a medic.
export function douse(sim: Sim, i: number): void {
  sim.burn[i] = 0
  if (sim.kind[i] === A.Zombie) return
  sim.target[i] = sim.pos[i]
  if (sim.kind[i] !== A.Civ) { sim.state[i] = S.Standby; return }
  sim.hurt[i] = 1
  sim.state[i] = S.Down
  sim.until[i] = sim.tick + DOWN_TICKS
  sim.downs.push(i)
}

// The civilian's scan with no zombie in sight: a fire near, walls or no (the smoke is
// seen over the roof), is a fright, a call to the brigade, and for those inside the
// burning building, or whose home burns, the way straight out.
// One step straight away from where a zombie was seen (zpos), taking along whoever is carried. False when there is
// no such step to take: cornered.
export function runFrom(sim: Sim, i: number): boolean {
  const c = sim.pos[i], from = sim.zpos[i]
  let best = NONE, most = apart(c, from)
  for (const side of SIDES) {
    const n = c + side, t = sim.city.tile[n]
    if (t === undefined || t === T.Wall || t === T.Hole || sim.zed[n] || sim.line[n] || sim.fire[n]) continue
    if (apart(n, from) > most) { most = apart(n, from); best = n }
  }
  if (best === NONE) return false
  moveTo(sim, i, best)
  if (sim.carry[i]) moveTo(sim, sim.carry[i] - 1, best)
  return true
}

// The way is through fire. Indoors, one goes to the clear floor of the building farthest from it, in a room that is
// not alight, to wait there out of the way; out of doors, or with nowhere such, a step straight back from it. And for
// KEEP_BACK ticks the way is not tried again: without that they were back at the burning door in a heap, as near
// the fire as they could stand, each time they thought of the street.
export function keepBack(sim: Sim, i: number, fire: number): void {
  const { city } = sim
  const c = sim.pos[i], again = sim.tick < sim.trapped[i]
  sim.trapped[i] = sim.tick + KEEP_BACK
  sim.zpos[i] = fire
  sim.stuck[i] = sim.trip[i] = sim.act[i] = 0
  let best = NONE, most = again ? Infinity : apart(c, fire)
  if (!again && city.tile[c] === T.Floor) {
    for (const r of city.buildings[city.rooms[city.id[c]].building].rooms) {
      if (sim.roomFire[r]) continue
      const room = city.rooms[r]
      for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
        const n = y * W + x
        // (A place to oneself, where there is one: a cell already stood on counts as that much nearer the fire.)
        const far = apart(n, fire) - sim.crowd[n]
        if (city.tile[n] === T.Floor && city.obj[n] === O.None && far > most) { most = far; best = n }
      }
    }
  }
  if (best === NONE) { runFrom(sim, i); sim.target[i] = sim.pos[i]; sim.state[i] = S.Hide; return }
  sim.state[i] = S.Flee
  sim.target[i] = best
}

// The nearest burning cell within sight of someone, or NONE.
function fireSeen(sim: Sim, i: number): number {
  const c = sim.pos[i], cx = c % W, cy = Math.floor(c / W), sight = SIGHT[A.Civ]
  let any = false
  const bx = Math.floor(cx / BUCKET), by = Math.floor(cy / BUCKET), reach = Math.ceil(sight / BUCKET)
  for (let y = Math.max(0, by - reach); y <= Math.min(BH - 1, by + reach) && !any; y++) {
    for (let x = Math.max(0, bx - reach); x <= Math.min(BW - 1, bx + reach); x++) if (sim.bFire[y * BW + x]) { any = true; break }
  }
  if (!any) return NONE
  let at = NONE, least = sight * sight + 1
  for (const f of sim.blaze) {
    const far = (f % W - cx) ** 2 + (Math.floor(f / W) - cy) ** 2
    if (far < least) { least = far; at = f }
  }
  return at
}
// Not in the spec: the services look out for each other. A police officer, a medic or a guard who sees a fire raises
// the brigade's alarm as a resident would (one a bucket every CALL_EVERY).
export function reportFire(sim: Sim, i: number): void {
  if (!sim.blaze.length || sim.ruin) return
  const at = fireSeen(sim, i)
  const b = bucketOf(sim.pos[i])
  if (at === NONE || sim.tick - sim.fireCalled[b] < CALL_EVERY) return
  sim.fireCalled[b] = sim.tick
  sim.alarms.push(at, sim.tick)
  emit(sim, EV.FireCall, i)
}

export function seeFire(sim: Sim, i: number): void {
  const { city } = sim
  const c = sim.pos[i], cx = c % W, cy = Math.floor(c / W), sight = SIGHT[A.Civ]
  // No walk through the burning cells unless some bucket near holds one.
  let any = false
  const bx = Math.floor(cx / BUCKET), by = Math.floor(cy / BUCKET), reach = Math.ceil(sight / BUCKET)
  for (let y = Math.max(0, by - reach); y <= Math.min(BH - 1, by + reach) && !any; y++) {
    for (let x = Math.max(0, bx - reach); x <= Math.min(BW - 1, bx + reach); x++) if (sim.bFire[y * BW + x]) { any = true; break }
  }
  if (!any) return
  let at = NONE, least = sight * sight + 1
  for (const f of sim.blaze) {
    const far = (f % W - cx) ** 2 + (Math.floor(f / W) - cy) ** 2
    if (far < least) { least = far; at = f }
  }
  if (at === NONE) return
  const fresh = sim.aware[i] === 0
  sim.aware[i] = AWARE_TICKS
  sim.zpos[i] = at
  sim.fright[i] = Math.max(sim.fright[i], SCARE_FIRE)
  if (fresh) emit(sim, EV.Fire, i)
  const b = bucketOf(c)
  if (!sim.ruin && sim.tick - sim.fireCalled[b] >= CALL_EVERY) {
    sim.fireCalled[b] = sim.tick
    sim.alarms.push(at, sim.tick)
    emit(sim, EV.FireCall, i)
  }
  // Out of a burning building, whether the fire is news or not; once running, they keep on. And out of a field or a
  // park that burns: a farm hand does not go on hoeing with the crop alight.
  const here = city.tile[c] === T.Floor || city.tile[c] === T.Field ? city.id[c] : NONE
  // (Nor does one who found the way out alight try it again till they have kept back a while.)
  if (here === NONE || sim.state[i] === S.Flee || sim.tick < sim.trapped[i]) return
  if (buildingOf(city, at) !== city.rooms[here].building && !sim.roomFire[sim.home[i]]) return
  // Out to the street, each to a place of their own a little way off, to stand and watch:
  // not all to the one cell by the door, to cower there in a heap.
  const anchor = city.buildings[city.rooms[here].building].anchor
  let stand = anchor
  for (let k = 0; k < STAND_TRIES; k++) {
    const x = anchor % W + int(sim.rng, [-STAND_R, STAND_R]), y = Math.floor(anchor / W) + int(sim.rng, [-STAND_R, STAND_R])
    if (inMap(x, y) && city.tile[y * W + x] === T.Street) { stand = y * W + x; break }
  }
  sim.state[i] = S.Flee
  sim.target[i] = stand
  sim.until[i] = sim.stay[i] = sim.stuck[i] = sim.act[i] = 0
  sim.trip[i] = TRIP.Gawk
}

// Whether any floor of the building a room is in burns: nobody is sent into one.
export function ablaze(sim: Sim, room: number): boolean {
  for (const r of sim.city.buildings[sim.city.rooms[room].building].rooms) if (sim.roomFire[r]) return true
  return false
}

// Spec §9.5: the brigade, a force like the medics, at the fire station's desks and half in the streets.
export function enlistBrigade(sim: Sim, count: number): void {
  const { segs } = sim.city
  for (let k = 0; k < count; k++) {
    const i = sim.n++
    sim.kind[i] = A.Fire
    sim.age[i] = int(sim.rng, FORCE_AGE)
    sim.seen[i] = -RUN_TICKS
    if (sim.firehouse.length) sim.home[i] = sim.firehouse[k % sim.firehouse.length]
    if (k % 2 === 0 && sim.firehouse.length) {
      sim.state[i] = S.Standby
      sim.pos[i] = sim.target[i] = spot(sim, sim.home[i], O.Desk)
    } else {
      const s = segs[Math.floor(sim.rng() * segs.length)]
      sim.pos[i] = sim.target[i] = (s.y + Math.floor(sim.rng() * s.h)) * W + s.x + Math.floor(sim.rng() * s.w)
      sim.state[i] = S.Patrol
    }
    sim.crowd[sim.pos[i]]++
    sim.hose[sim.pos[i]]++
  }
}

// On the dispatcher's beat: the oldest alarm goes to the nearest free firefighters.
export function sendBrigade(sim: Sim): void {
  const { city, alarms } = sim
  while (alarms.length && sim.tick - alarms[1] > CALL_STALE) alarms.splice(0, 2)
  if (sim.ruin) alarms.length = 0
  if (!alarms.length) return
  // Alarms that need nobody are dropped till one does: no building, one cold by now, or
  // one a full crew is already at or on the way to (every bucket in sight of a fire calls it in).
  let building = NONE
  while (alarms.length) {
    building = buildingOf(city, alarms[0])
    let crew = 0
    for (let i = 0; i < sim.n; i++) if (sim.kind[i] === A.Fire && sim.mark[i] === building + 1 && (sim.state[i] === S.Respond || sim.state[i] === S.Douse)) crew++
    if (building !== NONE && crew < FIRE_PER_CALL && sim.blaze.some(f => buildingOf(city, f) === building)) break
    alarms.splice(0, 2)
    building = NONE
  }
  if (building === NONE) return
  const site = city.buildings[building].anchor
  let sent = 0
  for (; sent < FIRE_PER_CALL; sent++) {
    let best = NONE, least = Infinity
    for (let i = 0; i < sim.n; i++) {
      if (sim.kind[i] !== A.Fire || sim.burn[i] || sim.infect[i] > 0) continue
      // On standby, or lingering at a scene gone cold; one backing off from a zombie waits out its time.
      if (sim.state[i] !== S.Patrol && (sim.state[i] !== S.Standby || sim.tick < sim.until[i])) continue
      if (apart(sim.pos[i], site) < least) { least = apart(sim.pos[i], site); best = i }
    }
    if (best === NONE) break
    sim.state[best] = S.Respond
    sim.target[best] = site
    sim.mark[best] = building + 1
    sim.quarry[best] = sim.stuck[best] = 0
  }
  if (sent) alarms.splice(0, 2)
}

function toStation(sim: Sim, i: number, wait = 0): void {
  sim.quarry[i] = sim.stuck[i] = sim.mark[i] = 0
  sim.until[i] = sim.tick + wait
  if (sim.home[i] === NONE) { sim.state[i] = S.Standby; return }
  sim.state[i] = S.Going
  sim.target[i] = spot(sim, sim.home[i], O.Desk)
}

function burst(sim: Sim, i: number, cell: number): void {
  sim.sprays.push(sim.pos[i], cell, sim.tick)
  sim.cool[i] = SPRAY_EVERY
  if (sim.fire[cell] <= SPRAY_HIT) cold(sim, cell)
  else sim.fire[cell] -= SPRAY_HIT
}

// The nearest burning cell of the building, and a cell beside it to stand on (floor, street
// or open ground, not burning): the firefighter's next target. False with the building cold.
function aim(sim: Sim, i: number, building: number): boolean {
  const { city } = sim
  const c = sim.pos[i]
  let at = NONE, least = Infinity
  for (const f of sim.blaze) if (buildingOf(city, f) === building && apart(f, c) < least) { least = apart(f, c); at = f }
  if (at === NONE) return false
  let stand = NONE
  least = Infinity
  for (const side of SIDES) {
    const n = at + side, t = city.tile[n]
    if ((t === T.Floor || t === T.Street || isOpen(t)) && !sim.fire[n] && apart(n, c) < least) { least = apart(n, c); stand = n }
  }
  sim.quarry[i] = at + 1
  sim.target[i] = stand === NONE ? city.buildings[building].anchor : stand
  sim.stuck[i] = 0
  return true
}

export function firefighter(sim: Sim, i: number): void {
  if (sim.state[i] === S.Quarantine) { ward(sim, i); return }
  if (sim.state[i] !== S.Carried && rota(sim, i)) return
  if (sim.state[i] === S.Carried) { if (sim.infect[i] > 1) sim.infect[i]--; return }
  if (sim.infect[i] > 0 && --sim.infect[i] === 0) { turn(sim, i); return }
  if (sim.cool[i] > 0) sim.cool[i]--
  const c = sim.pos[i], scan = (sim.tick + i) % SCAN === 0
  if (scan && sim.cool[i] === 0) {
    // A burning person near comes before anything.
    const p = find(sim, c, SPRAY_R, j => sim.burn[j] > 0)
    if (p !== NONE) {
      sim.sprays.push(c, sim.pos[p], sim.tick)
      sim.cool[i] = SPRAY_EVERY
      douse(sim, p)
      emit(sim, EV.Doused, i)
    }
  }
  if (scan && sim.zombies > 0) {
    // A zombie in sight, however far: the police are called, as a resident would call them.
    const seen = nearest(sim, c, SIGHT[A.Civ], true)
    if (seen !== NONE) call(sim, sim.pos[seen], i)
    const z = seen === NONE ? NONE : nearest(sim, c, MEDIC_CLEAR, true)
    if (z !== NONE) {
      // A zombie this near, whatever they were doing: the alarm goes back on the queue, and they run.
      if (sim.mark[i]) sim.alarms.push(sim.city.buildings[sim.mark[i] - 1].anchor, sim.tick)
      toStation(sim, i, MEDIC_WAIT)
      sim.zpos[i] = sim.pos[z]
      sim.seen[i] = sim.tick
    }
  }
  // Running: straight away from where the zombie was seen, till it has been out of reach a while.
  if (sim.tick - sim.seen[i] < RUN_TICKS) { runFrom(sim, i); return }
  const state = sim.state[i]
  const t = sim.target[i]
  if (state === S.Respond) {
    if (apart(c, t) <= RESPOND_NEAR || sim.stuck[i] >= BLOCKED_REPLAN) { sim.state[i] = S.Douse; sim.quarry[i] = 0; sim.stuck[i] = 0 }
    else advance(sim, i)
  } else if (state === S.Douse) {
    const at = sim.quarry[i] - 1
    if (at < 0 || !sim.fire[at]) {
      if (!scan) return
      if (aim(sim, i, sim.mark[i] - 1)) return
      // The building cold. Another burning near by is gone to at once (a fire next door does
      // not wait for its own alarm); with none, a while more at the scene, then home.
      let next = NONE, least = NEXT_FIRE_R + 1
      for (const f of sim.blaze) if (apart(f, c) < least && buildingOf(sim.city, f) !== NONE) { least = apart(f, c); next = f }
      if (next !== NONE) { sim.mark[i] = buildingOf(sim.city, next) + 1; aim(sim, i, sim.mark[i] - 1); return }
      sim.state[i] = S.Patrol
      sim.target[i] = c
      sim.until[i] = sim.tick + RESPOND_LINGER
      sim.mark[i] = 0
      return
    }
    if (cheb(c, at) <= SPRAY_REACH) { if (sim.cool[i] === 0) burst(sim, i, at) }
    else if (sim.stuck[i] >= BLOCKED_REPLAN) sim.quarry[i] = 0
    else advance(sim, i)
  } else if (state === S.Patrol) {
    if (sim.tick < sim.until[i]) return
    if (c === t || sim.stuck[i] >= BLOCKED_REPLAN) toStation(sim, i)
    else advance(sim, i)
  } else if (state === S.Going) {
    if (c === t || sim.stuck[i] >= BLOCKED_REPLAN) { sim.state[i] = S.Standby; sim.stuck[i] = 0 }
    else advance(sim, i)
  }
}

// A tenth of the office workers are builders, the same ones every run of a seed.
export const isBuilder = (sim: Sim, i: number): boolean =>
  sim.work[i] !== NONE && sim.city.rooms[sim.work[i]].kind === K.Office && hash(sim.city.seed, i, BUILDER_SALT) < BUILDER_P

const damaged = (sim: Sim, c: number): boolean => sim.city.tile[c] === T.Hole || sim.city.tile[c] === T.DoorBroken || sim.charred[c] === 1 || sim.city.obj[c] === O.Debris

// On the poll: an idle builder by day, in peace, takes the nearest damage off the list
// and heads for a place beside it. True when a job is taken.
export function takeJob(sim: Sim, i: number): boolean {
  if (sim.rank >= RANK_LINES || sim.locked || sim.fright[i] >= SCARE_HOME || sim.food[i] < HUNGRY) return false
  const { tile } = sim.city
  const c = sim.pos[i]
  let pick = -1, least = Infinity
  for (let k = sim.damage.length - 1; k >= 0; k--) {
    const d = sim.damage[k]
    // Mended already, or burning again: off the list.
    if (!damaged(sim, d)) { sim.damage.splice(k, 1); if (pick > k) pick--; continue }
    if (apart(d, c) < least) { least = apart(d, c); pick = k }
  }
  if (pick < 0) return false
  const cell = sim.damage[pick]
  let stand = NONE
  least = Infinity
  for (const side of SIDES) {
    const n = cell + side
    if ((tile[n] === T.Floor || tile[n] === T.Street || tile[n] === T.Field) && !sim.fire[n] && apart(n, c) < least) { least = apart(n, c); stand = n }
  }
  // Nowhere to stand by it: left on the list for another day.
  if (stand === NONE) return false
  sim.damage.splice(pick, 1)
  sim.state[i] = S.Build
  sim.quarry[i] = cell + 1
  sim.target[i] = stand
  sim.until[i] = sim.tick + BUILD_BUDGET
  sim.mark[i] = sim.stuck[i] = sim.trip[i] = sim.stay[i] = 0
  return true
}

// The job given back: frightened off it, or out of time.
export function dropJob(sim: Sim, i: number): void {
  if (!sim.quarry[i]) return
  sim.damage.push(sim.quarry[i] - 1)
  sim.quarry[i] = sim.mark[i] = 0
  sim.until[i] = 0
  if (sim.state[i] === S.Build) sim.state[i] = S.Idle
}

// A builder's tick: to the stand, REPAIR_TICKS standing there, then the mend.
export function build(sim: Sim, i: number): void {
  const { city } = sim
  const cell = sim.quarry[i] - 1
  if (sim.tick > sim.until[i] || sim.stuck[i] >= BLOCKED_REPLAN || !damaged(sim, cell)) { dropJob(sim, i); return }
  if (sim.pos[i] !== sim.target[i]) { advance(sim, i); return }
  if (!sim.mark[i]) { sim.mark[i] = 1; sim.cool[i] = REPAIR_TICKS; return }
  if (sim.cool[i] > 0) return
  if (city.tile[cell] === T.Hole) setTile(sim, cell, T.Wall)
  else if (city.tile[cell] === T.DoorBroken) setTile(sim, cell, T.DoorClosed)
  else sim.changed.push(cell)
  // Broken furniture is put back as it was; a fridge comes back empty.
  if (city.obj[cell] === O.Debris) { city.obj[cell] = sim.broken[cell]; sim.broken[cell] = 0 }
  sim.charred[cell] = 0
  sim.hp[cell] = 0
  city.base[cell] = sim.ground[cell]
  // Turf is laid a patch at a time: the burnt cells of the park round the one mended come back with it.
  if (city.tile[cell] === T.Field) for (let dy = -TURF_PATCH; dy <= TURF_PATCH; dy++) for (let dx = -TURF_PATCH; dx <= TURF_PATCH; dx++) {
    const n = cell + dy * W + dx
    if (!sim.charred[n] || city.tile[n] !== T.Field || city.id[n] !== city.id[cell] || sim.fire[n]) continue
    sim.charred[n] = 0
    city.base[n] = sim.ground[n]
    sim.changed.push(n)
  }
  sim.repaint = true
  emit(sim, EV.Rebuilt, i)
  sim.quarry[i] = sim.mark[i] = 0
  sim.until[i] = 0
  sim.state[i] = S.Idle
}
