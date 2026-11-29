// Routing with no stored paths (docs/spec.md §5): from the cell one stands on and the
// cell one is going to, the next cell. Within a room straight to a door, between the
// rooms of a building along its door tree, out of doors along the street segments.

import { H, NONE, O, T, W, cellGates, isDoor, isOpenLot, type City, type Gate } from './city.ts'

// An occupied door costs this many cells extra when a room's doors are compared.
export const DOOR_BUSY = 6
const UNSET = 255

export type Route = {
  city: City
  // The neighbour of segment a on the way to segment b, at a * segs + b.
  next: Int16Array
  // Per room, the door tree: the room one door nearer the street (NONE for a room with a
  // street door, and for a field) and how many doors lie between the room and the street.
  up: Int32Array
  depth: Uint8Array
  // Per ground or field cell: the neighbour one step nearer a street.
  toStreet: Int32Array
  // The holding cells' gates; and per cell, the gate (its place in the list, plus one) of the cage the cell is in, or 0.
  gates: Gate[]
  cage: Int32Array
  // Per room: whether it holds a cage.
  caged: Uint8Array
}

export function createRoute(city: City): Route {
  const { tile, id, rooms, segs } = city

  const up = new Int32Array(rooms.length).fill(NONE)
  const depth = new Uint8Array(rooms.length).fill(UNSET)
  const queue: number[] = []
  for (const b of city.buildings) {
    if (isOpenLot(b.kind)) { depth[b.rooms[0]] = 0; continue }
    for (const d of b.doors) for (const r of b.rooms) {
      if (depth[r] === UNSET && across(city, d, r) !== NONE) { depth[r] = 0; queue.push(r) }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const r = queue[q]
    for (const d of rooms[r].doors) {
      const far = across(city, d, r)
      if (tile[far] !== T.Floor || depth[id[far]] !== UNSET) continue
      up[id[far]] = r
      depth[id[far]] = depth[r] + 1
      queue.push(id[far])
    }
  }

  const toStreet = new Int32Array(W * H).fill(NONE)
  const flood: number[] = []
  for (let c = 0; c < W * H; c++) if (tile[c] === T.Street) flood.push(c)
  for (let q = 0; q < flood.length; q++) {
    const c = flood[q]
    for (const n of [c - 1, c + 1, c - W, c + W]) {
      if (n < 0 || n >= W * H || toStreet[n] !== NONE || (tile[n] !== T.Ground && tile[n] !== T.Field)) continue
      toStreet[n] = c
      flood.push(n)
    }
  }

  // Shortest ways between segments (Floyd–Warshall), a hop costing the distance between
  // the two segments' middles.
  // ponytail: middle to middle misjudges a long street joined near its end, so a walker may
  // take a block's detour; cost the hops by their junctions if the routes look silly.
  const n = segs.length
  const dist = new Float64Array(n * n).fill(Infinity)
  const next = new Int16Array(n * n).fill(NONE)
  for (let a = 0; a < n; a++) {
    dist[a * n + a] = 0
    next[a * n + a] = a
    for (let b = 0; b < n; b++) {
      const p = segs[a], q = segs[b]
      const overX = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x)
      const overY = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y)
      if (a === b || !((overX === 0 && overY > 0) || (overY === 0 && overX > 0))) continue
      dist[a * n + b] = Math.abs(p.x + p.w / 2 - q.x - q.w / 2) + Math.abs(p.y + p.h / 2 - q.y - q.h / 2)
      next[a * n + b] = b
    }
  }
  for (let k = 0; k < n; k++) for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const through = dist[a * n + k] + dist[k * n + b]
    if (through < dist[a * n + b]) { dist[a * n + b] = through; next[a * n + b] = next[a * n + k] }
  }

  const gates = cellGates(city)
  const cage = new Int32Array(W * H), caged = new Uint8Array(rooms.length)
  gates.forEach(({ inside }, k) => {
    const room = rooms[id[inside]]
    caged[id[inside]] = 1
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (city.obj[y * W + x] === O.Cell) cage[y * W + x] = k + 1
  })
  return { city, next, up, depth, toStreet, gates, cage, caged }
}

