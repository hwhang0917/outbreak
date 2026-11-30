// The medics (docs/spec.md §9.2), the collapsed they revive (§7.8), the ward, the bodies
// they clear, and the prison guards (§9.3).

import { rota } from './duty.ts'
import { K, NONE, O, T, W } from './city.ts'
import { hop } from './route.ts'
import { int } from './rng.ts'
import { find, nearest, ray, horde } from './sense.ts'
import { advance, die, emit, moveTo, roomAt, shot, spot, turn } from './sim.ts'
import { A, BLOCKED_REPLAN, CAUSE, EV, FORCE_AGE, S, SCAN, SIGHT, apart, type Sim } from './state.ts'
import { RANGE, RESPOND_LINGER, RESPOND_NEAR, SHOT_COOL, call } from './police.ts'
import { RUN_TICKS, reportFire, runFrom } from './fire.ts'
import { ablaze } from './fire.ts'

export const BODY_SAMPLE = 16
export const GIVE_UP = 60
// A wound bleeding this hard or harder is one for the hospital.
const BLEED_GRAVE = 5
export const MEDIC_CLEAR = 6
// Not in the spec: with this many zombies about them indoors, medics leave the building.
export const MEDIC_EVACUATE = 2
export const MEDIC_WAIT = 150
export const HEART_P = 1 / 30000
export const DOWN_TICKS = 300
export const REVIVE_P = 0.3
export const CURE_BEST = 0.6
export const CURE_FLOOR = 0.02
// Not in the spec: a guard walks to another place in the prison this often, each in their own turn.
export const ROUND_EVERY = 240
const ROUND_SPREAD = 37
// A burnt patient's stay in the ward.
export const HEAL_TICKS = 600
// The clock at which a patient's chance is best: the longest an infection runs.
const CURE_CLOCK = 450

function streetCell(sim: Sim): number {
  const { segs } = sim.city
  const s = segs[Math.floor(sim.rng() * segs.length)]
  return (s.y + Math.floor(sim.rng() * s.h)) * W + s.x + Math.floor(sim.rng() * s.w)
}

// Spec §2.5: medics half at the hospital and half in the streets; guards in the prison's rooms.
export function staff(sim: Sim, medics: number, guards: number): void {
  const add = (kind: number, k: number, rooms: number[], out: boolean): void => {
    const i = sim.n++
    sim.kind[i] = kind
    sim.age[i] = int(sim.rng, FORCE_AGE)
    if (rooms.length) sim.home[i] = rooms[k % rooms.length]
    if (out || !rooms.length) {
      sim.pos[i] = sim.target[i] = streetCell(sim)
      sim.state[i] = S.Patrol
    } else {
      sim.pos[i] = sim.target[i] = spot(sim, sim.home[i], O.None)
      sim.state[i] = S.Standby
    }
    sim.crowd[sim.pos[i]]++
  }
  for (let k = 0; k < medics; k++) add(A.Medic, k, sim.hospital, k % 2 === 1)
  if (sim.prison.length) for (let k = 0; k < guards; k++) add(A.Guard, k, sim.prison, false)
  sim.guards0 = sim.prison.length ? guards : 0
}

// A ward bed nobody lies on, or NONE with the hospital full.
function freeBed(sim: Sim): number {
  const { obj, rooms } = sim.city
  for (const r of sim.hospital) {
    const room = rooms[r]
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      if (obj[y * W + x] === O.Ward && sim.crowd[y * W + x] === 0) return y * W + x
    }
  }
  return NONE
}

// Into the ward: the chance of recovery is fixed here, from the clock that is left.
function admit(sim: Sim, i: number): void {
  sim.state[i] = S.Quarantine
  sim.target[i] = sim.pos[i]
  // In a bed the bleeding is stopped. The burnt and the wounded are not infected: they lie HEAL_TICKS and go home.
  if (sim.bleed[i] && !sim.infect[i]) sim.hurt[i] = 1
  sim.bleed[i] = 0
  if (sim.hurt[i]) sim.until[i] = sim.tick + HEAL_TICKS
  sim.cure[i] = Math.max(CURE_FLOOR, CURE_BEST * Math.min(1, sim.infect[i] / CURE_CLOCK))
}

