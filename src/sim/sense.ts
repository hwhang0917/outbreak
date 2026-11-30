// Perception (docs/spec.md §6): the buckets, the line of sight and the nearest lookups.

import { NONE, T, W } from './city.ts'
import { A, BH, BUCKET, BW, S, bucketOf, type Sim } from './state.ts'

// Where the next of each bucket's living and zombies goes, while the lists are filled.
const liveAt = new Int32Array(BW * BH), undeadAt = new Int32Array(BW * BH)

// The buckets anew, the living first in each and the zombies after, and with them the
// city's head counts and the middle of the zombies.
export function rebuild(sim: Sim): void {
  const { kind, pos, bStart, bSplit, bList } = sim
  const buckets = BW * BH
  // Counted into the two arrays first, then turned into where each part begins.
  bStart.fill(0)
  bSplit.fill(0)
  let alive = 0, infected = 0, zombies = 0, police = 0, medics = 0, guards = 0, firefighters = 0, soldiers = 0, sumX = 0, sumY = 0
  for (let i = 0; i < sim.n; i++) {
    const k = kind[i]
    // A zombie strapped to a ward bed is in no list: only the medics know of it.
    if (k === A.None || sim.state[i] === S.Restrained) continue
    const c = pos[i]
    if (k === A.Zombie) {
      bSplit[bucketOf(c)]++
      zombies++
      sumX += c % W
      sumY += Math.floor(c / W)
    } else {
      bStart[bucketOf(c)]++
      // The army is no resident: in the lists, to be seen and bitten, but counted apart.
      if (k === A.Soldier) { soldiers++; continue }
      alive++
      if (sim.infect[i] > 0) infected++
      if (k === A.Police) police++
      else if (k === A.Medic) medics++
      else if (k === A.Guard) guards++
      else if (k === A.Fire) firefighters++
    }
  }
  // The running totals, from the counts while they are still counts.
  const { bLive, bDead } = sim, row = BW + 1
  for (let y = 0; y < BH; y++) {
    let live = 0, dead = 0
    for (let x = 0; x < BW; x++) {
      live += bStart[y * BW + x]
      dead += bSplit[y * BW + x]
      bLive[(y + 1) * row + x + 1] = bLive[y * row + x + 1] + live
      bDead[(y + 1) * row + x + 1] = bDead[y * row + x + 1] + dead
    }
  }
  let at = 0
  for (let b = 0; b < buckets; b++) {
    const living = bStart[b], undead = bSplit[b]
    bStart[b] = at
    bSplit[b] = at + living
    at += living + undead
  }
  bStart[buckets] = at
  liveAt.set(bStart.subarray(0, buckets))
  undeadAt.set(bSplit)
  for (let i = 0; i < sim.n; i++) {
    const k = kind[i]
    if (k === A.None || sim.state[i] === S.Restrained) continue
    const b = bucketOf(pos[i])
    if (k === A.Zombie) bList[undeadAt[b]++] = i
    else bList[liveAt[b]++] = i
  }
  sim.alive = alive
  sim.infected = infected
  sim.zombies = zombies
  sim.police = police
  sim.medics = medics
  sim.guards = guards
  sim.firefighters = firefighters
  sim.soldiers = soldiers
  sim.midX = zombies ? sumX / zombies : 0
  sim.midY = zombies ? sumY / zombies : 0
}

// A Bresenham walk from a to b, ends not counted: false at a wall or a shut door, and
// for a shot also at a cell with a living person on it. From a cell to itself is clear.
export function ray(sim: Sim, a: number, b: number, shot: boolean): boolean {
  const { tile } = sim.city
  let x = a % W, y = Math.floor(a / W)
  const x1 = b % W, y1 = Math.floor(b / W)
  const dx = Math.abs(x1 - x), dy = Math.abs(y1 - y), sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1
  let err = dx - dy
  for (;;) {
    const e2 = 2 * err
    if (e2 > -dy) { err -= dy; x += sx }
    if (e2 < dx) { err += dx; y += sy }
    if (x === x1 && y === y1) return true
    const c = y * W + x
    if (tile[c] === T.Wall || tile[c] === T.DoorClosed) return false
    if (shot && sim.crowd[c] > sim.zed[c]) return false
  }
}

// How far anyone may have gone from the bucket they are listed in: the lists are made at the start of a tick, and
// in a tick no one moves more than a cell. Two, to be safe; a search leaving out what lies farther than its reach
// plus this leaves out only those it would have passed over anyway.
const DRIFT = 2
// The first and last bucket of row `by`, within x0 to x1, that may hold someone within `range` of (cx, cy).
const span: [number, number] = [0, 0]
function across(cx: number, cy: number, range: number, by: number, x0: number, x1: number): [number, number] {
  const dy = Math.max(0, by * BUCKET - cy, cy - (by * BUCKET + BUCKET - 1))
  const reach = range + DRIFT
  if (dy > reach) { span[0] = 1; span[1] = 0; return span }
  const dx = Math.sqrt(reach * reach - dy * dy)
  span[0] = Math.max(x0, Math.floor((cx - dx) / BUCKET))
  span[1] = Math.min(x1, Math.floor((cx + dx) / BUCKET))
  return span
}

