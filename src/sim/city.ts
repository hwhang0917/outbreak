// The city generator (docs/spec.md §1): tiles, zones, streets, lots, buildings,
// rooms and doors, all from a seed. No DOM and no renderer in here.

import { int, seeded, type Rng } from './rng.ts'

export const W = 480
export const H = 270
export const NONE = -1

export const T = { Street: 0, Ground: 1, Field: 2, Wall: 3, Floor: 4, DoorClosed: 5, DoorOpen: 6, DoorBroken: 7, Hole: 8 } as const
export const Z = { Downtown: 0, Suburb: 1, Rural: 2 } as const
export const O = { None: 0, Bed: 1, Fridge: 2, Desk: 3, Counter: 4, Shelf: 5, Cell: 6, Ward: 7, Rack: 8 } as const
export const K = { Home: 0, Office: 1, Shop: 2, Farm: 3, Station: 4, Hospital: 5, College: 6, Senior: 7, Prison: 8, FireStation: 9 } as const

export const PEOPLE = 10000
export const ZONE_RADIUS = [0.5, 0.85] as const
export const CENTRE_WANDER = 0.3
export const RING_W = 3
export const MIN_BLOCK = 8
export const BLOCK_MAX = [32, 56, 120] as const
export const STREET_W = [4, 3, 2] as const
export const LOT_DEPTH = [[12, 16], [18, 24], [30, 40]] as const
export const LOT_W = [[8, 14], [12, 18], [30, 50]] as const
export const MIN_LOT = 6
export const SETBACK = [[0, 0], [2, 4], [2, 2]] as const
export const SIDE_GAP = [0, 1, 1] as const
export const HOUSE = [14, 22] as const
export const ROOM_MAX = [5, 10, 12, 0, 12, 10, 12, 7, 10, 12] as const
export const MIN_ROOM = 3
export const DOOR_GAP = 3
export const SECOND_DOOR_LEN = 6
export const MIN_BUILDING = 6
export const CELLS_PER_DOOR = 40
export const DISTRICT = 40
export const SCHOOL_LOT_W = [26, 36] as const
export const LAMP_EVERY = 26
export const FAMILY_MAX = 6

// How furniture is laid over a room, by a cell's offset from the room's corner.
const SPARSE = (dx: number, dy: number): boolean => dx % 2 === 0 && dy % 2 === 0
const BETWEEN = (dx: number, dy: number): boolean => dx % 2 === 1 && dy % 2 === 1
const STAGGERED = (dx: number, dy: number): boolean => (dx + dy) % 2 === 0
type Lay = { obj: number; on: (dx: number, dy: number) => boolean; max?: number }
// What a room of each kind holds (spec §1.4): one of each `one`, corner-first, then
// the `many` on their pattern. The spec fixes the kinds and the staggered wards; the
// other patterns are this port's.
const FURNISH: Record<number, { one: number[]; many: Lay[] }> = {
  [K.Home]: { one: [O.Fridge], many: [{ obj: O.Bed, on: SPARSE, max: FAMILY_MAX }] },
  [K.Office]: { one: [], many: [{ obj: O.Desk, on: SPARSE }] },
  [K.Shop]: { one: [O.Counter], many: [{ obj: O.Shelf, on: SPARSE }] },
  [K.Farm]: { one: [], many: [] },
  [K.Station]: { one: [], many: [{ obj: O.Desk, on: SPARSE }, { obj: O.Cell, on: BETWEEN }] },
  [K.Hospital]: { one: [], many: [{ obj: O.Ward, on: STAGGERED }] },
  [K.College]: { one: [], many: [{ obj: O.Desk, on: SPARSE }] },
  [K.Senior]: { one: [O.Fridge], many: [{ obj: O.Bed, on: SPARSE }] },
  [K.Prison]: { one: [], many: [{ obj: O.Cell, on: STAGGERED }] },
  [K.FireStation]: { one: [], many: [{ obj: O.Desk, on: SPARSE }] },
}
// Odds of a district's kind, as [kind, weight] (spec §1.2 step 5).
const KIND_ODDS = [
  [[K.Home, 60], [K.Office, 25], [K.Shop, 15]],
  [[K.Home, 85], [K.Shop, 5], [K.College, 10]],
  [[K.Home, 100]],
] as const
const RURAL_FARM_P = 0.7
// Not in the spec: a street cut lands in the middle part of its block, so blocks stay even.
const CUT_EDGE = 0.3