// A patient's tick: the clock runs on in the bed; at its end, recovered or strapped down.
export function ward(sim: Sim, i: number): void {
  if (sim.hurt[i]) {
    if (sim.tick < sim.until[i]) return
    sim.hurt[i] = sim.harm[i] = 0
    sim.until[i] = 0
    sim.state[i] = sim.kind[i] === A.Civ ? S.Idle : S.Standby
    return
  }
  if (sim.infect[i] > 0 && --sim.infect[i] > 0) return
  if (sim.rng() >= sim.cure[i]) { turn(sim, i); return }
  sim.bites[i] = sim.infect[i] = sim.harm[i] = 0
  sim.state[i] = sim.kind[i] === A.Civ ? S.Idle : S.Standby
  emit(sim, EV.Cured, i)
}

// Spec §7.8: down where they stand, with DOWN_TICKS to live and a call to the hospital.
export function collapse(sim: Sim, i: number): void {
  sim.state[i] = S.Down
  sim.target[i] = sim.pos[i]
  sim.until[i] = sim.tick + DOWN_TICKS
  sim.trip[i] = sim.stay[i] = 0
  sim.downs.push(i)
  emit(sim, EV.Collapse, i)
}

// The stain off the ground and the slot free for reuse: the dead are named no more.
function clear(sim: Sim, q: number): void {
  const c = sim.pos[q]
  sim.city.base[c] = sim.ground[c]
  sim.repaint = true
  sim.body[c] = 0
  sim.armed[q] = 0
  sim.free.push(q)
}

const isBody = (sim: Sim, q: number): boolean => sim.kind[q] === A.None && sim.body[sim.pos[q]] === q + 1
// The bitten, and with them the badly wounded: anyone bleeding hard enough to die of it is carried in too.
const isBitten = (sim: Sim, q: number): boolean =>
  (sim.infect[q] > 0 || sim.bleed[q] >= BLEED_GRAVE) && sim.kind[q] !== A.Zombie && sim.kind[q] !== A.None && sim.state[q] !== S.Carried && sim.state[q] !== S.Quarantine

// Back to the hospital, to stand by (after `wait` ticks of keeping clear, when backing off).
function toBase(sim: Sim, i: number, wait = 0): void {
  sim.quarry[i] = 0
  sim.stuck[i] = 0
  sim.until[i] = sim.tick + wait
  // With no hospital, or one that burns, a medic waits in the street.
  if (sim.home[i] === NONE || (sim.blaze.length && ablaze(sim, sim.home[i]))) {
    sim.state[i] = S.Patrol
    sim.target[i] = sim.city.tile[sim.pos[i]] === T.Street ? sim.pos[i] : streetCell(sim)
    sim.until[i] = Math.max(sim.until[i], sim.tick + RESPOND_LINGER)
    return
  }
  sim.state[i] = S.Going
  sim.target[i] = spot(sim, sim.home[i], O.None)
}

function collect(sim: Sim, i: number, q: number): void {
  sim.state[i] = S.Collect
  sim.quarry[i] = q + 1
  sim.stuck[i] = 0
}

// Out of the building by the street door farthest from the zombie, by the ordinary way through its rooms, to wait in
// the street a while before going back.
function evacuate(sim: Sim, i: number): void {
  const { city } = sim
  const c = sim.pos[i]
  if (city.tile[c] !== T.Floor) return
  const gates = city.buildings[city.rooms[city.id[c]].building].gates
  if (!gates.length) return
  sim.state[i] = S.Patrol
  sim.stuck[i] = sim.quarry[i] = 0
  sim.seen[i] = 0
  sim.target[i] = gates.reduce((far, g) => apart(g, sim.zpos[i]) > apart(far, sim.zpos[i]) ? g : far)
  sim.until[i] = sim.tick + MEDIC_WAIT
}

// Not in the spec: a medic does not walk into fire. A cell alight, or any floor of a building that burns.
const hot = (sim: Sim, c: number): boolean => sim.fire[c] > 0 || (sim.city.tile[c] === T.Floor && ablaze(sim, sim.city.id[c]))

