// The city generator (docs/spec.md §1): tiles, zones, streets, lots, buildings,
// rooms and doors, all from a seed. No DOM and no renderer in here.

import { hash, int, seeded, type Rng } from './rng.ts'
import { MAP } from './size.ts'

// The map's width and height in cells: the spec's 480 by 270, unless the page named another size.
export const W: number = MAP[0]
export const H: number = MAP[1]
export const NONE = -1

export const T = { Street: 0, Ground: 1, Field: 2, Wall: 3, Floor: 4, DoorClosed: 5, DoorOpen: 6, DoorBroken: 7, Hole: 8 } as const
export const Z = { Downtown: 0, Suburb: 1, Rural: 2 } as const
export const O = {
  None: 0, Bed: 1, Fridge: 2, Desk: 3, Counter: 4, Shelf: 5, Cell: 6, Ward: 7, Rack: 8, Table: 9, Stove: 10,
  // Not in the spec: what makes a home a home, and an office an office.
  Sofa: 11, Tv: 12, Wardrobe: 13, Plant: 14, Copier: 15, Vending: 16, Cooler: 17,
  // What is left of any of them once it is broken: no use to anyone.
  Debris: 18,
  // A bank of lockers, and an operating table under its lamp.
  Locker: 19, Surgery: 20,
  // A rack of the armory's shotguns, beside its racks of pistols (Rack).
  RackShot: 21,
} as const
export const K = { Home: 0, Office: 1, Shop: 2, Farm: 3, Station: 4, Hospital: 5, College: 6, Senior: 7, Prison: 8, FireStation: 9, Park: 10, Hall: 11, Cafe: 12, Restaurant: 13, Works: 14 } as const
// A farm and a park are open lots: no walls, one room that is the whole lot, entered from the street beside it.
export const isOpenLot = (kind: number): boolean => kind === K.Farm || kind === K.Park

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
export const ROOM_MAX = [5, 10, 12, 0, 12, 10, 12, 7, 10, 12, 0, 0, 12, 12, 12] as const
// Not in the spec, asked for since: a house wide enough is rooms off a hall. The hall runs
// back from the street door, this wide, or a cell wider in a house at least HALL_WIDE across.
export const HALL_W = 1
export const HALL_WIDE = 13
export const MIN_ROOM = 3
export const DOOR_GAP = 3
export const SECOND_DOOR_LEN = 6
export const MIN_BUILDING = 6
export const CELLS_PER_DOOR = 40
export const DISTRICT = 40
export const SCHOOL_LOT_W = [26, 36] as const
export const LAMP_EVERY = 26
export const FAMILY_MAX = 6
// The care home's residents, as a share of each room's cells.
export const SENIOR_FILL = 0.3
// Not in the spec: a city has at least a shop to every so many houses.
export const HOMES_PER_SHOP = 18
// A bedroom keeps this many cells bare, to stand on and to walk by.
export const BARE_LEFT = 2

// Not in the spec: how well off a home is. A poor one is bunks and a fridge, as many as will fit; a
// middling one gives up beds for a table and a sofa; a rich one sleeps few among all the furniture.
export const WEALTH = { Poor: 0, Middle: 1, Rich: 2 } as const
// The share of a zone's homes that are poor, and poor or middling: downtown is mostly poor, the
// suburbs mostly comfortable, the country in between. By zone (Z): downtown, suburb, rural.
export const WEALTH_SHARE = [[0.6, 0.92], [0.1, 0.55], [0.35, 0.85]] as const
const WEALTH_SALT = 9
// A poor home's are bunks, each sleeping two.
const HOME_BEDS = [FAMILY_MAX / 2, 5, 4] as const
export const isBunk = (city: City, room: number): boolean => city.rooms[room].kind === K.Home && city.wealth[room] === WEALTH.Poor
// The cell in front of a thing turned so many quarter turns, and the walls in that order: north, west, south, east.
const FRONT = [W, 1, -W, -1] as const
// A home keeps this share of its floor bare whatever it owns.
const HOME_BARE = 0.34
// An office this big has a copier and a water cooler, and one this big a vending machine as well.
const OFFICE_MACHINES = 20
const OFFICE_VENDING = 36