// How many of the living (or zombies) the buckets from column x0 to x1 and row y0 to y1 list.
function listed(sim: Sim, zombies: boolean, x0: number, x1: number, y0: number, y1: number): number {
  const sum = zombies ? sim.bDead : sim.bLive, row = BW + 1
  return sum[(y1 + 1) * row + x1 + 1] - sum[y0 * row + x1 + 1] - sum[(y1 + 1) * row + x0] + sum[y0 * row + x0]
}

// The nearest zombie (or, for a zombie, the nearest of the living) within `range` cells
// of cell c and in sight of it, or NONE. `outdoors` leaves out those inside buildings.
export function nearest(sim: Sim, c: number, range: number, zombies: boolean, outdoors = false): number {
  const { tile, id, rooms } = sim.city
  const { pos, bStart, bSplit, bList, ways } = sim
  const cx = c % W, cy = Math.floor(c / W)
  const room = tile[c] === T.Floor ? id[c] : NONE
  const shut = room !== NONE && ways[room] === 0
  let x0 = Math.max(0, Math.floor((cx - range) / BUCKET)), x1 = Math.min(BW - 1, Math.floor((cx + range) / BUCKET))
  let y0 = Math.max(0, Math.floor((cy - range) / BUCKET)), y1 = Math.min(BH - 1, Math.floor((cy + range) / BUCKET))
  // Shut in a room, one sees only the room: only the buckets over it (and a step round it) are looked in.
  if (shut) {
    const { x, y, w, h } = rooms[room]
    x0 = Math.max(x0, Math.floor((x - DRIFT) / BUCKET)); x1 = Math.min(x1, Math.floor((x + w - 1 + DRIFT) / BUCKET))
    y0 = Math.max(y0, Math.floor((y - DRIFT) / BUCKET)); y1 = Math.min(y1, Math.floor((y + h - 1 + DRIFT) / BUCKET))
  }
  let best = NONE, least = range * range + 1
  // Most looks find nobody: the hungry dead where the living are few, the living where the dead are. Rows with
  // nobody to find are skipped whole, and of each row only the buckets the circle of sight reaches are looked in.
  for (let by = y0; by <= y1; by++) {
    const [from, to] = across(cx, cy, range, by, x0, x1)
    if (from > to || !listed(sim, zombies, from, to, by, by)) continue
    for (let bx = from; bx <= to; bx++) {
      const b = by * BW + bx
      const first = zombies ? bSplit[b] : bStart[b], last = zombies ? bStart[b + 1] : bSplit[b]
      for (let k = first; k < last; k++) {
        // The lists are a tick old at most: one shot or turned since is no longer what it was.
        if ((sim.kind[bList[k]] === A.Zombie) !== zombies || sim.kind[bList[k]] === A.None) continue
        const p = pos[bList[k]]
        const far = (p % W - cx) ** 2 + (Math.floor(p / W) - cy) ** 2
        if (far >= least) continue
        // A room with no open way is seen neither into nor out of: no need to walk the line.
        const theirs = tile[p] === T.Floor ? id[p] : NONE
        if (theirs !== room && (shut || (theirs !== NONE && ways[theirs] === 0))) continue
        if ((outdoors && theirs !== NONE) || !ray(sim, c, p, false)) continue
        least = far
        best = bList[k]
      }
    }
  }
  return best
}

// The nearest of the living within `range` cells of cell c, in sight, whom `ok` passes, or NONE.
export function find(sim: Sim, c: number, range: number, ok: (slot: number) => boolean): number {
  const { pos, bStart, bSplit, bList } = sim
  const cx = c % W, cy = Math.floor(c / W)
  const x0 = Math.max(0, Math.floor((cx - range) / BUCKET)), x1 = Math.min(BW - 1, Math.floor((cx + range) / BUCKET))
  const y0 = Math.max(0, Math.floor((cy - range) / BUCKET)), y1 = Math.min(BH - 1, Math.floor((cy + range) / BUCKET))
  let best = NONE, least = range * range + 1
  for (let by = y0; by <= y1; by++) {
    const [from, to] = across(cx, cy, range, by, x0, x1)
    if (from > to || !listed(sim, false, from, to, by, by)) continue
    for (let bx = from; bx <= to; bx++) for (let k = bStart[by * BW + bx]; k < bSplit[by * BW + bx]; k++) {
      const j = bList[k], p = pos[j]
      const far = (p % W - cx) ** 2 + (Math.floor(p / W) - cy) ** 2
      if (far >= least || sim.kind[j] === A.None || sim.kind[j] === A.Zombie || !ok(j) || !ray(sim, c, p, false)) continue
      least = far
      best = j
    }
  }
  return best
}

// One of the living standing on cell c, or NONE.
export function anyoneAt(sim: Sim, c: number): number {
  const b = bucketOf(c)
  for (let k = sim.bStart[b]; k < sim.bSplit[b]; k++) {
    const i = sim.bList[k]
    if (sim.pos[i] === c && sim.kind[i] !== A.Zombie && sim.kind[i] !== A.None) return i
  }
  return NONE
}

// How many zombies stand in the buckets round cell c.
export function horde(sim: Sim, c: number): number {
  const bx = Math.floor(c % W / BUCKET), by = Math.floor(Math.floor(c / W) / BUCKET)
  let count = 0
  for (let y = Math.max(0, by - 1); y <= Math.min(BH - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(BW - 1, bx + 1); x++) {
    count += sim.bStart[y * BW + x + 1] - sim.bSplit[y * BW + x]
  }
  return count
}