// A step on the way, but never the one into the fire: there the medic stands, for as long as it burns, and goes on
// when the way is clear. (Standing so is not being stuck: nothing is given up for it.)
function approach(sim: Sim, i: number): void {
  if (sim.blaze.length && !hot(sim, sim.pos[i]) && hot(sim, hop(sim.route, sim.crowd, sim.pos[i], sim.target[i]))) { sim.stuck[i] = 0; return }
  advance(sim, i)
}

// The scan: what a medic not carrying anyone turns to next.
function decide(sim: Sim, i: number): void {
  const { rooms } = sim.city
  const c = sim.pos[i], state = sim.state[i]
  const here = roomAt(sim.city, c)
  // Not in the spec: a medic who sees a zombie calls the police, and one who sees a fire the brigade.
  if (sim.zombies > 0) { const seen = nearest(sim, c, SIGHT[A.Civ], true); if (seen !== NONE) call(sim, sim.pos[seen], i) }
  reportFire(sim, i)
  // A restrained patient in the room is put down before anything else.
  if (here !== NONE && rooms[here].kind === K.Hospital) {
    for (let k = sim.restrained.length - 1; k >= 0; k--) {
      const z = sim.restrained[k]
      if (roomAt(sim.city, sim.pos[z]) !== here) continue
      sim.restrained.splice(k, 1)
      if (sim.kind[z] !== A.Zombie) continue
      die(sim, z, CAUSE.Sedated)
      emit(sim, EV.Lost, i)
    }
  }
  const q = sim.quarry[i] - 1
  const zombieNear = sim.zombies > 0 && nearest(sim, c, MEDIC_CLEAR, true) !== NONE
  if (zombieNear) {
    // Only the collapsed are gone to with a zombie this near: the rest is dropped, and the medic backs off.
    const keepsOn = state === S.Collect && sim.state[q] === S.Down
    if (!keepsOn && (state === S.Collect || state === S.Respond || state === S.Patrol || state === S.Standby)) toBase(sim, i, MEDIC_WAIT)
    // Already making for the street out of an overrun hospital: on with it.
    if (state === S.Patrol && here !== NONE && sim.city.tile[sim.target[i]] === T.Street) return
    // Not in the spec: and runs, wherever they were: a medic is unarmed, and afraid like anyone.
    if (!keepsOn) {
      sim.zpos[i] = sim.pos[nearest(sim, c, MEDIC_CLEAR, true)]
      sim.seen[i] = sim.tick
      // Indoors with the dead about in numbers there is no running round the wards: out of the building altogether.
      if (here !== NONE && horde(sim, c) >= MEDIC_EVACUATE) evacuate(sim, i)
    }
    return
  }
  // (A wait is a back-off's; a lingering medic at a scene is there to find the bitten.)
  if (state === S.Collect || state === S.Respond || (state !== S.Patrol && sim.tick < sim.until[i])) return
  const sight = SIGHT[A.Medic]
  if ((sim.infected > 0 || sim.dead > 0) && sim.hospital.length && freeBed(sim) !== NONE) {
    const bitten = find(sim, c, sight, j => j !== i && isBitten(sim, j))
    if (bitten !== NONE) { collect(sim, i, bitten); return }
  }
  if (sim.downs.length) {
    const down = find(sim, c, sight, j => sim.state[j] === S.Down)
    if (down !== NONE) { collect(sim, i, down); return }
    if (state === S.Standby) {
      // The nearest off the city's list: one medic a collapse.
      let best = -1, least = Infinity
      for (let k = sim.downs.length - 1; k >= 0; k--) {
        const d = sim.downs[k]
        if (sim.state[d] !== S.Down) { sim.downs.splice(k, 1); if (best > k) best--; continue }
        if (apart(sim.pos[d], c) < least) { least = apart(sim.pos[d], c); best = k }
      }
      if (best >= 0) { collect(sim, i, sim.downs.splice(best, 1)[0]); return }
    }
  }
  if (!sim.bodies.length || (state !== S.Standby && state !== S.Patrol)) return
  let best = NONE, least = Infinity
  for (let k = 0; k < BODY_SAMPLE; k++) {
    const at = Math.floor(sim.rng() * sim.bodies.length), b = sim.bodies[at]
    if (!isBody(sim, b)) { sim.bodies[at] = sim.bodies[sim.bodies.length - 1]; sim.bodies.pop(); if (!sim.bodies.length) break; continue }
    if (apart(sim.pos[b], c) < least) { least = apart(sim.pos[b], c); best = b }
  }
  if (best !== NONE) collect(sim, i, best)
}

