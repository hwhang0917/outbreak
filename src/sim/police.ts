// The police (docs/spec.md §9.1) and the danger rank (§10): calls and dispatch, the
// engagement and the shot, the cordon, lines on doors, standby and patrol.

import { rota } from './duty.ts'
import { isDoor, isOpenLot, K, NONE, O, T, W } from './city.ts'
import { hash, int } from './rng.ts'
import { horde, nearest, ray } from './sense.ts'
import { CALL_EVERY, advance, die, emit, flee, go, moveTo, shot, spot, turn } from './sim.ts'
import { find } from './sense.ts'
import { callUp } from './armory.ts'
import { CRIME_MURDER } from './life.ts'
import { ablaze, reportFire } from './fire.ts'
import { ward } from './medic.ts'
import {
  A, BH, BLOCKED_REPLAN, BUCKET, BW, CAUSE, DAY_TICKS, EV, FORCE_AGE, LOSE, POLL, RANK_LINES, RANK_OVERRUN, RANK_STATION_EMPTIES,
  RANK_LOCKDOWN, S, SCAN, NEVER, SCARE_HOME, SIGHT, TRIP, apart, bucketOf, inMap, type Sim,
  GUN, MENACE_BREAK, SHOTGUN_COOL, SHOTGUN_RANGE, SHOTGUN_SHARE, SHOTGUN_SPREAD,
} from './state.ts'

export const RANGE = 10
export const SHOT_COOL = 30
const GUN_SALT = 10
// How near a shotgun's mark another zombie must stand to be caught by it.
const SPREAD_R = 2
export const MAX_CALLS = 64
export const CALL_STALE = 900
export const RESPOND_NEAR = 2
export const RESPOND_LINGER = 450
export const OFFICERS_PER_CALL = 3
export const LINE_TICKS = 900
export const CORDON_R = 2
export const CORDON_TICKS = 30
// The bitten and the zombies together that make each star after the first.
export const DANGER_Z = [5, 20, 100, 500] as const
// Dead and undead as a share of the starting people at which the society is done for.
export const RUIN = 0.9
export const CURIOUS_R = 5
export const CURIOUS_P = 0.12
export const GAWK_R = 6
export const GAWK_STAY = 600
// Not in the spec: how many come to look at a small thing, how many more for each zombie about and for every so many
// cells alight, and the most that ever come.
export const GAWK_FEW = 3
export const GAWK_PER_ZOMBIE = 2
export const GAWK_PER_FLAMES = 4
export const GAWK_MOST = 24
// And when looking on is no longer safe: so many zombies about, or so many cells alight within so far of what is watched.
export const GAWK_FLEE_ZOMBIES = 3
export const GAWK_FLEE_FLAMES = 10
export const GAWK_FLEE_R = 12
// Those who back off from a fire that has grown go at least this far from it, and try this many places.
export const BACK_OFF = [14, 22] as const
const BACK_TRIES = 8
export const BEAT_EVERY = 900
export const JAIL_TICKS = DAY_TICKS
// The prison break is on when the live guards fall under this share of those it opened with.
export const GUARD_HOLD = 0.5
export const BREAK_P = 0.3
// Draws for a street cell to gawk from.
const GAWK_TRIES = 6
// Officers' beats are spread over the BEAT_EVERY by slot.
const BEAT_SPREAD = 37
export const DANGER_NAME = ['peaceful', 'minor', 'alert', 'police lines', 'lockdown', 'overrun'] as const

// Spec §2.5: the force is extra slots; half on standby at the station's desks, half on patrol.
export function enlist(sim: Sim, count: number): void {
  for (let k = 0; k < count; k++) {
    const i = sim.n++
    sim.kind[i] = A.Police
    sim.age[i] = int(sim.rng, FORCE_AGE)
    // One officer in four carries a shotgun: by the slot, so the dice are left as they were.
    sim.gun[i] = hash(sim.city.seed, i, GUN_SALT) < SHOTGUN_SHARE ? GUN.Shotgun : GUN.Pistol
    if (sim.station.length) sim.home[i] = sim.station[k % sim.station.length]
    if (k % 2 === 0 && sim.station.length) {
      sim.state[i] = S.Standby
      sim.pos[i] = sim.target[i] = spot(sim, sim.home[i], O.Desk)
    } else {
      sim.pos[i] = streetCell(sim)
      patrol(sim, i)
    }
    sim.crowd[sim.pos[i]]++
  }
}

