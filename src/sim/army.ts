// The military dispatch (docs/spec.md §9.4): the convoy, the squads and their sweep,
// what the people make of them, and the two ways it ends.

import { H, NONE, O, RING_W, T, W, Z, zoneAt } from './city.ts'
import { int } from './rng.ts'
import { find, nearest, ray } from './sense.ts'
import { advance, die, emit, go, shot, spot, turn } from './sim.ts'
import { A, BH, BLOCKED_REPLAN, BUCKET, BW, CAUSE, EV, FORCE_AGE, LOSE, NEVER, S, SCAN, SIGHT, apart, inMap, type Sim } from './state.ts'
import { CIV_RANGE, SCARE_SHOOTING, scare } from './life.ts'
import { RANGE, close } from './police.ts'

export const SQUADS = 16
export const MAX_SQUADS = 64
export const SQUAD = 6
export const ENTRIES = 8
export const CONVOY_GAP = 60
export const TRUCK_TICKS = 240
export const CHOPPER_TICKS = 150
export const CONVOY_N = 9
// Two hours in which a squad shoots only zombies and holds where it landed.
export const GRACE = 300
export const ARMY_COOL = 10
export const SQUAD_GAP = 6
export const SWEEP_TICKS = 600
export const SENTRIES = 2
export const RUN_R = 16
export const RUN_TO_P = 0.5
export const EDGE_P = 0.5
// How long someone who ran to the soldiers stays by them before thinking again.
export const RESCUE_HOLD = 300
// The ring road's middle row, where the convoy drives and the entry points sit.
const RING_MID = RING_W >> 1
// Draws for a chopper's street cell in the suburb or downtown.
const LANDING_TRIES = 64
// A landing looks this far round its cell for room to stand.
const LANDING_R = 4
export const VEHICLE = { Truck: 0, Chopper: 1 } as const

// The eight entry points, clockwise from the top-left corner: the corners and the middles of the edges.
export function entries(): number[] {
  const x = [RING_MID, W >> 1, W - 1 - RING_MID], y = [RING_MID, H >> 1, H - 1 - RING_MID]
  return [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]].map(([i, j]) => y[j] * W + x[i])
}

// The button, once: squad k sets out k * CONVOY_GAP after the press, the even by truck
// along the ring to an entry point, the odd by chopper to a street inside.
export function dispatchArmy(sim: Sim, squads: number = SQUADS): boolean {
  if (sim.army) return false
  const { city } = sim
  const gates = entries()
  sim.army = 1
  emit(sim, EV.Dispatch, NONE)
  for (let k = 0; k < Math.min(Math.max(1, squads), MAX_SQUADS); k++) {
    const out = sim.tick + k * CONVOY_GAP
    if (k % 2 === 0) {
      const e = (k >> 1) % ENTRIES
      sim.convoy.push(VEHICLE.Truck, gates[(e + ENTRIES - 1) % ENTRIES], gates[e], out, out + TRUCK_TICKS, k, 0, 0, 0)
      continue
    }
    let to = gates[k % ENTRIES]
    for (let t = 0; t < LANDING_TRIES; t++) {
      const x = int(sim.rng, [RING_W, W - 1 - RING_W]), y = int(sim.rng, [RING_W, H - 1 - RING_W])
      if (city.tile[y * W + x] === T.Street && zoneAt(city, x, y) !== Z.Rural) { to = y * W + x; break }
    }
    // From the nearest edge of the map.
    const x = to % W, y = Math.floor(to / W)
    const edge = Math.min(x, W - 1 - x) < Math.min(y, H - 1 - y) ? y * W + (x < W / 2 ? 0 : W - 1) : (y < H / 2 ? 0 : H - 1) * W + x
    sim.convoy.push(VEHICLE.Chopper, edge, to, out, out + CHOPPER_TICKS, k, 0, 0, 0)
  }
  return true
}