// The cell on the far side of door d from room r, or NONE when d is no door of r.
function across(city: City, d: number, r: number): number {
  const { tile, id } = city
  if (tile[d - 1] === T.Floor && id[d - 1] === r) return d + 1
  if (tile[d + 1] === T.Floor && id[d + 1] === r) return d - 1
  if (tile[d - W] === T.Floor && id[d - W] === r) return d + W
  if (tile[d + W] === T.Floor && id[d + W] === r) return d - W
  return NONE
}

// One cell from c towards t, the longer way first and the other when that is shut. Only
// cells of tile `on` are stepped onto, and t itself: a walker in the street keeps to the
// street, and a door is stepped onto only by one who means to go through it.
function toward(tile: Uint8Array, c: number, t: number, on: number): number {
  const dx = t % W - c % W, dy = Math.floor(t / W) - Math.floor(c / W)
  const sx = Math.sign(dx), sy = Math.sign(dy) * W
  const xFirst = Math.abs(dx) >= Math.abs(dy)
  const first = xFirst ? sx : sy, second = xFirst ? sy : sx
  if (first && (c + first === t || tile[c + first] === on)) return c + first
  if (second && (c + second === t || tile[c + second] === on)) return c + second
  return c
}

// The door out of room r on the way to room `to` (or to the street, when `to` is NONE or
// in another building): the nearest to `from`, an occupied one counting as farther off.
function exit(route: Route, crowd: Uint16Array, r: number, to: number, from: number): number {
  const { tile, id, rooms } = route.city
  const { up, depth } = route
  let via = up[r]
  if (to !== NONE && rooms[to].building === rooms[r].building) {
    let a = to
    while (depth[a] > depth[r] + 1) a = up[a]
    if (up[a] === r) via = a
  }
  let best = from, least = Infinity
  for (const d of rooms[r].doors) {
    const far = across(route.city, d, r)
    if ((tile[far] === T.Floor ? id[far] : NONE) !== via) continue
    const cost = Math.abs(d % W - from % W) + Math.abs(Math.floor(d / W) - Math.floor(from / W))
      + (crowd[d] > (d === from ? 1 : 0) ? DOOR_BUSY : 0)
    if (cost < least) { least = cost; best = d }
  }
  return best
}

// In a room with a cage nobody walks through the bars: the step from c is the next on the shortest way to where the
// walker is bound in the room (`goal`: a cell of it, or the door out of it), round the cage or through its gate. Found
// by flooding the room out from the goal till it reaches the walker; such a room is small, and few cross one. (Every
// step there is found so: going straight where the way was clear and round only at the bars, a walker could be sent
// back and forth along the cage for ever.) `n` is the step straight at the goal, taken where there is no cage.
function barred(route: Route, c: number, n: number, goal: number): number {
  const { cage, gates } = route
  const { tile, id } = route.city
  if (!route.caged[id[c]] || c === goal) return n
  const room = id[c], seen = new Set([goal]), reach = [goal]
  for (let q = 0; q < reach.length; q++) {
    const at = reach[q]
    for (const next of [at - 1, at + 1, at - W, at + W]) {
      if (seen.has(next) || tile[next] !== T.Floor || id[next] !== room) continue
      if (cage[next] !== cage[at]) {
        const gate = gates[(cage[next] || cage[at]) - 1]
        if (!((at === gate.inside && next === gate.outside) || (at === gate.outside && next === gate.inside))) continue
      }
      if (next === c) return at
      seen.add(next)
      reach.push(next)
    }
  }
  // No way round (a cage with no gate): through the bars after all, as before there were any.
  return n
}

