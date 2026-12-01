// Zombies (docs/spec.md §8): the bite, the hunt, the shamble at doors and walls, the
// hunger, the strains, and the player's hand that puts them in the city.

import { H, NONE, T, W } from './city.ts'
import { int } from './rng.ts'
import { anyoneAt, horde, nearest, rebuild } from './sense.ts'
import { catchFire } from './fire.ts'
import { call } from './police.ts'
import { BITE_BLEED, BITE_HARM, die, emit, flee, moveTo, setTile, turn, wound, wreck } from './sim.ts'
import {
  A, ACT, AWARE_TICKS, BH, BLOCKED_RANDOM, BLOCKED_REPLAN, BW, CAUSE, DOOR_HP, EV, FORCE_AGE, LOSE, RANK_LOCKDOWN, S, SCAN, SCARE_MAX, SIGHT,
  WALL_HP, ZOMBIE_FOOD, bucketOf, inMap, type Sim,
} from './state.ts'

export const INFECT = [150, 450] as const
export const BITE_COOL = 15
export const SHAMBLE_EVERY = 2
export const WANDER_R = 20
export const SIGHT_HUNGRY = 10
// With nobody left alive the clock runs this many times faster.
export const STARVE_FAST = 12
export const BREACH_HORDE = 12
// Not in the spec: the blows that break a window, against a door's 90 and a wall's 900.
export const WINDOW_HP = 30
// Not in the spec: the odds a tick that a zombie standing in furniture smashes it.
export const WRECK_P = 0.03
export const SWARM_NEAR = 6
export const SWARM_ROAM = 30
export const SWARM_STALE = 600
export const SWARM_HUNGER = 0.5
export const SWARM_SPREAD = 7
// The player's zombie lands on the nearest open cell this near the click.
export const PLACE_R = 3
// Draws for a wander target that is not inside a wall.
const WANDER_TRIES = 4
const SIDES = [1, -1, W, -W] as const

// A random cell within r cells of (x, y), kept on the map.
function about(sim: Sim, x: number, y: number, r: number): number {
  const nx = Math.min(W - 1, Math.max(0, Math.round(x) + int(sim.rng, [-r, r])))
  const ny = Math.min(H - 1, Math.max(0, Math.round(y) + int(sim.rng, [-r, r])))
  return ny * W + nx
}

// The swarm's shared heading, picked anew when the horde has reached it or it has gone stale.
export function hive(sim: Sim): void {
  if (!sim.swarm || !sim.zombies) return
  const stale = sim.tick - sim.headingAt >= SWARM_STALE
  const reached = sim.heading !== NONE
    && Math.abs(sim.heading % W - sim.midX) + Math.abs(Math.floor(sim.heading / W) - sim.midY) <= SWARM_NEAR
  if (sim.heading !== NONE && !stale && !reached) return
  sim.heading = about(sim, sim.midX, sim.midY, SWARM_ROAM)
  sim.headingAt = sim.tick
}

// Spec §8.1: a bite infects, a second halves the clock; the bitten run on till they turn.
export function bite(sim: Sim, z: number, v: number): void {
  sim.cool[z] = BITE_COOL
  // For the view: where the bite is, so the zombie is seen to turn on its prey.
  sim.mark[z] = sim.pos[v]
  sim.food[z] = ZOMBIE_FOOD
  sim.bites[v]++
  sim.infect[v] = sim.infect[v] > 0 ? Math.max(1, sim.infect[v] >> 1) : int(sim.rng, INFECT)
  sim.aware[v] = AWARE_TICKS
  sim.fright[v] = SCARE_MAX
  sim.outbreak = true
  emit(sim, EV.Bitten, v)
  // A burning zombie's bite lights the bitten.
  if (sim.burn[z]) catchFire(sim, v)
  if (sim.instant) { turn(sim, v); return }
  // A bite tears: it harms and it bleeds, and bitten to the end of their health they turn there and then.
  if (wound(sim, v, BITE_HARM, BITE_BLEED, CAUSE.Eaten)) return
  // The bitten run, if they are free to.
  if (sim.kind[v] === A.Civ && (sim.state[v] === S.Idle || sim.state[v] === S.Going || sim.state[v] === S.Hide)) flee(sim, v, true)
}