export const PALETTE = {
  street: '#2b2b2e', ground: '#5a5a58', grass: '#4f7a3a', field: '#8a7a2a', wall: '#161618', floor: '#8d8a84',
  door: '#7a4a1e', doorOpen: '#c8a06a', doorBroken: '#3a2412', hole: '#2c2622',
  person: '#f2efe6', scared: '#ffd23f', bitten: '#ff8a1f', criminal: '#9b5cff', zombie: '#ff2a2a',
  runner: '#ff0a60', instant: '#e0107a', swarm: '#b0102c', police: '#3f7dff', line: '#e24cff',
  station: '#3e4766', senior: '#6e5a8c', prison: '#4e5660', guard: '#1f9e8f', rack: '#e8c547',
  stock: '#8ee04a', fridge: '#7fd0ff', hospital: '#d8ddd0', medic: '#3ddc6a', stain: '#5a0f0f',
  starved: '#3b3538', flash: '#ffffff', call: '#3fe0d0', ring: '#ff3df5',
  // Not in the spec's list: the fire station needs a floor of its own to be recognised.
  fireStation: '#8c4a3c',
} as const

// '#rrggbb' as one number whose bytes in memory read R, G, B, A: a Uint8Array over
// the colour array is then a ready RGBA texture.
export function pack(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)) >>> 0
}

export type Rect = { x: number; y: number; w: number; h: number }
export type Room = Rect & { kind: number; building: number; cells: number; doors: number[] }
// `doors` are the street doors and `gates` the street cell each is walked to from: straight
// out of the door, or for a side door straight down the side of the house to the front.
export type Building = Rect & { kind: number; zone: number; rooms: number[]; doors: number[]; gates: number[]; anchor: number }
export type City = {
  seed: number
  people: number
  cx: number
  cy: number
  tile: Uint8Array
  base: Uint32Array
  // The room of a floor or field cell, the segment of a street cell, the building of a wall or door.
  id: Int32Array
  // The furniture on a floor cell (O).
  obj: Uint8Array
  segs: Rect[]
  buildings: Building[]
  rooms: Room[]
  lamps: Int32Array
}

export const cell = (x: number, y: number): number => y * W + x
export const isDoor = (t: number): boolean => t === T.DoorClosed || t === T.DoorOpen || t === T.DoorBroken

export function zoneAt(city: { cx: number; cy: number }, x: number, y: number): number {
  const d = Math.hypot((x - city.cx) / (W / 2), (y - city.cy) / (H / 2))
  return d < ZONE_RADIUS[0] ? Z.Downtown : d > ZONE_RADIUS[1] ? Z.Rural : Z.Suburb
}

const FLOOR_BY_KIND: Partial<Record<number, string>> = {
  [K.Station]: PALETTE.station, [K.Hospital]: PALETTE.hospital, [K.Senior]: PALETTE.senior,
  [K.Prison]: PALETTE.prison, [K.FireStation]: PALETTE.fireStation,
}

// A lot and the way its front faces: (fx, fy) points at the street.
type Lot = Rect & { fx: number; fy: number; zone: number; kind: number }
type Plan = Rect & { fx: number; fy: number; zone: number; kind: number }
// A dividing wall inside a building: len cells from (x, y), going down when vertical.
type Split = { x: number; y: number; len: number; vertical: boolean }