// How furniture is laid over a room, by a cell's offset from the room's corner.
const SPARSE = (dx: number, dy: number): boolean => dx % 2 === 0 && dy % 2 === 0
const BETWEEN = (dx: number, dy: number): boolean => dx % 2 === 1 && dy % 2 === 1
const STAGGERED = (dx: number, dy: number): boolean => (dx + dy) % 2 === 0
// Rows of desks with an aisle between each and the next, where whoever sits at them sits.
const ROWS = (dx: number, dy: number): boolean => dy % 2 === 1 && dx % 3 !== 2
// `beds` is for a room people sleep in: how many it needs. Where the pattern leaves it
// short, more are laid on the cells between, down to the last bare cell or two.
// `spin` turns each piece that many quarter turns, to put its back to another wall than the north.
type Lay = { obj: number; on: (dx: number, dy: number, room: Rect) => boolean; beds?: (room: Room) => number; spin?: number }
// A holding cell is one block in the middle of its room, a cell's walk left clear all round it:
// many are held in it together.
const BLOCK = (dx: number, dy: number, room: Rect): boolean => dx >= 1 && dy >= 1 && dx <= room.w - 2 && dy <= room.h - 2
const RACKS_PER_SHOTGUN = 4
// Somewhere to sit down in a station: sofas round a table, a cooler, a vending machine, a plant; and lockers along the far wall.
// And beds: those on a night shift lie down in turns.
// And the canteen's fridge, which feeds everyone who works there.
const MESS = [O.Fridge, O.Bed, O.Bed, O.Bed, O.Sofa, O.Table, O.Sofa, O.Cooler, O.Vending, O.Plant]
const LOCKERS: Lay = { obj: O.Locker, on: (dx, dy, room) => dy === room.h - 1, spin: 2 }
// A station's armory: its smallest room that does not open on the street, or its smallest if they all do.
function armoryOf(city: City, b: Building): number {
  const inner = b.rooms.filter(q => !city.rooms[q].doors.some(d => b.doors.includes(d)))
  return (inner.length ? inner : b.rooms).reduce((p, q) => city.rooms[q].cells < city.rooms[p].cells ? q : p)
}
// The armory is a secure room: no door of it opens on the street. Where every room of the station does, the smallest
// that can also be reached from inside has its street doors walled up, as long as the station keeps another way in.
// (A station that is one room has no armory to secure.) Its walls get no windows either: see glaze.
function secure(city: City): void {
  const b = city.buildings.find(q => q.kind === K.Station)
  if (!b || b.rooms.length < 2) return
  const outer = (q: number): number[] => city.rooms[q].doors.filter(d => b.doors.includes(d))
  if (b.rooms.some(q => !outer(q).length)) return
  const within = b.rooms.filter(q => city.rooms[q].doors.length > outer(q).length && outer(q).length < b.doors.length)
  if (!within.length) return
  const room = within.reduce((p, q) => city.rooms[q].cells < city.rooms[p].cells ? q : p)
  for (const d of outer(room)) {
    const k = b.doors.indexOf(d)
    b.doors.splice(k, 1)
    b.gates.splice(k, 1)
    city.rooms[room].doors.splice(city.rooms[room].doors.indexOf(d), 1)
    city.tile[d] = T.Wall
  }
  b.anchor = b.gates[0]
}
// What a room of each kind holds (spec §1.4): one of each `one`, corner-first, then
// the `many` on their pattern. The spec fixes the kinds and the staggered wards; the
// other patterns are this port's.
const FURNISH: Record<number, { one: number[]; many: Lay[] }> = {
  [K.Home]: { one: [O.Fridge], many: [{ obj: O.Bed, on: SPARSE, beds: () => FAMILY_MAX }] },
  [K.Office]: { one: [], many: [{ obj: O.Desk, on: ROWS }] },
  [K.Shop]: { one: [O.Counter], many: [{ obj: O.Shelf, on: SPARSE }] },
  [K.Farm]: { one: [], many: [] },
  [K.Park]: { one: [], many: [] },
  [K.Hall]: { one: [], many: [] },
  [K.Cafe]: { one: [O.Counter], many: [{ obj: O.Table, on: SPARSE }] },
  [K.Restaurant]: { one: [], many: [{ obj: O.Table, on: SPARSE }] },
  [K.Station]: { one: [], many: [{ obj: O.Desk, on: SPARSE }, { obj: O.Cell, on: BLOCK }] },
  [K.Hospital]: { one: [], many: [{ obj: O.Ward, on: STAGGERED }] },
  [K.College]: { one: [], many: [{ obj: O.Desk, on: ROWS }] },
  [K.Senior]: { one: [O.Fridge], many: [{ obj: O.Bed, on: SPARSE, beds: room => Math.floor(room.cells * SENIOR_FILL) }] },
  [K.Prison]: { one: [], many: [{ obj: O.Cell, on: BLOCK }] },
  [K.FireStation]: { one: [], many: [{ obj: O.Desk, on: SPARSE }] },
  [K.Works]: { one: [], many: [{ obj: O.Desk, on: SPARSE }] },
}
// Odds of a district's kind, as [kind, weight] (spec §1.2 step 5).
const KIND_ODDS = [
  [[K.Home, 60], [K.Office, 25], [K.Shop, 15]],
  [[K.Home, 85], [K.Shop, 5], [K.College, 10]],
  [[K.Home, 100]],
] as const
const RURAL_FARM_P = 0.7
// Not in the spec, asked for since: of the lots a shopping district would make shops, this share
// are cafés and this share restaurants, picked by the lot's number.
const CAFE_P = 0.2
const RESTAURANT_P = 0.25
const VENUE_SALT = 8
// Not in the spec, asked for since: this share of the house lots in town are parks instead, picked by the lot's number.
const PARK_P = 0.06
const PARK_SALT = 5
// Not in the spec: a street cut lands in the middle part of its block, so blocks stay even.
const CUT_EDGE = 0.3