function streetCell(sim: Sim): number {
  const { segs } = sim.city
  const s = segs[Math.floor(sim.rng() * segs.length)]
  return (s.y + Math.floor(sim.rng() * s.h)) * W + s.x + Math.floor(sim.rng() * s.w)
}

function patrol(sim: Sim, i: number): void {
  sim.state[i] = S.Patrol
  sim.until[i] = 0
  sim.target[i] = streetCell(sim)
}

// Holding the spot a while, on patrol, with nothing in sight.
function linger(sim: Sim, i: number): void {
  sim.state[i] = S.Patrol
  sim.until[i] = sim.tick + RESPOND_LINGER
  sim.target[i] = sim.pos[i]
}

// Nothing to do: back to the station while the city is quiet, else out on patrol.
function offDuty(sim: Sim, i: number): void {
  sim.stuck[i] = 0
  // Not back into a station that burns.
  if (sim.rank >= RANK_STATION_EMPTIES || sim.home[i] === NONE || (sim.blaze.length && ablaze(sim, sim.home[i]))) { patrol(sim, i); return }
  sim.state[i] = S.Going
  sim.target[i] = spot(sim, sim.home[i], O.Desk)
}

// An onlooker's look round: whether what they came to see has grown too dangerous to stand by. True when they have left.
export function spectate(sim: Sim, i: number): boolean {
  const { tile } = sim.city
  const c = sim.pos[i], at = sim.zpos[i]
  // The dead about in numbers, or the police drawing lines: home, at a run.
  if (sim.rank >= RANK_LINES || horde(sim, c) >= GAWK_FLEE_ZOMBIES) { flee(sim, i, true); return true }
  if (!sim.blaze.length) return false
  let flames = 0
  for (const f of sim.blaze) if (apart(f, at) <= GAWK_FLEE_R) flames++
  if (flames < GAWK_FLEE_FLAMES) return false
  // The fire has grown: back along the street, well clear of it, to stand there with the phone put away.
  const ax = at % W, ay = Math.floor(at / W)
  for (let k = 0; k < BACK_TRIES; k++) {
    const far = int(sim.rng, BACK_OFF), turn = sim.rng() * Math.PI * 2
    const x = Math.round(ax + Math.cos(turn) * far), y = Math.round(ay + Math.sin(turn) * far)
    if (!inMap(x, y) || tile[y * W + x] !== T.Street) continue
    sim.act[i] = sim.trip[i] = sim.stay[i] = sim.stuck[i] = 0
    sim.until[i] = 0
    sim.state[i] = S.Flee
    sim.target[i] = y * W + x
    return true
  }
  return false
}