function land(sim: Sim, v: number): void {
  const { tile } = sim.city
  const { convoy } = sim
  const at = convoy[v + 2], squad = convoy[v + 5]
  convoy[v + 6] = 1
  sim.grace[squad] = sim.tick + GRACE
  let placed = 0
  for (let r = 0; r <= LANDING_R && placed < SQUAD; r++) {
    for (let y = -r; y <= r && placed < SQUAD; y++) for (let x = -r; x <= r && placed < SQUAD; x++) {
      const nx = at % W + x, ny = Math.floor(at / W) + y, n = ny * W + nx
      if (Math.max(Math.abs(x), Math.abs(y)) !== r || !inMap(nx, ny) || tile[n] !== T.Street || sim.zed[n]) continue
      if (!sim.free.length && sim.n === sim.kind.length) return
      const i = sim.free.pop() ?? sim.n++
      sim.kind[i] = A.Soldier
      sim.was[i] = A.None
      sim.age[i] = int(sim.rng, FORCE_AGE)
      sim.pos[i] = sim.target[i] = n
      sim.squad[i] = squad + 1
      sim.home[i] = sim.work[i] = NONE
      sim.infect[i] = sim.bites[i] = sim.cool[i] = sim.burn[i] = sim.armed[i] = sim.stuck[i] = sim.carry[i] = 0
      sim.seen[i] = -NEVER
      // A truck's first two stand sentry at the entry point.
      sim.state[i] = convoy[v] === VEHICLE.Truck && placed < SENTRIES ? S.Hold : S.Standby
      sim.crowd[n]++
      placed++
    }
  }
}

// On the dispatcher's beat: vehicles land their squads; the last landing closes the
// zone; and the endings.
export function command(sim: Sim): void {
  const { convoy } = sim
  if (sim.army === 1) {
    let waiting = 0
    for (let v = 0; v < convoy.length; v += CONVOY_N) {
      if (convoy[v + 6]) continue
      if (sim.tick >= convoy[v + 4]) land(sim, v)
      else waiting++
    }
    if (!waiting) sim.army = 2
    return
  }
  if (sim.army !== 2) return
  if (!sim.soldiers) {
    sim.army = 4
    emit(sim, EV.ArmyLost, NONE)
  } else if (!sim.alive && !sim.zombies && !sim.restrained.some(z => sim.kind[z] === A.Zombie)) {
    // Nothing alive but the army: the zone is sterile. Bodies cleared, squads out.
    sim.army = 3
    emit(sim, EV.Sterile, NONE)
    for (const b of sim.bodies) {
      if (sim.kind[b] !== A.None || sim.body[sim.pos[b]] !== b + 1) continue
      sim.city.base[sim.pos[b]] = sim.ground[sim.pos[b]]
      sim.body[sim.pos[b]] = 0
      sim.armed[b] = 0
      sim.free.push(b)
    }
    sim.bodies.length = 0
    sim.repaint = true
    const gates = entries()
    for (let i = 0; i < sim.n; i++) {
      if (sim.kind[i] !== A.Soldier) continue
      sim.state[i] = S.Going
      sim.stuck[i] = 0
      sim.target[i] = gates.reduce((a, g) => apart(g, sim.pos[i]) < apart(a, sim.pos[i]) ? g : a)
    }
  }
}

// The squad's leader: its lowest living slot not standing sentry. Nothing is stored, so a
// fallen leader is replaced at the next scan.
function leaderOf(sim: Sim, squad: number): number {
  for (let i = 0; i < sim.n; i++) if (sim.kind[i] === A.Soldier && sim.squad[i] === squad && sim.state[i] !== S.Hold) return i
  return NONE
}