export function generate(seed: number, people: number = PEOPLE): City {
  const rng = seeded(seed)
  const city: City = {
    seed, people,
    // The wander is read as a span about the middle: 0.3 either way puts half of downtown off the map.
    cx: W * (0.5 + (rng() - 0.5) * CENTRE_WANDER),
    cy: H * (0.5 + (rng() - 0.5) * CENTRE_WANDER),
    tile: new Uint8Array(W * H).fill(T.Ground),
    base: new Uint32Array(W * H),
    id: new Int32Array(W * H).fill(NONE),
    obj: new Uint8Array(W * H),
    segs: [], buildings: [], rooms: [], lamps: new Int32Array(0),
  }

  const blocks: Rect[] = []
  street(city, { x: 0, y: 0, w: W, h: RING_W })
  street(city, { x: 0, y: H - RING_W, w: W, h: RING_W })
  street(city, { x: 0, y: RING_W, w: RING_W, h: H - 2 * RING_W })
  street(city, { x: W - RING_W, y: RING_W, w: RING_W, h: H - 2 * RING_W })
  cut(city, rng, { x: RING_W, y: RING_W, w: W - 2 * RING_W, h: H - 2 * RING_W }, blocks)

  const plans = plan(city, rng, blocks)
  civic(plans)
  for (const p of plans) build(city, rng, p)
  furnish(city)

  paint(city)
  city.lamps = lamps(city)
  return city
}

function street(city: City, r: Rect): void {
  const seg = city.segs.push(r) - 1
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    city.tile[cell(x, y)] = T.Street
    city.id[cell(x, y)] = seg
  }
}

// Streets by recursive splitting: a block longer than its zone allows is cut by a street.
function cut(city: City, rng: Rng, b: Rect, out: Rect[]): void {
  const zone = zoneAt(city, b.x + b.w / 2, b.y + b.h / 2)
  const sw = STREET_W[zone]
  for (const alongX of b.w >= b.h ? [true, false] : [false, true]) {
    const len = alongX ? b.w : b.h
    const room = len - 2 * MIN_BLOCK - sw
    if (len <= BLOCK_MAX[zone] || room < 0) continue
    const edge = Math.floor(room * CUT_EDGE)
    const at = MIN_BLOCK + edge + Math.floor(rng() * (room - 2 * edge + 1))
    if (alongX) {
      street(city, { x: b.x + at, y: b.y, w: sw, h: b.h })
      cut(city, rng, { x: b.x, y: b.y, w: at, h: b.h }, out)
      cut(city, rng, { x: b.x + at + sw, y: b.y, w: b.w - at - sw, h: b.h }, out)
    } else {
      street(city, { x: b.x, y: b.y + at, w: b.w, h: sw })
      cut(city, rng, { x: b.x, y: b.y, w: b.w, h: at }, out)
      cut(city, rng, { x: b.x, y: b.y + at + sw, w: b.w, h: b.h - at - sw }, out)
    }
    return
  }
  out.push(b)
}

function pick(rng: Rng, odds: readonly (readonly [number, number])[]): number {
  let total = 0
  for (const [, w] of odds) total += w
  let r = rng() * total
  for (const [kind, w] of odds) if ((r -= w) < 0) return kind
  return odds[0][0]
}