// The scan: prey in sight is chased; with none, the swarm's prey or heading, or one's own wander.
function hunt(sim: Sim, i: number): void {
  const hunger = 1 - sim.food[i] / ZOMBIE_FOOD
  const prey = nearest(sim, sim.pos[i], SIGHT[A.Zombie] + SIGHT_HUNGRY * hunger, false)
  if (prey !== NONE) {
    sim.state[i] = S.Chase
    sim.target[i] = sim.pos[prey]
    sim.seen[i] = sim.tick
    if (sim.swarm) { sim.hivePrey = sim.pos[prey]; sim.hiveSeen = sim.tick }
    return
  }
  // A swarm zombie past half its clock leaves the horde to search alone.
  if (sim.swarm && hunger < SWARM_HUNGER) {
    if (sim.tick - sim.hiveSeen <= LOSE[A.Zombie]) {
      sim.state[i] = S.Chase
      sim.target[i] = sim.hivePrey
    } else if (sim.heading !== NONE) {
      // Each its own cell of a square round the heading.
      const half = SWARM_SPREAD >> 1
      const x = sim.heading % W + i % SWARM_SPREAD - half, y = Math.floor(sim.heading / W) + Math.floor(i / SWARM_SPREAD) % SWARM_SPREAD - half
      sim.state[i] = S.Wander
      sim.target[i] = inMap(x, y) ? y * W + x : sim.heading
    }
    return
  }
  if (sim.state[i] === S.Chase && sim.tick - sim.seen[i] > LOSE[A.Zombie]) {
    sim.state[i] = S.Wander
    sim.target[i] = sim.pos[i]
  }
}

// Not in the spec: a block of holding cells is a cage. Its gate opens to the living; a zombie must break it down.
export const GATE_HP = DOOR_HP
// What a step from c to n meets of a cage: nothing, its bars, or its gate still standing (the cell inside which the
// gate's blows are counted on comes back, plus one).
const BARS = -1
const caged = (sim: Sim, c: number, n: number): number => {
  const a = sim.route.cage[c], b = sim.route.cage[n]
  if (a === b) return 0
  const gate = sim.route.gates[(a || b) - 1]
  if (!((c === gate.inside && n === gate.outside) || (c === gate.outside && n === gate.inside))) return BARS
  return sim.hp[gate.inside] < GATE_HP ? gate.inside + 1 : 0
}

// For the view: what a zombie is pounding at (a door, a window, a wall, the furniture it stands in), till its next step.
function smash(sim: Sim, i: number, at: number): void {
  sim.act[i] = ACT.Smash
  sim.mark[i] = at
  if (at !== sim.pos[i] && sim.hp[at] % POUND_HEARD === 0) heard(sim, at)
}