// The leader's next room: the lowest unclaimed of the building being swept, else the
// nearest unclaimed anywhere, claimed for SWEEP_TICKS. With every room claimed the table is cleared.
function nextRoom(sim: Sim, i: number): void {
  const { rooms, buildings } = sim.city
  const c = sim.pos[i], now = sim.tick
  const open = (r: number): boolean => sim.swept[r] <= now && rooms[r].doors.length > 0
  let pick = NONE
  if (sim.work[i] !== NONE) pick = buildings[sim.work[i]].rooms.find(open) ?? NONE
  if (pick === NONE) {
    let least = Infinity
    for (let r = 0; r < rooms.length; r++) {
      if (!open(r)) continue
      const far = Math.abs(rooms[r].x - c % W) + Math.abs(rooms[r].y - Math.floor(c / W))
      if (far < least) { least = far; pick = r }
    }
  }
  if (pick === NONE) { sim.swept.fill(0); return }
  sim.swept[pick] = now + SWEEP_TICKS
  sim.work[i] = rooms[pick].building
  sim.until[i] = now + SWEEP_TICKS
  sim.target[i] = spot(sim, pick, O.None)
  sim.stuck[i] = 0
}

export function soldier(sim: Sim, i: number): void {
  if (sim.infect[i] > 0 && --sim.infect[i] === 0) { turn(sim, i); return }
  if (sim.cool[i] > 0) sim.cool[i]--
  const { tile } = sim.city
  const c = sim.pos[i], squad = sim.squad[i], tick = sim.tick
  // Leaving a sterile zone: to the entry point, and gone.
  if (sim.army === 3) {
    if (c === sim.target[i] || sim.stuck[i] >= BLOCKED_REPLAN) { sim.crowd[c]--; sim.kind[i] = A.None; sim.free.push(i) }
    else advance(sim, i)
    return
  }
  const grace = tick < sim.grace[squad - 1]
  if ((tick + i) % SCAN === 0) {
    // The nearest zombie in sight (one strapped to a ward bed too); else, the grace over, the nearest person.
    let prey = sim.zombies ? nearest(sim, c, SIGHT[A.Soldier], true) : NONE
    for (const z of sim.restrained) {
      if (prey === NONE && sim.kind[z] === A.Zombie && apart(sim.pos[z], c) <= SIGHT[A.Soldier] && ray(sim, c, sim.pos[z], false)) prey = z
    }
    if (prey === NONE && !grace) prey = find(sim, c, SIGHT[A.Soldier], j => sim.kind[j] !== A.Soldier)
    if (prey !== NONE) {
      sim.zpos[i] = sim.pos[prey]
      sim.seen[i] = tick
      const far = Math.hypot(sim.pos[prey] % W - c % W, Math.floor(sim.pos[prey] / W) - Math.floor(c / W))
      if (sim.cool[i] === 0 && far <= RANGE && ray(sim, c, sim.pos[prey], true)) {
        sim.flashes.push(c, sim.pos[prey], tick)
        sim.cool[i] = ARMY_COOL
        if (sim.kind[prey] === A.Zombie) shot(sim, i, prey, CAUSE.Shot)
        else {
          const at = sim.pos[prey]
          shot(sim, i, prey, CAUSE.Executed)
          sim.trust = false
          emit(sim, EV.Executed, prey)
          emit(sim, EV.Fired, i)
          scare(sim, at, SCARE_SHOOTING)
        }
      }
    }
    // A sentry goes in after its squad when no sweeper of it is left.
    if (sim.state[i] === S.Hold && !grace && leaderOf(sim, squad) === NONE) sim.state[i] = S.Standby
  }
  if (sim.state[i] === S.Hold) return
  if (tick - sim.seen[i] <= LOSE[A.Soldier]) {
    if (apart(c, sim.zpos[i]) > RANGE) close(sim, i, sim.zpos[i])
    return
  }
  // Through the grace a squad holds where it landed.
  if (grace) return
  const leader = leaderOf(sim, squad)
  if (leader === i) {
    const arrived = c === sim.target[i] || sim.stuck[i] >= BLOCKED_REPLAN || tick >= sim.until[i]
    if (arrived || tile[sim.target[i]] !== T.Floor) { if ((tick + i) % SCAN === 0) nextRoom(sim, i); return }
    // Every other step while a follower is far behind.
    let behind = false
    for (let j = i + 1; j < sim.n && !behind; j++) behind = sim.kind[j] === A.Soldier && sim.squad[j] === squad && sim.state[j] !== S.Hold && apart(sim.pos[j], c) > SQUAD_GAP
    if (!behind || tick % 2 === 0) advance(sim, i)
    return
  }
  // ponytail: followers make for the leader's own target rather than each a cell of a
  // formation about them; the spec's FORM is still to do.
  if (leader !== NONE) sim.target[i] = sim.target[leader]
  if (c !== sim.target[i] && tile[sim.target[i]] === T.Floor) advance(sim, i)
}