export const PALETTE = {
  street: '#2b2b2e', ground: '#5a5a58', grass: '#4f7a3a', field: '#8a7a2a', wall: '#161618', floor: '#8d8a84',
  door: '#7a4a1e', doorOpen: '#c8a06a', doorBroken: '#3a2412', hole: '#2c2622',
  person: '#f2efe6', scared: '#ffd23f', bitten: '#ff8a1f', criminal: '#9b5cff', zombie: '#ff2a2a',
  runner: '#ff0a60', instant: '#e0107a', swarm: '#b0102c', police: '#3f7dff', line: '#e24cff',
  station: '#3e4766', senior: '#6e5a8c', prison: '#4e5660', guard: '#1f9e8f', rack: '#e8c547',
  stock: '#8ee04a', fridge: '#7fd0ff', hospital: '#9fd6b4', medic: '#3ddc6a', stain: '#5a0f0f',
  starved: '#3b3538', flash: '#ffffff', call: '#3fe0d0', ring: '#ff3df5',
  // Not in the spec's list: the fire station needs a floor of its own to be recognised.
  fireStation: '#8c4a3c',
  works: '#a8873f',
  // Nor these: the spec names fire, char and the firefighter without giving them colours.
  fire: '#ff7a1a', char: '#2a2624', firefighter: '#e0483a', spray: '#bfe6ff',
  soldier: '#7d8f3a', truck: '#4a5a2a', barricade: '#c8b23a',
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
  // Which wall cells are windows: 0 none, 1 one in a wall running east and west, 2 north and south.
  window: Uint8Array
  // Per room: how well off a home is (WEALTH); nothing for a room that is no home.
  wealth: Uint8Array
  // Per cell: which way its furniture is turned, in quarter turns: its back to the north, west, south, east.
  spin: Uint8Array
  segs: Rect[]
  buildings: Building[]
  rooms: Room[]
  lamps: Int32Array
}

export const cell = (x: number, y: number): number => y * W + x

// Not in the spec: a block of holding cells is a cage with one gate. The gate of each room's block: the cell of the
// block just inside it and the floor cell just outside, on the edge of the block nearest one of the room's doors.
export type Gate = { inside: number; outside: number }
export function cellGates(city: City): Gate[] {
  const { tile, id, obj, rooms } = city
  const gates: Gate[] = []
  rooms.forEach((room, r) => {
    let best: Gate | null = null, least = Infinity
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      const c = y * W + x
      if (obj[c] !== O.Cell) continue
      for (const side of [-W, -1, W, 1]) {
        const out = c + side
        if (tile[out] !== T.Floor || id[out] !== r || obj[out] === O.Cell) continue
        const ox = out % W, oy = Math.floor(out / W)
        // To the nearest door of the room; with none known, to its middle.
        let far = room.doors.length ? Infinity : Math.abs(ox - room.x - (room.w >> 1)) + Math.abs(oy - room.y - (room.h >> 1))
        for (const d of room.doors) far = Math.min(far, Math.abs(ox - d % W) + Math.abs(oy - Math.floor(d / W)))
        if (far < least) { least = far; best = { inside: c, outside: out } }
      }
    }
    if (best) gates.push(best)
  })
  return gates
}
export const isDoor = (t: number): boolean => t === T.DoorClosed || t === T.DoorOpen || t === T.DoorBroken

export function zoneAt(city: { cx: number; cy: number }, x: number, y: number): number {
  const d = Math.hypot((x - city.cx) / (W / 2), (y - city.cy) / (H / 2))
  return d < ZONE_RADIUS[0] ? Z.Downtown : d > ZONE_RADIUS[1] ? Z.Rural : Z.Suburb
}