// Beside the one gone for: a body is cleared, the collapsed revived or lost, the bitten lifted.
function attend(sim: Sim, i: number, q: number): void {
  if (isBody(sim, q)) {
    clear(sim, q)
    toBase(sim, i)
  } else if (sim.state[q] === S.Down && !sim.hurt[q]) {
    if (sim.rng() < REVIVE_P) {
      sim.state[q] = S.Idle
      sim.until[q] = 0
      emit(sim, EV.Revived, q)
    } else die(sim, q, CAUSE.Heart)
    toBase(sim, i)
  } else {
    sim.state[q] = S.Carried
    sim.carry[i] = q + 1
    sim.quarry[i] = 0
    moveTo(sim, q, sim.pos[i])
    emit(sim, EV.Pickup, q)
    sim.state[i] = S.Carry
    sim.stuck[i] = 0
    const bed = freeBed(sim)
    // With every bed taken, a trolley: anywhere in the medic's own ward.
    sim.target[i] = bed !== NONE ? bed : sim.home[i] !== NONE ? spot(sim, sim.home[i], O.None) : sim.pos[i]
  }
}

function setDown(sim: Sim, i: number): void {
  const q = sim.carry[i] - 1
  sim.carry[i] = 0
  const here = roomAt(sim.city, sim.pos[i])
  if (here !== NONE && sim.city.rooms[here].kind === K.Hospital) admit(sim, q)
  // Not got to a ward: set down to hide where they are.
  else { sim.state[q] = sim.kind[q] === A.Civ ? S.Hide : S.Standby; sim.target[q] = sim.pos[q] }
  toBase(sim, i)
}