// A call to the police, one a bucket every CALL_EVERY at most. The idle and unafraid
// nearby may come to look (spec §7.9).
export function call(sim: Sim, cell: number, by = NONE): void {
  const { tile } = sim.city
  const b = bucketOf(cell)
  if (sim.tick - sim.called[b] < CALL_EVERY) return
  sim.called[b] = sim.tick
  if (sim.calls.length >= 2 * MAX_CALLS) return
  sim.calls.push(cell, sim.tick)
  emit(sim, EV.Called, by)
  const bx = b % BW, by0 = Math.floor(b / BW)
  // A small thing draws two or three; a horde, or a building well alight, a crowd.
  let room = GAWK_FEW + GAWK_PER_ZOMBIE * horde(sim, cell) + Math.floor(sim.blaze.length / GAWK_PER_FLAMES)
  if (room > GAWK_MOST) room = GAWK_MOST
  for (let y = Math.max(0, by0 - CURIOUS_R); y <= Math.min(BH - 1, by0 + CURIOUS_R); y++) {
    for (let x = Math.max(0, bx - CURIOUS_R); x <= Math.min(BW - 1, bx + CURIOUS_R); x++) {
      for (let k = sim.bStart[y * BW + x]; k < sim.bSplit[y * BW + x]; k++) {
        const j = sim.bList[k]
        if (room <= 0) return
        if (sim.kind[j] !== A.Civ || sim.state[j] !== S.Idle || sim.aware[j] > 0 || sim.fright[j] > SCARE_HOME || sim.tick < sim.until[j]) continue
        if (sim.locked || sim.rng() >= CURIOUS_P * (1 - Math.max(sim.fear, sim.fright[j] / 255))) continue
        for (let t = 0; t < GAWK_TRIES; t++) {
          const gx = cell % W + int(sim.rng, [-GAWK_R, GAWK_R]), gy = Math.floor(cell / W) + int(sim.rng, [-GAWK_R, GAWK_R])
          // Somewhere in the street with a view of it: nobody comes to look at the outside of a wall.
          if (!inMap(gx, gy) || tile[gy * W + gx] !== T.Street || !ray(sim, gy * W + gx, cell, false)) continue
          room--
          sim.trip[j] = TRIP.Gawk
          // What they have come to look at: where the call came from. They face it when they get there.
          sim.zpos[j] = cell
          sim.stay[j] = GAWK_STAY
          sim.until[j] = NEVER
          go(sim, j, gy * W + gx)
          emit(sim, EV.Gawk, j)
          break
        }
      }
    }
  }
}

// Spec §10: the stars from the bitten and the zombies, the lockdown, and the ruin, which stays.
export function rank(sim: Sim): void {
  const count = sim.infected + sim.zombies
  let stars = count || sim.calls.length ? 1 : 0
  for (const from of DANGER_Z) if (count >= from) stars++
  sim.rank = stars
  sim.locked = stars >= RANK_LOCKDOWN
  if (sim.dead + sim.zombies >= RUIN * sim.start) sim.ruin = true
  // The prison break: the guards fallen under half, or the city overrun.
  sim.breakOut = sim.guards0 > 0 && (sim.guards < GUARD_HOLD * sim.guards0 || stars >= RANK_OVERRUN)
  callUp(sim)
}

// An inmate's tick: fed, and let out when the time is served and no lockdown holds; or
// out through the gate when the guards have fallen.
export function jailed(sim: Sim, i: number): void {
  const out = sim.tick >= sim.until[i] && !sim.locked
  // Out through the gate with the guards fallen; or, for one of the prison's own, a try at it while they still stand,
  // once the police are drawing lines: the more dangerous the likelier.
  const poll = (sim.tick + i) % POLL === 0
  const broke = poll && ((sim.breakOut && sim.rng() < BREAK_P) || (sim.menace[i] > 0 && sim.outbreak && sim.rank >= RANK_LINES && sim.rng() < MENACE_BREAK[sim.menace[i]]))
  if (!out && !broke) return
  sim.state[i] = S.Idle
  sim.crime[i] = 0
  sim.until[i] = 0
  if (broke) emit(sim, EV.Break, i)
}

// Wanted on sight: anyone with a loot bag, and a born criminal with a murder to answer for.
const wanted = (sim: Sim, j: number): boolean =>
  sim.kind[j] === A.Civ && sim.state[j] !== S.Carried && sim.state[j] !== S.Jailed && (sim.loot[j] > 0 || (sim.crook[j] === 2 && sim.crime[j] === CRIME_MURDER))

// To the cells with the arrested: the prison's, or the station's when the city has no prison.
function book(sim: Sim, i: number, w: number): void {
  const cells = sim.prison.length ? sim.prison : sim.station
  sim.armed[w] = 0
  sim.state[w] = S.Carried
  sim.carry[i] = w + 1
  sim.quarry[i] = 0
  moveTo(sim, w, sim.pos[i])
  emit(sim, EV.Arrested, w)
  sim.state[i] = S.Carry
  sim.stuck[i] = 0
  sim.target[i] = cells.length ? spot(sim, cells[Math.floor(sim.rng() * cells.length)], O.Cell) : sim.pos[i]
}