// The next cell from c on the way to t, or c itself when there is no step to take.
export function hop(route: Route, crowd: Uint16Array, c: number, t: number): number {
  const { tile, id, rooms, buildings, segs } = route.city
  const to = tile[t] === T.Floor || tile[t] === T.Field ? id[t] : NONE

  if (isDoor(tile[c])) {
    // A door belongs to the deeper of its two rooms: through it is out, back is in.
    // Its rooms lie along the way through it; a wall beside it may by now be a hole.
    const along = tile[c - 1] === T.Floor || tile[c + 1] === T.Floor ? 1 : W
    const a = c - along, b = c + along
    const ra = tile[a] === T.Floor ? id[a] : NONE, rb = tile[b] === T.Floor ? id[b] : NONE
    const deepA = rb === NONE || (ra !== NONE && route.depth[ra] >= route.depth[rb])
    const r = deepA ? ra : rb
    return to === r || exit(route, crowd, r, to, c) !== c ? (deepA ? a : b) : (deepA ? b : a)
  }
  if (tile[c] === T.Floor) {
    const goal = id[c] === to ? t : exit(route, crowd, id[c], to, c)
    return barred(route, c, toward(tile, c, goal, T.Floor), goal)
  }
  if (tile[c] === T.Field && id[c] === to) return toward(tile, c, t, T.Field)

  // Out of doors. The street cell to make for (the gate), and from it the way in: the
  // cell outside the door, then the door.
  let gate = t, door = NONE, outside = NONE
  if (isDoor(tile[t])) {
    // A street door as the target itself (an officer's line): to its gate, then onto it.
    const b = buildings[id[t]], k = b.doors.indexOf(t)
    if (k < 0) return c
    door = t
    gate = b.gates[k]
    for (const n of [t - 1, t + 1, t - W, t + W]) if (tile[n] === T.Street || tile[n] === T.Ground) outside = n
  } else if (to !== NONE) {
    const b = buildings[rooms[to].building]
    if (isOpenLot(b.kind)) gate = b.anchor
    else {
      let top = to
      while (route.up[top] !== NONE) top = route.up[top]
      // The street door nearest the target, not the walker: the choice must not change on the way.
      let least = Infinity
      for (let i = 0; i < b.doors.length; i++) {
        const d = b.doors[i], out = across(route.city, d, top)
        const far = Math.abs(d % W - t % W) + Math.abs(Math.floor(d / W) - Math.floor(t / W))
        if (out === NONE || far >= least) continue
        least = far; door = d; outside = out; gate = b.gates[i]
      }
    }
  }
  if (c === gate || (outside !== NONE && between(c, gate, outside))) {
    if (door === NONE) return toward(tile, c, t, T.Field)
    return c === outside ? door : toward(tile, c, outside, T.Ground)
  }
  if (tile[c] !== T.Street) return route.toStreet[c] === NONE ? c : route.toStreet[c]
  // Only a street cell, a room or a street door can be walked to.
  if (tile[gate] !== T.Street) return c
  const here = id[c], there = id[gate]
  if (here === there) return toward(tile, c, gate, T.Street)
  const s = segs[route.next[here * segs.length + there]]
  const x = Math.min(Math.max(c % W, s.x), s.x + s.w - 1)
  const y = Math.min(Math.max(Math.floor(c / W), s.y), s.y + s.h - 1)
  return toward(tile, c, y * W + x, T.Street)
}

// Whether c lies on the straight line of cells from a to b, ends included.
function between(c: number, a: number, b: number): boolean {
  const cx = c % W, cy = Math.floor(c / W), ax = a % W, ay = Math.floor(a / W), bx = b % W, by = Math.floor(b / W)
  if (ax === bx) return cx === ax && cy >= Math.min(ay, by) && cy <= Math.max(ay, by)
  return ay === by && cy === ay && cx >= Math.min(ax, bx) && cx <= Math.max(ax, bx)
}