// Not in the spec: the blows on a door, a window or a wall are heard by those in the rooms behind it. They have not
// seen what is out there, but they know: they are afraid, they hide, and one of them calls the police.
export const POUND_HEARD = 6
function heard(sim: Sim, at: number): void {
  const { tile, id } = sim.city
  const rooms = SIDES.map(way => tile[at + way] === T.Floor ? id[at + way] : NONE).filter(r => r !== NONE)
  if (!rooms.length) return
  const b = bucketOf(at), bx = b % BW, by = Math.floor(b / BW)
  let called = sim.ruin
  // The living of the buckets round the door: a room is seldom more than one across.
  for (let y = Math.max(0, by - 1); y <= Math.min(BH - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(BW - 1, bx + 1); x++) {
    for (let k = sim.bStart[y * BW + x]; k < sim.bSplit[y * BW + x]; k++) {
      const j = sim.bList[k], c = sim.pos[j]
      if (sim.kind[j] !== A.Civ || tile[c] !== T.Floor || !rooms.includes(id[c])) continue
      if (sim.state[j] !== S.Idle && sim.state[j] !== S.Going && sim.state[j] !== S.Hide) continue
      const fresh = sim.aware[j] === 0
      sim.aware[j] = AWARE_TICKS
      sim.fright[j] = SCARE_MAX
      if (fresh) { emit(sim, EV.Scared, j); flee(sim, j) }
      if (!called) { call(sim, at, j); called = true }
    }
  }
}

// One step straight at the target. A shut door in the way is pounded; under lockdown a
// horde wears at a wall; anything else in the way is stepped round, by the blocked rule.
function shamble(sim: Sim, i: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  sim.act[i] = ACT.None
  if (c === sim.target[i]) {
    sim.state[i] = S.Wander
    for (let k = 0; k < WANDER_TRIES; k++) {
      sim.target[i] = about(sim, c % W, Math.floor(c / W), WANDER_R)
      if (tile[sim.target[i]] !== T.Wall) break
    }
    return
  }
  const t = sim.target[i]
  const dx = t % W - c % W, dy = Math.floor(t / W) - Math.floor(c / W)
  const sx = Math.sign(dx), sy = Math.sign(dy) * W
  const xFirst = Math.abs(dx) >= Math.abs(dy)
  let wall = NONE
  for (const way of xFirst ? [sx, sy] : [sy, sx]) {
    // Not straight back over the last sidestep, or the two would go on for ever.
    if (!way || way === -sim.side[i]) continue
    const n = c + way
    if (tile[n] === T.DoorClosed) {
      smash(sim, i, n)
      if (++sim.hp[n] >= DOOR_HP) { setTile(sim, n, T.DoorBroken); sim.damage.push(n) }
      return
    }
    if (tile[n] === T.Wall) {
      // A window gives way to one zombie in a few blows, with no horde and no lockdown needed.
      if (sim.city.window[n]) {
        smash(sim, i, n)
        if (++sim.hp[n] >= WINDOW_HP) { setTile(sim, n, T.Hole); sim.damage.push(n); sim.hp[n] = 0 }
        return
      }
      if (wall === NONE) wall = n
      continue
    }
    // The bars of a cage hold it out, and in. Its gate it pounds like a door, and once that is down, walks through.
    const met = caged(sim, c, n)
    if (met === BARS) continue
    if (met) {
      smash(sim, i, n)
      if (++sim.hp[met - 1] >= GATE_HP) sim.changed.push(met - 1)
      return
    }
    if (sim.crowd[n]) continue
    sim.stuck[i] = sim.side[i] = 0
    moveTo(sim, i, n)
    return
  }
  sim.side[i] = 0
  if (wall !== NONE && sim.rank >= RANK_LOCKDOWN && horde(sim, c) >= BREACH_HORDE) {
    smash(sim, i, wall)
    if (++sim.hp[wall] >= WALL_HP) { setTile(sim, wall, T.Hole); sim.damage.push(wall); sim.outbreak = true; emit(sim, EV.Breach, NONE) }
    return
  }
  if (++sim.stuck[i] >= BLOCKED_REPLAN) {
    sim.stuck[i] = 0
    sim.target[i] = c
  } else if (sim.stuck[i] % BLOCKED_RANDOM === 0) {
    const way = SIDES[Math.floor(sim.rng() * SIDES.length)], n = c + way
    if (tile[n] !== undefined && tile[n] !== T.Wall && tile[n] !== T.DoorClosed && !sim.crowd[n] && !caged(sim, c, n)) {
      sim.side[i] = way
      moveTo(sim, i, n)
    }
  }
}

export function zombie(sim: Sim, i: number): void {
  // The clock runs for every zombie every tick: one shut in an empty home starves there.
  sim.food[i] -= sim.alive ? 1 : STARVE_FAST
  if (sim.food[i] <= 0) { die(sim, i, CAUSE.ZombieStarved); return }
  // Strapped to a ward bed it neither moves nor bites.
  if (sim.state[i] === S.Restrained) return
  const c = sim.pos[i]
  if (sim.cool[i] > 0) sim.cool[i]--
  else {
    // The living on its own cell (it turned in a crowd) or on a cell beside it.
    for (const n of [c, c + 1, c - 1, c + W, c - W]) {
      if (!(sim.crowd[n] > sim.zed[n])) continue
      const v = anyoneAt(sim, n)
      if (v !== NONE) { bite(sim, i, v); break }
    }
  }
  // It does not go round a table: sooner or later it goes through it.
  if ((sim.tick + i) % SCAN === 0) hunt(sim, i)
  if (sim.runner || (sim.tick + i) % SHAMBLE_EVERY === 0) shamble(sim, i)
  if (sim.city.obj[c] && sim.rng() < WRECK_P) { wreck(sim, c); smash(sim, i, c) }
}

// The player's hand: a person on the cell turns on the spot; else a new zombie stands on
// the nearest open cell within PLACE_R. False when there is nowhere, or no slot left.
export function place(sim: Sim, cell: number): boolean {
  const { tile } = sim.city
  rebuild(sim)
  const victim = anyoneAt(sim, cell)
  if (victim !== NONE) { turn(sim, victim); return true }
  if (!sim.free.length && sim.n === sim.kind.length) return false
  let at = NONE
  for (let r = 0; r <= PLACE_R && at === NONE; r++) {
    for (let y = -r; y <= r && at === NONE; y++) for (let x = -r; x <= r; x++) {
      const nx = cell % W + x, ny = Math.floor(cell / W) + y, n = ny * W + nx
      if (Math.max(Math.abs(x), Math.abs(y)) !== r || !inMap(nx, ny)) continue
      // (Never on a burning cell: set down beside a fire, it was put in it and went up at once.)
      if (tile[n] !== T.Wall && tile[n] !== T.DoorClosed && !sim.crowd[n] && !sim.fire[n]) { at = n; break }
    }
  }
  if (at === NONE) return false
  // A slot a medic freed, before a new one.
  const i = sim.free.pop() ?? sim.n++
  sim.bites[i] = sim.burn[i] = 0
  sim.home[i] = sim.work[i] = NONE
  sim.pos[i] = at
  sim.age[i] = int(sim.rng, FORCE_AGE)
  sim.crowd[at]++
  turn(sim, i)
  return true
}

// Zombies at the start: so many of the residents, picked at random, turn where they stand.
export function seedOutbreak(sim: Sim, count: number): void {
  for (let k = 0, tries = 0; k < count && tries < sim.n; tries++) {
    const i = Math.floor(sim.rng() * sim.n)
    if (sim.kind[i] !== A.Civ) continue
    turn(sim, i)
    k++
  }
}