// The sentence by the crime and the record; with the cells full, set down at the door.
function lockUp(sim: Sim, i: number): void {
  const w = sim.carry[i] - 1
  sim.carry[i] = 0
  if (sim.city.obj[sim.pos[i]] === O.Cell) {
    sim.state[w] = S.Jailed
    sim.target[w] = sim.pos[w]
    // This conviction counts: a day for a shop looted, and a day more for each one before.
    sim.record[w]++
    sim.until[w] = sim.tick + JAIL_TICKS * (Math.max(1, sim.crime[w]) + sim.record[w] - 1)
    sim.loot[w] = sim.trip[w] = sim.stay[w] = 0
  } else sim.state[w] = S.Idle
  offDuty(sim, i)
}

// The oldest standing call goes to the nearest free officers.
export function dispatch(sim: Sim): void {
  const { tile, id, rooms, buildings } = sim.city
  const { calls } = sim
  while (calls.length && sim.tick - calls[1] > CALL_STALE) calls.splice(0, 2)
  if (sim.ruin) calls.length = 0
  if (!calls.length) return
  // A call from inside a building is answered at the street outside its main door.
  const from = calls[0]
  const building = tile[from] === T.Floor ? rooms[id[from]].building : isDoor(tile[from]) || tile[from] === T.Wall ? id[from] : NONE
  let site = from
  if (building !== NONE && !isOpenLot(buildings[building].kind)) site = buildings[building].anchor
  // From a yard or a field, the street nearest it.
  else while (tile[site] !== T.Street && sim.route.toStreet[site] !== NONE) site = sim.route.toStreet[site]
  const want = sim.rank >= RANK_LINES ? OFFICERS_PER_CALL : Math.max(1, sim.rank)
  let sent = 0
  for (; sent < want; sent++) {
    let best = NONE, least = Infinity
    for (let i = 0; i < sim.n; i++) {
      if (sim.kind[i] !== A.Police || sim.infect[i] > 0 || sim.tick < sim.until[i]) continue
      if (sim.state[i] !== S.Standby && sim.state[i] !== S.Patrol) continue
      const far = apart(sim.pos[i], site)
      if (far < least) { least = far; best = i }
    }
    if (best === NONE) break
    sim.state[best] = S.Respond
    sim.target[best] = site
    sim.mark[best] = building + 1
    sim.stuck[best] = 0
  }
  if (!sent) return
  calls.splice(0, 2)
  // And the nearest free medic with them.
  let medic = NONE, least = Infinity
  for (let i = 0; i < sim.n; i++) {
    if (sim.kind[i] !== A.Medic || sim.infect[i] > 0 || sim.tick < sim.until[i] || (sim.state[i] !== S.Standby && sim.state[i] !== S.Patrol)) continue
    if (apart(sim.pos[i], site) < least) { least = apart(sim.pos[i], site); medic = i }
  }
  if (medic === NONE) return
  sim.state[medic] = S.Respond
  sim.target[medic] = site
  sim.mark[medic] = building + 1
  sim.stuck[medic] = 0
}

// How far the weapon in hand reaches and how long till it can be fired again, as shares of a pistol's.
export const reach = (sim: Sim, i: number): number => sim.gun[i] === GUN.Shotgun ? SHOTGUN_RANGE : 1
export const wait = (sim: Sim, i: number): number => sim.gun[i] === GUN.Shotgun ? SHOTGUN_COOL : 1
// A shotgun's spread: the zombies standing by its mark, in sight of whoever fired, go down with it.
export function spread(sim: Sim, i: number, at: number): void {
  if (sim.gun[i] !== GUN.Shotgun) return
  for (let k = 0; k < SHOTGUN_SPREAD; k++) {
    const z = nearest(sim, at, SPREAD_R, true)
    if (z === NONE || !ray(sim, sim.pos[i], sim.pos[z], false)) return
    sim.flashes.push(sim.pos[i], sim.pos[z], sim.tick)
    shot(sim, i, z, CAUSE.Shot)
  }
}
function shoot(sim: Sim, i: number, z: number): void {
  const at = sim.pos[z]
  sim.flashes.push(sim.pos[i], at, sim.tick)
  sim.cool[i] = Math.round(SHOT_COOL * wait(sim, i))
  shot(sim, i, z, CAUSE.Shot)
  spread(sim, i, at)
  emit(sim, EV.Shot, i)
}