// Lots along the two long faces of every block, each with a kind and the outline of
// its building (or of its field).
function plan(city: City, rng: Rng, blocks: Rect[]): Plan[] {
  const plans: Plan[] = []
  const districts = new Map<number, { kind: number; college: boolean }>()
  for (const b of blocks) {
    const mx = b.x + b.w / 2, my = b.y + b.h / 2
    const zone = zoneAt(city, mx, my)
    const key = Math.floor(my / DISTRICT) * W + Math.floor(mx / DISTRICT)
    let district = districts.get(key)
    if (!district) districts.set(key, district = { kind: pick(rng, KIND_ODDS[zone]), college: false })

    const alongX = b.w >= b.h
    const long = alongX ? b.w : b.h, short = alongX ? b.h : b.w
    // Two rows back to back when there is depth for both, else one row through the block.
    const rows = short >= 2 * MIN_LOT ? 2 : 1
    let front = 0
    for (let row = 0; row < rows; row++) {
      let depth = rows === 1 ? short : Math.min(int(rng, LOT_DEPTH[zone]), short >> 1)
      // The back row takes what the front row left when that is no deeper than a lot may
      // be, so no strip of dead ground lies down the middle of the block.
      if (row === 1 && short - front <= LOT_DEPTH[zone][1]) depth = short - front
      if (row === 0) front = depth
      for (let a = 0; a < long;) {
        const school = district.kind === K.College && !district.college
        let width = int(rng, school ? SCHOOL_LOT_W : LOT_W[zone])
        if (long - a - width < MIN_LOT) width = long - a
        let kind = district.kind === K.College ? K.Home : district.kind
        if (school) { kind = K.College; district.college = true }
        if (zone === Z.Rural && rng() < RURAL_FARM_P) kind = K.Farm
        const far = row === 1 ? short - depth : 0
        const lot: Lot = alongX
          ? { x: b.x + a, y: b.y + far, w: width, h: depth, fx: 0, fy: row === 1 ? 1 : -1, zone, kind }
          : { x: b.x + far, y: b.y + a, w: depth, h: width, fx: row === 1 ? 1 : -1, fy: 0, zone, kind }
        const outline = kind === K.Farm ? lot : place(rng, lot)
        if (outline) plans.push({ ...outline, fx: lot.fx, fy: lot.fy, zone, kind })
        a += width
      }
    }
  }
  return plans
}

// The building's outer rectangle on its lot: set back from the street, clear of the
// neighbours, and in the country a house at one end of the lot.
function place(rng: Rng, lot: Lot): Rect | null {
  const alongX = lot.fy !== 0
  let a0 = alongX ? lot.x : lot.y, a1 = a0 + (alongX ? lot.w : lot.h)
  let d0 = alongX ? lot.y : lot.x, d1 = d0 + (alongX ? lot.h : lot.w)
  a0 += SIDE_GAP[lot.zone]
  a1 -= SIDE_GAP[lot.zone]
  const back = int(rng, SETBACK[lot.zone])
  if (lot.fx + lot.fy < 0) d0 += back
  else d1 -= back
  if (lot.zone === Z.Rural) {
    const house = Math.min(a1 - a0, int(rng, HOUSE))
    if (rng() < 0.5) a1 = a0 + house
    else a0 = a1 - house
  }
  if (a1 - a0 < MIN_BUILDING || d1 - d0 < MIN_BUILDING) return null
  return alongX ? { x: a0, y: d0, w: a1 - a0, h: d1 - d0 } : { x: d0, y: a0, w: d1 - d0, h: a1 - a0 }
}

// Civic buildings by size: the three biggest downtown, then the two biggest houses
// outside it (spec §1.2 step 6).
function civic(plans: Plan[]): void {
  const bySize = (a: Plan, b: Plan) => b.w * b.h - a.w * a.h
  const downtown = plans.filter(p => p.zone === Z.Downtown && p.kind !== K.Farm).sort(bySize)
  const kinds = [K.Station, K.Hospital, K.FireStation]
  for (let i = 0; i < kinds.length && i < downtown.length; i++) downtown[i].kind = kinds[i]
  const houses = plans.filter(p => p.zone !== Z.Downtown && p.kind === K.Home).sort(bySize)
  if (houses[0]) houses[0].kind = K.Senior
  if (houses[1]) houses[1].kind = K.Prison
}