export function medic(sim: Sim, i: number): void {
  if (sim.state[i] === S.Quarantine) { ward(sim, i); return }
  if (sim.state[i] !== S.Carried && rota(sim, i)) return
  if (sim.state[i] === S.Carried) { if (sim.infect[i] > 1) sim.infect[i]--; return }
  const c = sim.pos[i]
  if (sim.infect[i] > 0) {
    const here = roomAt(sim.city, c)
    // Bitten in the hospital and not carrying: into a bed at once.
    if (here !== NONE && sim.city.rooms[here].kind === K.Hospital && !sim.carry[i]) { admit(sim, i); return }
    if (--sim.infect[i] === 0) { turn(sim, i); return }
  }
  // The patient may have turned on the medic's back.
  if (sim.carry[i] && sim.state[sim.carry[i] - 1] !== S.Carried) { sim.carry[i] = 0; toBase(sim, i) }
  // Out of a building that burns, whatever brought them in (but for a patient already lifted): the collapsed they
  // were going to is back on the city's list, for when the fire is out.
  if (sim.blaze.length && sim.state[i] !== S.Carry && sim.city.tile[c] === T.Floor && ablaze(sim, sim.city.id[c]) && hot(sim, sim.target[i])) {
    const q = sim.quarry[i] - 1
    if (sim.state[i] === S.Collect && sim.state[q] === S.Down) sim.downs.push(q)
    toBase(sim, i, MEDIC_WAIT)
  }
  if ((sim.tick + i) % SCAN === 0 && sim.state[i] !== S.Carry) decide(sim, i)
  // Running from a zombie seen close, till it has been out of reach a while. (A clock at nought has seen none.)
  // Cornered indoors, with nowhere further to run to, they make for the street instead.
  if (sim.seen[i] > 0 && sim.tick - sim.seen[i] < RUN_TICKS) {
    if (!runFrom(sim, i) && sim.city.tile[c] === T.Floor) evacuate(sim, i)
    return
  }

  const state = sim.state[i], t = sim.target[i]
  if (state === S.Collect) {
    const q = sim.quarry[i] - 1
    // The mark is looked at again every tick: turned, taken by another, or gone.
    if (!(isBody(sim, q) || sim.state[q] === S.Down || isBitten(sim, q))) { toBase(sim, i); return }
    sim.target[i] = sim.pos[q]
    if (apart(c, sim.pos[q]) <= 1) attend(sim, i, q)
    else if (sim.stuck[i] >= GIVE_UP) {
      if (sim.state[q] === S.Down) sim.downs.push(q)
      toBase(sim, i)
    } else approach(sim, i)
  } else if (state === S.Carry) {
    if (c === t || sim.stuck[i] >= BLOCKED_REPLAN) setDown(sim, i)
    else approach(sim, i)
  } else if (state === S.Respond) {
    if (apart(c, t) <= RESPOND_NEAR || sim.stuck[i] >= BLOCKED_REPLAN) {
      sim.state[i] = S.Patrol
      // (Not in the spec: into the building the call came from, where the bitten are, not left standing in the street.)
      const b = sim.mark[i] - 1
      sim.target[i] = b < 0 ? c : spot(sim, sim.city.buildings[b].rooms[Math.floor(sim.rng() * sim.city.buildings[b].rooms.length)], O.None)
      sim.stuck[i] = 0
      sim.until[i] = sim.tick + RESPOND_LINGER
    } else approach(sim, i)
  } else if (state === S.Patrol) {
    if (c !== t && sim.stuck[i] < BLOCKED_REPLAN) { approach(sim, i); return }
    if (sim.tick < sim.until[i]) return
    if (c === t || sim.stuck[i] >= BLOCKED_REPLAN) toBase(sim, i)
    else approach(sim, i)
  } else if (state === S.Going) {
    if (c === t || sim.stuck[i] >= BLOCKED_REPLAN) { sim.state[i] = S.Standby; sim.stuck[i] = 0 }
    else approach(sim, i)
  }
}

// A guard never leaves the prison: shoots a zombie in range on a clear line, and goes
// back in if shoved out.
export function guard(sim: Sim, i: number): void {
  if (sim.state[i] === S.Quarantine) { ward(sim, i); return }
  if (sim.state[i] !== S.Carried && rota(sim, i)) return
  if (sim.infect[i] > 0 && --sim.infect[i] === 0) { turn(sim, i); return }
  if (sim.cool[i] > 0) sim.cool[i]--
  const c = sim.pos[i]
  // A guard who sees a zombie beyond the reach of a shot calls the police too, and one who sees a fire the brigade.
  if ((sim.tick + i) % SCAN === 0) {
    if (sim.zombies > 0) { const seen = nearest(sim, c, SIGHT[A.Civ], true); if (seen !== NONE) call(sim, sim.pos[seen], i) }
    reportFire(sim, i)
  }
  if (sim.zombies > 0 && sim.cool[i] === 0 && (sim.tick + i) % SCAN === 0) {
    const z = nearest(sim, c, RANGE, true)
    if (z !== NONE && ray(sim, c, sim.pos[z], true)) {
      sim.flashes.push(c, sim.pos[z], sim.tick)
      sim.cool[i] = SHOT_COOL
      shot(sim, i, z, CAUSE.Shot)
      emit(sim, EV.Shot, i)
    }
  }
  const here = roomAt(sim.city, c)
  if (here !== NONE && sim.city.rooms[here].kind === K.Prison) {
    // On the rounds: now and then to another place in the prison, round the cells.
    if (c !== sim.target[i] && sim.stuck[i] < BLOCKED_REPLAN) { advance(sim, i); return }
    sim.stuck[i] = 0
    if ((sim.tick + i * ROUND_SPREAD) % ROUND_EVERY === 0) sim.target[i] = spot(sim, sim.prison[Math.floor(sim.rng() * sim.prison.length)], O.None)
    return
  }
  if (sim.city.tile[sim.target[i]] !== T.Floor || c === sim.target[i]) sim.target[i] = spot(sim, sim.home[i], O.None)
  advance(sim, i)
}