// A step straight at a cell over open ground; indoors, over floor and through doors too.
export function close(sim: Sim, i: number, t: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  const inside = tile[c] === T.Floor || isDoor(tile[c])
  const dx = t % W - c % W, dy = Math.floor(t / W) - Math.floor(c / W)
  const sx = Math.sign(dx), sy = Math.sign(dy) * W
  for (const way of Math.abs(dx) >= Math.abs(dy) ? [sx, sy] : [sy, sx]) {
    const n = c + way, k = tile[n]
    if (!way || sim.zed[n] || sim.line[n]) continue
    if (k === T.Street || k === T.Ground || k === T.Field || (inside && (k === T.Floor || isDoor(k)))) { moveTo(sim, i, n); return }
  }
}

// At the scene of a call: from three stars a line on a free door of the building it came
// from, else the spot is held a while.
function atScene(sim: Sim, i: number): void {
  const { buildings } = sim.city
  sim.stuck[i] = 0
  if (sim.rank >= RANK_LINES && sim.mark[i]) {
    const door = buildings[sim.mark[i] - 1].doors.find(d => !sim.line[d])
    if (door !== undefined) {
      sim.state[i] = S.Hold
      sim.target[i] = door
      emit(sim, EV.Line, i)
      sim.until[i] = sim.tick + LINE_TICKS
      return
    }
  }
  linger(sim, i)
  search(sim, i)
}

// Not in the spec, which leaves an officer standing in the street outside a building for as long as the call holds:
// with a zombie indoors that was every officer at the scene doing nothing. They go in, and look in a room at a time.
export const SEARCH_PAUSE = 40
export const SEARCH_R = 24
function search(sim: Sim, i: number): void {
  const b = sim.mark[i] - 1
  // Only the building at hand: an officer who lost a zombie streets away is not sent back to an old call.
  if (b < 0 || apart(sim.pos[i], sim.city.buildings[b].anchor) > SEARCH_R) return
  const { rooms } = sim.city.buildings[b]
  sim.target[i] = spot(sim, rooms[Math.floor(sim.rng() * rooms.length)], O.None)
  sim.stuck[i] = 0
}