function build(city: City, rng: Rng, p: Plan): void {
  const { tile, id } = city
  const bi = city.buildings.length
  const b: Building = { x: p.x, y: p.y, w: p.w, h: p.h, kind: p.kind, zone: p.zone, rooms: [], doors: [], gates: [], anchor: NONE }
  city.buildings.push(b)

  // The anchor: the street cell straight out from a cell on the front.
  const anchorFrom = (x: number, y: number): number => {
    while (tile[cell(x, y)] !== T.Street) { x += p.fx; y += p.fy }
    return cell(x, y)
  }

  if (p.kind === K.Farm) {
    const ri = city.rooms.push({ x: p.x, y: p.y, w: p.w, h: p.h, kind: K.Farm, building: bi, cells: p.w * p.h, doors: [] }) - 1
    b.rooms.push(ri)
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
      tile[cell(x, y)] = T.Field
      id[cell(x, y)] = ri
    }
    b.anchor = anchorFrom(p.x + (p.w >> 1), p.y + (p.h >> 1))
    return
  }

  for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
    tile[cell(x, y)] = T.Wall
    id[cell(x, y)] = bi
  }
  const splits: Split[] = []
  let floor = 0
  const divide = (r: Rect): void => {
    const vertical = r.w >= r.h
    const long = vertical ? r.w : r.h
    if (long > ROOM_MAX[p.kind] && long > 2 * MIN_ROOM) {
      const at = MIN_ROOM + Math.floor(rng() * (long - 2 * MIN_ROOM))
      if (vertical) {
        splits.push({ x: r.x + at, y: r.y, len: r.h, vertical })
        divide({ x: r.x, y: r.y, w: at, h: r.h })
        divide({ x: r.x + at + 1, y: r.y, w: r.w - at - 1, h: r.h })
      } else {
        splits.push({ x: r.x, y: r.y + at, len: r.w, vertical })
        divide({ x: r.x, y: r.y, w: r.w, h: at })
        divide({ x: r.x, y: r.y + at + 1, w: r.w, h: r.h - at - 1 })
      }
      return
    }
    const ri = city.rooms.push({ ...r, kind: p.kind, building: bi, cells: r.w * r.h, doors: [] }) - 1
    b.rooms.push(ri)
    floor += r.w * r.h
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      tile[cell(x, y)] = T.Floor
      id[cell(x, y)] = ri
    }
  }
  divide({ x: p.x + 1, y: p.y + 1, w: p.w - 2, h: p.h - 2 })

  const doors: number[] = []
  const open = (c: number): void => {
    tile[c] = T.DoorClosed
    doors.push(c)
    for (const n of [c - 1, c + 1, c - W, c + W]) {
      if (tile[n] === T.Floor && !city.rooms[id[n]].doors.includes(c)) city.rooms[id[n]].doors.push(c)
    }
  }
  const apart = (c: number): boolean => doors.every(d =>
    Math.max(Math.abs(d % W - c % W), Math.abs(Math.floor(d / W) - Math.floor(c / W))) >= DOOR_GAP)
  const draw = (cells: number[]): number => cells[Math.floor(rng() * cells.length)]

  // Inner doors after every wall stands: a door needs floor on both sides, and a
  // later wall may end against an earlier one.
  for (const s of splits) {
    const across = s.vertical ? 1 : W, along = s.vertical ? W : 1
    const able: number[] = []
    for (let i = 0; i < s.len; i++) {
      const c = cell(s.x, s.y) + i * along
      if (tile[c - across] === T.Floor && tile[c + across] === T.Floor) able.push(c)
    }
    const first = draw(able)
    open(first)
    const rest = able.filter(c => Math.abs(c - first) / along >= DOOR_GAP)
    if (able.length >= SECOND_DOOR_LEN && rest.length) open(draw(rest))
  }

  // Street doors: floor inside and open ground outside. Downtown only the front (or a
  // street) will do, for a yard walled in by the neighbours leads nowhere; and a back
  // door onto a yard has no straight way round to the street.
  const front: number[] = [], sides: number[] = []
  const outside = new Map<number, number>()
  const edge = (x: number, y: number, ox: number, oy: number): void => {
    const c = cell(x, y), out = tile[cell(x + ox, y + oy)]
    if (tile[cell(x - ox, y - oy)] !== T.Floor) return
    outside.set(c, cell(x + ox, y + oy))
    const isFront = ox === p.fx && oy === p.fy, isSide = ox * p.fx + oy * p.fy === 0
    if (isFront) front.push(c)
    else if (out === T.Street || (out === T.Ground && isSide && p.zone !== Z.Downtown)) sides.push(c)
  }
  const street = (c: number): void => {
    open(c)
    b.doors.push(c)
    const out = outside.get(c)!
    b.gates.push(anchorFrom(out % W, Math.floor(out / W)))
  }
  for (let x = p.x + 1; x < p.x + p.w - 1; x++) { edge(x, p.y, 0, -1); edge(x, p.y + p.h - 1, 0, 1) }
  for (let y = p.y + 1; y < p.y + p.h - 1; y++) { edge(p.x, y, -1, 0); edge(p.x + p.w - 1, y, 1, 0) }
  street(draw(front))
  b.anchor = b.gates[0]
  const want = Math.max(1, Math.round(floor / CELLS_PER_DOOR))
  for (const pool of [front, sides]) {
    while (b.doors.length < want) {
      const free = pool.filter(apart)
      if (!free.length) break
      street(draw(free))
    }
  }
}