// A café's and a restaurant's floors: warm boards, to tell them from a shop from above.
const CAFE_FLOOR = '#a88c68'
const RESTAURANT_FLOOR = '#96705c'
// A hall's floor, a shade darker than a room's.
const HALL_FLOOR = '#77746d'
const FLOOR_BY_KIND: Partial<Record<number, string>> = {
  [K.Station]: PALETTE.station, [K.Hospital]: PALETTE.hospital, [K.Senior]: PALETTE.senior,
  [K.Prison]: PALETTE.prison, [K.FireStation]: PALETTE.fireStation, [K.Works]: PALETTE.works, [K.Hall]: HALL_FLOOR,
  [K.Cafe]: CAFE_FLOOR, [K.Restaurant]: RESTAURANT_FLOOR,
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
    obj: new Uint8Array(W * H), window: new Uint8Array(W * H), wealth: new Uint8Array(0), spin: new Uint8Array(W * H),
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
  cottages(city)
  city.wealth = new Uint8Array(city.rooms.length)
  secure(city)
  furnish(city)
  glaze(city)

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
        else if (kind === K.Home && zone !== Z.Rural && hash(city.seed, plans.length, PARK_SALT) < PARK_P) kind = K.Park
        else if (kind === K.Shop) {
          const roll = hash(city.seed, plans.length, VENUE_SALT)
          if (roll < CAFE_P) kind = K.Cafe
          else if (roll < CAFE_P + RESTAURANT_P) kind = K.Restaurant
        }
        const far = row === 1 ? short - depth : 0
        const lot: Lot = alongX
          ? { x: b.x + a, y: b.y + far, w: width, h: depth, fx: 0, fy: row === 1 ? 1 : -1, zone, kind }
          : { x: b.x + far, y: b.y + a, w: depth, h: width, fx: row === 1 ? 1 : -1, fy: 0, zone, kind }
        const outline = isOpenLot(kind) ? lot : place(rng, lot)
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

// (Not in the spec: and a fourth, the public works, where the city's builders are based.)
// Civic buildings by size: the three biggest downtown, then the two biggest houses
// outside it (spec §1.2 step 6).
function civic(plans: Plan[]): void {
  const bySize = (a: Plan, b: Plan) => b.w * b.h - a.w * a.h
  const downtown = plans.filter(p => p.zone === Z.Downtown && !isOpenLot(p.kind)).sort(bySize)
  const kinds = [K.Station, K.Hospital, K.FireStation, K.Works]
  for (let i = 0; i < kinds.length && i < downtown.length; i++) downtown[i].kind = kinds[i]
  // A city with no shop cannot feed itself: on a small map the districts' draw may leave none, and then the next biggest downtown building is one.
  if (!plans.some(p => p.kind === K.Shop) && downtown[kinds.length]) downtown[kinds.length].kind = K.Shop
  // Not in the spec: nor can one shop in a corner feed a whole city. Where the draw has left fewer than a shop to every
  // so many houses, offices become shops, taken evenly through the list so they are spread about; then houses, if
  // the offices run out.
  const homes = plans.filter(p => p.kind === K.Home).length
  let short = Math.ceil(homes / HOMES_PER_SHOP) - plans.filter(p => p.kind === K.Shop).length
  for (const kind of [K.Office, K.Home]) {
    const spare = plans.filter(p => p.kind === kind && !downtown.slice(0, kinds.length).includes(p))
    const every = Math.max(1, Math.floor(spare.length / Math.max(1, short)))
    for (let k = every >> 1; k < spare.length && short > 0; k += every) { spare[k].kind = K.Shop; short-- }
  }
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

  if (isOpenLot(p.kind)) {
    const ri = city.rooms.push({ x: p.x, y: p.y, w: p.w, h: p.h, kind: p.kind, building: bi, cells: p.w * p.h, doors: [] }) - 1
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
    lay(r, p.kind)
  }
  const lay = (r: Rect, kind: number): number => {
    const ri = city.rooms.push({ ...r, kind, building: bi, cells: r.w * r.h, doors: [] }) - 1
    b.rooms.push(ri)
    floor += r.w * r.h
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      tile[cell(x, y)] = T.Floor
      id[cell(x, y)] = ri
    }
    return ri
  }
  // A house wide enough is a shared one: a hall runs back from the street, and every home
  // is a room off it, down either side. Each room's one door is onto the hall, and the
  // hall's are the only doors to the street. A narrower house is split as any building is.
  const inner = { x: p.x + 1, y: p.y + 1, w: p.w - 2, h: p.h - 2 }
  const upright = p.fy !== 0, across = upright ? inner.w : inner.h, depth = upright ? inner.h : inner.w
  const hallW = across >= HALL_WIDE ? HALL_W + 1 : HALL_W
  let hall = NONE
  const hallDoors: number[] = []
  if (p.kind === K.Home && across >= 2 * MIN_ROOM + hallW + 2) {
    // Along the street (a) and back from it (d), whichever way the house faces.
    const a0 = upright ? inner.x : inner.y, d0 = upright ? inner.y : inner.x
    const at = a0 + Math.floor((across - hallW) / 2)
    const rect = (a: number, d: number, wide: number, deep: number): Rect => upright ? { x: a, y: d, w: wide, h: deep } : { x: d, y: a, w: deep, h: wide }
    hall = lay(rect(at, d0, hallW, depth), K.Hall)
    for (const [from, wide, wall] of [[a0, at - 1 - a0, at - 1], [at + hallW + 1, a0 + across - (at + hallW + 1), at + hallW]]) {
      for (let d = d0, left = depth; left > 0;) {
        // The last room takes what is left; one before it leaves at least a room and a wall.
        let deep = left
        // (A stretch too short for two rooms and the wall between them is one room, a little over the size.)
        if (left > ROOM_MAX[K.Home] && left >= 2 * MIN_ROOM + 1) deep = Math.min(int(rng, [MIN_ROOM, ROOM_MAX[K.Home]]), left - 1 - MIN_ROOM)
        lay(rect(from, d, wide, deep), K.Home)
        const along = d + Math.floor(rng() * deep)
        hallDoors.push(upright ? cell(wall, along) : cell(along, wall))
        d += deep + 1
        left -= deep + 1
      }
    }
  } else divide(inner)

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

  for (const c of hallDoors) open(c)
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
  // A shared house's street doors are its hall's, front and (onto a street) back.
  if (hall !== NONE) for (const pool of [front, sides]) {
    const kept = pool.filter(c => [c - 1, c + 1, c - W, c + W].some(n => tile[n] === T.Floor && id[n] === hall))
    pool.length = 0
    pool.push(...kept)
  }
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

// A lane is a stretch of road a cell wide: a cottage's own way to the street.
export const isLane = (seg: Rect): boolean => seg.w === 1 || seg.h === 1

// Not in the spec, asked for since: the open grass left over is not all left empty. A cottage here and there, a
// house of one room for one household, each with a lane of its own from its door straight out to the nearest street.
// One stands only where the ground is clear well round it and the way to the street is clear the width of its front,
// and by dice of its own, so the city the seed draws is otherwise as it was.
export const COTTAGE = 6
const COTTAGE_CLEAR = 2
const COTTAGE_LANE = [2, 70] as const
const COTTAGE_P = 0.8
const COTTAGE_STEP = 3
const COTTAGE_SALT = 0x51ed270b
function cottages(city: City): void {
  const { tile, id } = city
  const rng = seeded(city.seed ^ COTTAGE_SALT)
  const ground = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && tile[cell(x, y)] === T.Ground
  // How long a lane from the front of a cottage at (x, y) facing (fx, fy) would be: the cells of clear ground, the
  // width of the rooms inside, between its wall and a street; 0 where there is no such way.
  const lane = (x: number, y: number, fx: number, fy: number): number => {
    for (let far = 1; far <= COTTAGE_LANE[1] + 1; far++) {
      let roads = 0
      for (let a = 1; a < COTTAGE - 1; a++) {
        const cx = fx ? (fx > 0 ? x + COTTAGE - 1 + far : x - far) : x + a, cy = fy ? (fy > 0 ? y + COTTAGE - 1 + far : y - far) : y + a
        if (cx < 0 || cy < 0 || cx >= W || cy >= H) return 0
        const t = tile[cell(cx, cy)]
        if (t === T.Street) roads++
        else if (t !== T.Ground) return 0
      }
      if (roads === COTTAGE - 2) return far > COTTAGE_LANE[0] ? far - 1 : 0
      if (roads) return 0
    }
    return 0
  }
  for (let y = RING_W + COTTAGE_CLEAR; y + COTTAGE + COTTAGE_CLEAR < H - RING_W; y += COTTAGE_STEP) {
    for (let x = RING_W + COTTAGE_CLEAR; x + COTTAGE + COTTAGE_CLEAR < W - RING_W; x += COTTAGE_STEP) {
      if (rng() >= COTTAGE_P) continue
      let clear = true
      for (let b = -COTTAGE_CLEAR; b < COTTAGE + COTTAGE_CLEAR && clear; b++) for (let a = -COTTAGE_CLEAR; a < COTTAGE + COTTAGE_CLEAR; a++) if (!ground(x + a, y + b)) { clear = false; break }
      if (!clear) continue
      // Facing whichever street is nearest by a clear way.
      let fx = 0, fy = 0, least = Infinity
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const far = lane(x, y, dx, dy)
        if (far && far < least) { least = far; fx = dx; fy = dy }
      }
      if (!fx && !fy) continue
      build(city, rng, { x, y, w: COTTAGE, h: COTTAGE, fx, fy, zone: zoneAt(city, x + COTTAGE / 2, y + COTTAGE / 2), kind: K.Home })
      // The lane: road, a cell wide, from the doorstep to the street it meets. A stretch of road of its own, as
      // the routes need it to be, though it is named for the street it leaves.
      const made = city.buildings[city.buildings.length - 1], door = made.doors[0]
      const dx = door % W + fx, dy = Math.floor(door / W) + fy
      // (And the cottage's gate is the head of its lane, at the door, not where the lane comes out.)
      made.gates[0] = made.anchor = cell(dx, dy)
      street(city, { x: fx < 0 ? dx - least + 1 : dx, y: fy < 0 ? dy - least + 1 : dy, w: fx ? least : 1, h: fy ? least : 1 })
    }
  }
}