// The nearest soldier within r cells of cell c, through walls and all, or NONE.
function soldierNear(sim: Sim, c: number, r: number): number {
  const cx = c % W, cy = Math.floor(c / W)
  let best = NONE, least = r * r + 1
  for (let y = Math.max(0, Math.floor((cy - r) / BUCKET)); y <= Math.min(BH - 1, Math.floor((cy + r) / BUCKET)); y++) {
    for (let x = Math.max(0, Math.floor((cx - r) / BUCKET)); x <= Math.min(BW - 1, Math.floor((cx + r) / BUCKET)); x++) {
      for (let k = sim.bStart[y * BW + x]; k < sim.bSplit[y * BW + x]; k++) {
        const j = sim.bList[k]
        if (sim.kind[j] !== A.Soldier) continue
        const far = (sim.pos[j] % W - cx) ** 2 + (Math.floor(sim.pos[j] / W) - cy) ** 2
        if (far < least) { least = far; best = j }
      }
    }
  }
  return best
}

// A resident's scan with the army in the city. While they trust it, the idle and the
// hiding come out to the soldiers; after the first shot a soldier in sight is a zombie in
// sight. True when the soldier is to be fled from.
export function meetArmy(sim: Sim, i: number): boolean {
  const { tile } = sim.city
  const c = sim.pos[i], state = sim.state[i]
  if (sim.trust) {
    if ((state !== S.Idle && state !== S.Hide) || sim.rng() >= RUN_TO_P) return false
    const s = soldierNear(sim, c, RUN_R)
    if (s === NONE || (tile[sim.pos[s]] !== T.Street && tile[sim.pos[s]] !== T.Floor)) return false
    if (!sim.dread[i]) { sim.dread[i] = 1; emit(sim, EV.Rescue, i) }
    // Whatever the fear, the lockdown or the ruin say.
    sim.aware[i] = sim.trip[i] = sim.stay[i] = 0
    sim.until[i] = sim.tick + RESCUE_HOLD
    go(sim, i, sim.pos[s])
    return false
  }
  const s = soldierNear(sim, c, SIGHT[A.Civ])
  if (s === NONE) return false
  sim.dread[i] = 2
  // Not in the spec: one with a gun does not only shoot a soldier who strays near, but goes for them.
  if (sim.armed[i] && apart(c, sim.pos[s]) > CIV_RANGE - 1 && state !== S.Jailed && state !== S.Down) go(sim, i, sim.pos[s])
  return true
}

// Out of doors and running from the army, half make for the ring road on the nearest side.
export function toTheEdge(sim: Sim, i: number): number {
  const c = sim.pos[i], x = c % W, y = Math.floor(c / W)
  if (sim.dread[i] !== 2 || sim.rng() >= EDGE_P) return NONE
  const inner = RING_W - 1
  return Math.min(x, W - 1 - x) < Math.min(y, H - 1 - y) ? y * W + (x < W / 2 ? inner : W - 1 - inner) : (y < H / 2 ? inner : H - 1 - inner) * W + x
}
