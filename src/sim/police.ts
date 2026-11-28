// The police (docs/spec.md §9.1) and the danger rank (§10): calls and dispatch, the
// engagement and the shot, the cordon, lines on doors, standby and patrol.

import { K, NONE, O, T, W, isDoor } from './city.ts'
import { int } from './rng.ts'
import { nearest, ray } from './sense.ts'
import { advance, die, moveTo, spot, turn } from './sim.ts'
import {
  A, BH, BLOCKED_REPLAN, BUCKET, BW, CAUSE, FORCE_AGE, LOSE, RANK_LINES, RANK_STATION_EMPTIES, RANK_LOCKDOWN, S, SCAN, SIGHT,
  apart, bucketOf, type Sim,
} from './state.ts'

export const RANGE = 10
export const SHOT_COOL = 30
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
export const DANGER_NAME = ['peaceful', 'minor', 'alert', 'police lines', 'lockdown', 'overrun'] as const

// Spec §2.5: the force is extra slots; half on standby at the station's desks, half on patrol.
export function enlist(sim: Sim, count: number): void {
  for (let k = 0; k < count; k++) {
    const i = sim.n++
    sim.kind[i] = A.Police
    sim.age[i] = int(sim.rng, FORCE_AGE)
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
  if (sim.rank >= RANK_STATION_EMPTIES || sim.home[i] === NONE) { patrol(sim, i); return }
  sim.state[i] = S.Going
  sim.target[i] = spot(sim, sim.home[i], O.Desk)
}

// A scream is a call, one a bucket every CALL_EVERY at most (the caller checks).
export function call(sim: Sim, cell: number): void {
  sim.called[bucketOf(cell)] = sim.tick
  if (sim.calls.length < 2 * MAX_CALLS) sim.calls.push(cell, sim.tick)
}

// Spec §10: the stars from the bitten and the zombies, the lockdown, and the ruin, which stays.
export function rank(sim: Sim): void {
  const count = sim.infected + sim.zombies
  let stars = count || sim.calls.length ? 1 : 0
  for (const from of DANGER_Z) if (count >= from) stars++
  sim.rank = stars
  sim.locked = stars >= RANK_LOCKDOWN
  if (sim.dead + sim.zombies >= RUIN * sim.start) sim.ruin = true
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
  if (building !== NONE && buildings[building].kind !== K.Farm) site = buildings[building].anchor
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
  if (sent) calls.splice(0, 2)
}

function shoot(sim: Sim, i: number, z: number): void {
  sim.flashes.push(sim.pos[i], sim.pos[z], sim.tick)
  sim.cool[i] = SHOT_COOL
  die(sim, z, CAUSE.Shot)
}

// A step straight at a cell over open ground; indoors, over floor and through doors too.
function close(sim: Sim, i: number, t: number): void {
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
      sim.until[i] = sim.tick + LINE_TICKS
      return
    }
  }
  linger(sim, i)
}

export function officer(sim: Sim, i: number): void {
  if (sim.infect[i] > 0 && --sim.infect[i] === 0) { turn(sim, i); return }
  if (sim.cool[i] > 0) sim.cool[i]--
  const { tile } = sim.city
  const c = sim.pos[i], tick = sim.tick

  if ((tick + i) % SCAN === 0) {
    // From the street a zombie indoors is left alone.
    const z = sim.zombies ? nearest(sim, c, SIGHT[A.Police], true, tile[c] !== T.Floor && !isDoor(tile[c])) : NONE
    if (z !== NONE) {
      sim.zpos[i] = sim.pos[z]
      sim.seen[i] = tick
      if (sim.state[i] !== S.Hold) sim.state[i] = S.Engage
      const far = Math.hypot(sim.pos[z] % W - c % W, Math.floor(sim.pos[z] / W) - Math.floor(c / W))
      if (sim.cool[i] === 0 && far <= RANGE && ray(sim, c, sim.pos[z], true)) shoot(sim, i, z)
    } else if (sim.state[i] === S.Engage && tick - sim.seen[i] > LOSE[A.Police]) linger(sim, i)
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
    if (apart(c, sim.zpos[i]) > RANGE) close(sim, i, sim.zpos[i])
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
    if (lingering) return
    if (c === sim.target[i] || sim.stuck[i] >= BLOCKED_REPLAN) offDuty(sim, i)
    else advance(sim, i)
  } else if (state === S.Going) {
    if (c === sim.target[i] || sim.stuck[i] >= BLOCKED_REPLAN) { sim.state[i] = S.Standby; sim.stuck[i] = 0 }
    else advance(sim, i)
  } else if (state === S.Standby && sim.rank >= RANK_STATION_EMPTIES) patrol(sim, i)
}