// Furniture on the floor cells of every room, off the doorsteps (nobody settles beside
// a door, so nothing to stand on goes there), and the rack in the station's smallest room.
function furnish(city: City): void {
  const { tile, obj } = city
  const free = (r: Room): number[] => {
    const all: number[] = [], clear: number[] = []
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const c = cell(x, y)
      if (obj[c] !== O.None) continue
      all.push(c)
      if (![c - 1, c + 1, c - W, c + W].some(n => isDoor(tile[n]))) clear.push(c)
    }
    // A room that is all doorsteps is furnished all the same.
    return clear.length ? clear : all
  }
  for (const r of city.rooms) {
    const { one, many } = FURNISH[r.kind]
    for (const o of one) {
      const cells = free(r)
      if (cells.length) obj[cells[0]] = o
    }
    for (const lay of many) {
      const cells = free(r)
      let placed = 0
      for (const c of cells) {
        if (placed === (lay.max ?? Infinity)) break
        if (lay.on(c % W - r.x, Math.floor(c / W) - r.y)) { obj[c] = lay.obj; placed++ }
      }
      if (!placed && cells.length) obj[cells[0]] = lay.obj
    }
  }
  const station = city.buildings.find(b => b.kind === K.Station)
  if (!station) return
  const armory = station.rooms.map(r => city.rooms[r]).reduce((a, b) => b.cells < a.cells ? b : a)
  for (let y = armory.y; y < armory.y + armory.h; y++) for (let x = armory.x; x < armory.x + armory.w; x++) obj[cell(x, y)] = O.None
  obj[free(armory)[0]] = O.Rack
}

// The base colour of every cell, by tile, zone and the kind of its building.
function paint(city: City): void {
  const { tile, base, id } = city
  const byTile = [PALETTE.street, '', PALETTE.field, PALETTE.wall, PALETTE.floor, PALETTE.door, PALETTE.doorOpen, PALETTE.doorBroken, PALETTE.hole].map(c => c && pack(c))
  const ground = pack(PALETTE.ground), grass = pack(PALETTE.grass)
  const floors = city.rooms.map(r => pack(FLOOR_BY_KIND[r.kind] ?? PALETTE.floor))
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = cell(x, y), t = tile[c]
    base[c] = t === T.Ground ? (zoneAt(city, x, y) === Z.Downtown ? ground : grass)
      : t === T.Floor ? floors[id[c]]
      : byTile[t] as number
  }
}

// A lamp every LAMP_EVERY cells along each street segment, on its first row or column.
function lamps(city: City): Int32Array {
  const out: number[] = []
  for (const s of city.segs) {
    const alongX = s.w >= s.h
    for (let a = LAMP_EVERY >> 1; a < (alongX ? s.w : s.h); a += LAMP_EVERY) {
      out.push(alongX ? cell(s.x + a, s.y) : cell(s.x, s.y + a))
    }
  }
  return Int32Array.from(out)
}