// Not in the spec, asked for since: one outer wall block in so many is a window, where
// there is floor on one side of it and the open air on the other. Which, is by the cell,
// so no dice are drawn and the rest of the city is as it was.
export const WINDOW_EVERY = 3
const WINDOW_MIX = 0x9e3779b1
function glaze(city: City): void {
  const { tile } = city
  const outdoors = (c: number): boolean => tile[c] === T.Street || tile[c] === T.Ground || tile[c] === T.Field
  // The armory has no windows: a window is a way in.
  const station = city.buildings.find(b => b.kind === K.Station)
  const vault = station && station.rooms.length > 1 ? armoryOf(city, station) : NONE
  const guarded = (c: number): boolean => [c - 1, c + 1, c - W, c + W].some(n => tile[n] === T.Floor && city.id[n] === vault)
  for (let c = W; c < W * H - W; c++) {
    if (tile[c] !== T.Wall || (Math.imul(c, WINDOW_MIX) >>> 16) % WINDOW_EVERY || guarded(c)) continue
    if ((tile[c - W] === T.Floor && outdoors(c + W)) || (tile[c + W] === T.Floor && outdoors(c - W))) city.window[c] = 1
    else if ((tile[c - 1] === T.Floor && outdoors(c + 1)) || (tile[c + 1] === T.Floor && outdoors(c - 1))) city.window[c] = 2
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
  city.rooms.forEach((r, ri) => {
    let { one, many } = FURNISH[r.kind]
    if (r.kind === K.Home) {
      const roll = hash(city.seed, r.building, WEALTH_SALT)
      // A house is all of a kind: its rooms draw together, by the building, and the odds are the zone's.
      const share = WEALTH_SHARE[city.buildings[r.building].zone]
      const wealth = city.wealth[ri] = roll < share[0] ? WEALTH.Poor : roll < share[1] ? WEALTH.Middle : WEALTH.Rich
      // A home is laid out as one: everything with its back to a wall, the middle of the floor left to walk on.
      const open = new Set(free(r))
      const bare = Math.max(BARE_LEFT, Math.floor(r.cells * HOME_BARE))
      const put = (c: number, o: number, spin: number): void => { obj[c] = o; city.spin[c] = spin; open.delete(c) }
      // The cells along each wall, in order, with the turn that puts a back to it; the longest wall first.
      const walls = [0, 1, 2, 3].map(spin => {
        const cells: number[] = []
        for (let k = 0; k < (spin % 2 ? r.h : r.w); k++) {
          const c = spin === 0 ? cell(r.x + k, r.y) : spin === 2 ? cell(r.x + k, r.y + r.h - 1) : spin === 1 ? cell(r.x, r.y + k) : cell(r.x + r.w - 1, r.y + k)
          if (open.has(c)) cells.push(c)
        }
        return { spin, cells }
      }).sort((a, b) => b.cells.length - a.cells.length)
      const against = (): [number, number] | null => {
        for (const wall of walls) for (const c of wall.cells) if (open.has(c)) return [c, wall.spin]
        return null
      }
      // The beds, heads to the wall: side by side in a poor home, a cell between them in a better one, until
      // there are as many as the home sleeps; then closer if the walls run out.
      let beds = 0
      for (const step of wealth === WEALTH.Poor ? [1] : [2, 1]) for (const wall of walls) for (let k = 0; k < wall.cells.length; k += step) {
        const c = wall.cells[k]
        if (beds < HOME_BEDS[wealth] && open.has(c) && (open.size > bare || !beds)) { put(c, O.Bed, wall.spin); beds++ }
      }
      const fridge = against() ?? (open.size ? [open.values().next().value as number, 0] as [number, number] : null)
      if (fridge) put(fridge[0], O.Fridge, fridge[1])
      if (wealth !== WEALTH.Poor) {
        // The sofa against a wall with the television against the wall it faces; with no such pair of cells, the sofa alone.
        let sat = false
        for (const wall of walls) {
          for (const c of wall.cells) {
            if (sat || open.size <= bare + 1 || !open.has(c)) continue
            let far = c
            while (tile[far + FRONT[wall.spin]] === T.Floor && city.id[far + FRONT[wall.spin]] === ri) far += FRONT[wall.spin]
            // A rich home's sofa wants its television: room to sit between them, and the far cell free.
            if (wealth === WEALTH.Rich && (far === c || far === c + FRONT[wall.spin] || !open.has(far))) continue
            put(c, O.Sofa, wall.spin)
            if (wealth === WEALTH.Rich) put(far, O.Tv, (wall.spin + 2) % 4)
            sat = true
          }
        }
        if (!sat && open.size > bare) { const at = against(); if (at) put(at[0], O.Sofa, at[1]) }
        // The table out on the floor, as near the middle as there is room.
        let best = NONE, least = Infinity
        for (const c of open) {
          const x = c % W, y = Math.floor(c / W)
          if (x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1) continue
          const far = Math.abs(x - r.x - (r.w - 1) / 2) + Math.abs(y - r.y - (r.h - 1) / 2)
          if (far < least) { least = far; best = c }
        }
        if (best !== NONE && open.size > bare) put(best, O.Table, 0)
        if (wealth === WEALTH.Rich) for (const o of [O.Wardrobe, O.Plant]) {
          const at = against()
          if (at && open.size > bare) put(at[0], o, at[1])
        }
      }
      return
    }
    if (r.kind === K.Office && r.cells >= OFFICE_MACHINES) one = r.cells >= OFFICE_VENDING ? [O.Copier, O.Cooler, O.Vending] : [O.Copier, O.Cooler]
    // A restaurant's smallest room is its kitchen, with the stoves; the rest is tables. One room
    // alone has its tables on one side and its stoves down the other.
    if (r.kind === K.Restaurant) {
      const beside = city.buildings[r.building].rooms
      const kitchen = beside.reduce((a, b) => city.rooms[b].cells < city.rooms[a].cells ? b : a)
      if (beside.length > 1) { if (ri === kitchen) many = [{ obj: O.Stove, on: SPARSE }] }
      else {
        const half = r.w >> 1
        many = [{ obj: O.Table, on: (dx, dy) => dx < half && SPARSE(dx, dy) }, { obj: O.Stove, on: (dx, dy) => dx > half && SPARSE(dx, dy) }]
      }
    }
    // The services' buildings are laid out by what each room is for, the rooms that open on the street first:
    // a front desk where the public comes in, and the rest behind it.
    if (r.kind === K.Station || r.kind === K.FireStation || r.kind === K.Hospital) {
      const b = city.buildings[r.building]
      const fronts = (q: number): number => +!city.rooms[q].doors.some(d => b.doors.includes(d))
      // The station's armory is furnished apart, below.
      const safe = r.kind === K.Station ? armoryOf(city, b) : NONE
      const rest = b.rooms.filter(q => q !== safe).sort((p, q) => fronts(p) - fronts(q) || p - q)
      const turn = rest.indexOf(ri), half = r.w >> 1
      if (r.kind === K.Station) {
        // One room for everything: the desk by the door, desks down one side and the cells down the other.
        if (rest.length < 2) { one = [O.Counter, O.Fridge, O.Bed, O.Bed]; many = [{ obj: O.Desk, on: (dx, dy) => dx < half && ROWS(dx, dy) }, { obj: O.Cell, on: (dx, dy, room) => dx > half && BLOCK(dx, dy, room) }] }
        // With only the cells behind it, the front office keeps the canteen's fridge.
        else if (turn === 0) { one = rest.length < 3 ? [O.Counter, O.Fridge] : [O.Counter]; many = [{ obj: O.Desk, on: ROWS }] }
        // Behind the front office: the cells, then somewhere to sit down, then more desks, and round again.
        else if (turn % 3 === 1) many = [{ obj: O.Cell, on: BLOCK }]
        else if (turn % 3 === 2) { one = MESS; many = [LOCKERS] }
        else many = [{ obj: O.Desk, on: ROWS }]
      } else if (r.kind === K.FireStation) {
        if (rest.length < 2) { one = [O.Counter, O.Fridge, O.Bed, O.Bed, O.Sofa, O.Table, O.Cooler]; many = [{ obj: O.Desk, on: (dx, dy) => dx < half && SPARSE(dx, dy) }, LOCKERS] }
        else if (turn === 0) { one = [O.Counter]; many = [{ obj: O.Desk, on: SPARSE }] }
        // The mess, then the kit room with lockers down both sides, then desks.
        else if (turn % 3 === 1) { one = MESS; many = [LOCKERS] }
        else if (turn % 3 === 2) many = [{ obj: O.Locker, on: (dx, dy) => dy === 0 }, LOCKERS]
        else many = [{ obj: O.Desk, on: SPARSE }]
      } else {
        // A hospital: reception with seats to wait on, a theatre with the table in the middle of it, and wards with room between the beds.
        // Beds two and two along the ward with a way between the rows.
        const WARDS: Lay = { obj: O.Ward, on: (dx, dy) => dy % 2 === 0 && dx % 3 !== 2 }
        const FRONT_WARD: Lay = { obj: O.Ward, on: (dx, dy) => dx >= 2 && dy % 2 === 0 && dx % 3 !== 1 }
        // With one room, or two, there is no room to spare for a theatre: the front desk stands in a ward.
        if (rest.length < 3) { if (turn === 0) one = [O.Counter, O.Fridge]; many = [turn === 0 ? FRONT_WARD : WARDS] }
        else if (turn === 0) { one = [O.Counter, O.Fridge, O.Plant, O.Vending]; many = [{ obj: O.Sofa, on: (dx, dy, room) => dy === room.h - 1 && dx % 2 === 0, spin: 2 }] }
        else if (turn === 1) many = [{ obj: O.Surgery, on: (dx, dy, room) => dx === room.w >> 1 && dy === room.h >> 1 }, { obj: O.Locker, on: (dx, dy) => dy === 0 && dx % 2 === 0 }]
        else many = [WARDS]
      }
    }
    // The guards' corner of the prison: the canteen's fridge and a couple of beds in its first room, on the walk round the cells.
    if (r.kind === K.Prison && ri === city.buildings[r.building].rooms[0]) one = [O.Fridge, O.Bed, O.Bed]
    for (const o of one) {
      const cells = free(r)
      if (cells.length) obj[cells[0]] = o
    }
    for (const lay of many) {
      const cells = free(r)
      let placed = 0
      const most = lay.beds ? lay.beds(r) : Infinity
      for (const c of cells) {
        if (placed === most) break
        if (lay.on(c % W - r.x, Math.floor(c / W) - r.y, r)) { obj[c] = lay.obj; city.spin[c] = lay.spin ?? 0; placed++ }
      }
      // A kind of room is never left without what makes it one; a row of lockers that found no wall is no loss.
      if (!placed && cells.length && lay.obj !== O.Locker && lay.obj !== O.Sofa) { obj[cells[0]] = lay.obj; placed++ }
      // A bed a sleeper: the pattern first, then the cells between, the checkerboard's before the rest.
      if (lay.beds) {
        const between = cells.filter(c => obj[c] === O.None).sort((a, b) => +!STAGGERED(a % W - r.x, Math.floor(a / W) - r.y) - +!STAGGERED(b % W - r.x, Math.floor(b / W) - r.y))
        for (let k = 0; placed < most && k < between.length - BARE_LEFT; k++) { obj[between[k]] = lay.obj; placed++ }
      }
    }
  })
  const station = city.buildings.find(b => b.kind === K.Station)
  if (!station) return
  const armory = city.rooms[armoryOf(city, station)]
  // The armory is a room of its own, cleared for it, unless it is the station's only room: then the desks and cells stay
  // and one rack stands among them. Racks along its north wall (the first is the one the rifles are drawn from),
  // lockers along the south.
  if (station.rooms.length > 1) for (let y = armory.y; y < armory.y + armory.h; y++) for (let x = armory.x; x < armory.x + armory.w; x++) obj[cell(x, y)] = O.None
  const open = free(armory)
  obj[open[0]] = O.Rack
  let racks = 0
  if (station.rooms.length > 1) for (const c of open) {
    const y = Math.floor(c / W)
    // Pistols, mostly: every fourth rack is the shotguns'.
    if (y === Math.floor(open[0] / W)) obj[c] = racks++ % RACKS_PER_SHOTGUN === RACKS_PER_SHOTGUN - 1 ? O.RackShot : O.Rack
    else if (y === armory.y + armory.h - 1 && armory.h >= 3) { obj[c] = O.Locker; city.spin[c] = 2 }
  }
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
      // A park is open ground like a field, but grass.
      : t === T.Field && city.rooms[id[c]].kind === K.Park ? grass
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