export function officer(sim: Sim, i: number): void {
  if (sim.state[i] === S.Quarantine) { ward(sim, i); return }
  if (sim.state[i] !== S.Carried && rota(sim, i)) return
  if (sim.state[i] === S.Carried) { if (sim.infect[i] > 1) sim.infect[i]--; return }
  if (sim.infect[i] > 0 && --sim.infect[i] === 0) { turn(sim, i); return }
  // Out of a burning building: an officer standing by, or just back, takes to the street.
  if (sim.blaze.length && (sim.state[i] === S.Standby || sim.state[i] === S.Going) && sim.city.tile[sim.pos[i]] === T.Floor && ablaze(sim, sim.city.id[sim.pos[i]])) patrol(sim, i)
  // The arrested may have turned on the officer's back.
  if (sim.carry[i] && sim.state[sim.carry[i] - 1] !== S.Carried) { sim.carry[i] = 0; offDuty(sim, i) }
  if (sim.cool[i] > 0) sim.cool[i]--
  const { tile } = sim.city
  const c = sim.pos[i], tick = sim.tick

  if ((tick + i) % SCAN === 0) {
    // An officer who sees a fire raises the brigade's alarm.
    reportFire(sim, i)
    // From the street a zombie indoors is left alone.
    const z = sim.zombies ? nearest(sim, c, SIGHT[A.Police], true, tile[c] !== T.Floor && !isDoor(tile[c])) : NONE
    if (z !== NONE) {
      sim.zpos[i] = sim.pos[z]
      sim.seen[i] = tick
      if (sim.state[i] !== S.Hold) sim.state[i] = S.Engage
      const far = Math.hypot(sim.pos[z] % W - c % W, Math.floor(sim.pos[z] / W) - Math.floor(c / W))
      if (sim.cool[i] === 0 && far <= RANGE * reach(sim, i) && ray(sim, c, sim.pos[z], true)) shoot(sim, i, z)
    } else if (sim.state[i] === S.Engage && tick - sim.seen[i] > LOSE[A.Police]) linger(sim, i)
    else if (!sim.ruin && !sim.carry[i] && sim.tick >= sim.until[i] && (sim.state[i] === S.Patrol || sim.state[i] === S.Going)) {
      // On patrol or on the way back, with no zombie about: the wanted are taken in.
      const w = find(sim, c, SIGHT[A.Police], j => wanted(sim, j))
      if (w !== NONE) { sim.state[i] = S.Collect; sim.quarry[i] = w + 1; sim.stuck[i] = 0 }
    }
  }

  const state = sim.state[i]
  const lingering = state === S.Patrol && tick < sim.until[i]
  if (state === S.Engage || state === S.Hold || lingering) {
    // The cordon: the buckets round an officer at a scene.
    const bx = Math.floor(c % W / BUCKET), by = Math.floor(Math.floor(c / W) / BUCKET)
    for (let y = Math.max(0, by - CORDON_R); y <= Math.min(BH - 1, by + CORDON_R); y++) {
      for (let x = Math.max(0, bx - CORDON_R); x <= Math.min(BW - 1, bx + CORDON_R); x++) sim.cordon[y * BW + x] = tick + CORDON_TICKS
    }
  }

  if (state === S.Engage) {
    if (apart(c, sim.zpos[i]) > RANGE * reach(sim, i)) close(sim, i, sim.zpos[i])
  } else if (state === S.Collect) {
    const w = sim.quarry[i] - 1
    if (!wanted(sim, w) || sim.stuck[i] >= BLOCKED_REPLAN) { sim.quarry[i] = 0; offDuty(sim, i); return }
    sim.target[i] = sim.pos[w]
    if (apart(c, sim.pos[w]) <= 1) book(sim, i, w)
    else advance(sim, i)
  } else if (state === S.Carry) {
    if (c === sim.target[i] || sim.stuck[i] >= BLOCKED_REPLAN) lockUp(sim, i)
    else advance(sim, i)
  } else if (state === S.Respond) {
    if (apart(c, sim.target[i]) <= RESPOND_NEAR || sim.stuck[i] >= BLOCKED_REPLAN) atScene(sim, i)
    else advance(sim, i)
  } else if (state === S.Hold) {
    if (c !== sim.target[i]) {
      // Someone else got to the door first, or there is no getting there.
      if (sim.line[sim.target[i]] || sim.stuck[i] >= BLOCKED_REPLAN) linger(sim, i)
      else advance(sim, i)
      return
    }
    sim.line[c] = 1
    // The line holds while there are screams about.
    if (sim.alarm[bucketOf(c)] > tick) sim.until[i] = tick + LINE_TICKS
    if (tick >= sim.until[i]) {
      sim.line[c] = 0
      offDuty(sim, i)
    }
  } else if (state === S.Patrol) {
    if (lingering) {
      // At a scene: on through the building the call came from, with a moment's look about in each room.
      if (c !== sim.target[i] && sim.stuck[i] < BLOCKED_REPLAN) advance(sim, i)
      else if ((tick + i) % SEARCH_PAUSE === 0) search(sim, i)
      return
    }
    if (c === sim.target[i] || sim.stuck[i] >= BLOCKED_REPLAN) offDuty(sim, i)
    else advance(sim, i)
  } else if (state === S.Going) {
    if (c === sim.target[i] || sim.stuck[i] >= BLOCKED_REPLAN) { sim.state[i] = S.Standby; sim.stuck[i] = 0 }
    else advance(sim, i)
  } else if (state === S.Standby) {
    // The station empties from two stars; in peace a beat now and then, watching on the way back.
    if (sim.rank >= RANK_STATION_EMPTIES || (tick + i * BEAT_SPREAD) % BEAT_EVERY === 0) patrol(sim, i)
  }
}
