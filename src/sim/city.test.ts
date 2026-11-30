import { test } from 'node:test'
import assert from 'node:assert/strict'
import { H, K, MIN_BUILDING, MIN_ROOM, O, RING_W, T, W, cell, generate, isDoor, isOpenLot, pack } from './city.ts'

const SEEDS = [1, 2, 3, 7, 42, 1234, 99999]

test('the same seed gives the same city, another seed another', () => {
  const a = generate(1), b = generate(1), c = generate(2)
  assert.deepEqual(a.tile, b.tile)
  assert.deepEqual(a.base, b.base)
  assert.deepEqual(a.lamps, b.lamps)
  assert.notDeepEqual(a.tile, c.tile)
})

test('the ring road is street all the way round', () => {
  const { tile } = generate(1)
  for (let x = 0; x < W; x++) for (let d = 0; d < RING_W; d++) {
    assert.equal(tile[cell(x, d)], T.Street)
    assert.equal(tile[cell(x, H - 1 - d)], T.Street)
  }
  for (let y = 0; y < H; y++) for (let d = 0; d < RING_W; d++) {
    assert.equal(tile[cell(d, y)], T.Street)
    assert.equal(tile[cell(W - 1 - d, y)], T.Street)
  }
})

test('rooms and buildings keep their smallest sizes, and every cell has a colour', () => {
  for (const seed of SEEDS) {
    const city = generate(seed)
    for (const r of city.rooms) assert.ok(r.kind === K.Hall || (r.w >= MIN_ROOM && r.h >= MIN_ROOM), `room ${r.w}x${r.h} on seed ${seed}`)
    for (const b of city.buildings) assert.ok(b.w >= MIN_BUILDING && b.h >= MIN_BUILDING, `building ${b.w}x${b.h} on seed ${seed}`)
    assert.ok(city.base.every(c => c !== 0))
    assert.ok(city.tile.every(t => t <= T.DoorClosed), 'a new city has no open or broken door and no hole')
  }
})

test('every floor, field and door can be walked to from the street', () => {
  for (const seed of SEEDS) {
    const { tile } = generate(seed)
    const seen = new Uint8Array(W * H)
    const stack: number[] = []
    for (let c = 0; c < W * H; c++) if (tile[c] === T.Street) { seen[c] = 1; stack.push(c) }
    while (stack.length) {
      const c = stack.pop()!
      for (const n of [c - 1, c + 1, c - W, c + W]) {
        if (n < 0 || n >= W * H || seen[n] || tile[n] === T.Wall) continue
        seen[n] = 1
        stack.push(n)
      }
    }
    let lost = 0
    for (let c = 0; c < W * H; c++) if (!seen[c] && (tile[c] === T.Floor || tile[c] === T.Field || isDoor(tile[c]))) lost++
    assert.equal(lost, 0, `seed ${seed}`)
  }
})

test('every building has a street door, an anchor on the street and rooms with doors', () => {
  for (const seed of SEEDS) {
    const city = generate(seed)
    for (const b of city.buildings) {
      assert.equal(city.tile[b.anchor], T.Street)
      if (isOpenLot(b.kind)) continue
      assert.ok(b.doors.length >= 1)
      assert.equal(b.gates.length, b.doors.length)
      for (const g of b.gates) assert.equal(city.tile[g], T.Street)
      for (const r of b.rooms) assert.ok(city.rooms[r].doors.length >= 1)
    }
  }
})

test('the city has its civic buildings, one of each', () => {
  for (const seed of SEEDS) {
    const city = generate(seed)
    for (const kind of [K.Station, K.Hospital, K.FireStation, K.Senior, K.Prison]) {
      assert.equal(city.buildings.filter(b => b.kind === kind).length, 1, `kind ${kind} on seed ${seed}`)
    }
    assert.ok(city.buildings.some(b => b.kind === K.Home))
    assert.ok(city.lamps.every(c => city.tile[c] === T.Street))
  }
})

test('a packed colour reads R, G, B, A in memory', () => {
  assert.deepEqual([...new Uint8Array(new Uint32Array([pack('#102030')]).buffer)], [0x10, 0x20, 0x30, 0xff])
})

test('every room has the furniture of its kind, on floor cells, and the station its racks in one room', () => {
  const needs: Record<number, number[]> = {
    [K.Home]: [O.Bed, O.Fridge], [K.Office]: [O.Desk], [K.Shop]: [O.Counter, O.Shelf], [K.Farm]: [],
    [K.Station]: [], [K.Hall]: [], [K.Cafe]: [O.Counter, O.Table], [K.Restaurant]: [], [K.Hospital]: [], [K.College]: [O.Desk],
    [K.Senior]: [O.Bed, O.Fridge], [K.Prison]: [O.Cell], [K.FireStation]: [], [K.Park]: [], [K.Works]: [O.Desk],
  }
  for (const seed of SEEDS) {
    const city = generate(seed)
    const armory = city.id[city.obj.indexOf(O.Rack)]
    // Every rack is in the one room, the armory.
    // And where the armory is a room of its own, no door or window of it gives on the street.
    const station = city.buildings.find(b => b.kind === K.Station)!
    if (station.rooms.length > 1) {
      assert.ok(!city.rooms[armory].doors.some(d => station.doors.includes(d)), `the armory opens on the street on seed ${seed}`)
      city.window.forEach((w, c) => { if (w) assert.ok(![c - 1, c + 1, c - W, c + W].some(n => city.tile[n] === T.Floor && city.id[n] === armory), `a window on the armory on seed ${seed}`) })
      assert.ok(station.doors.length > 0)
    }
    city.obj.forEach((o, c) => { if (o === O.Rack) assert.equal(city.id[c], armory, `seed ${seed}`) })
    // The services each have a front desk; the hospital has its wards and the fire station somewhere to sit at a desk.
    const somewhere = (kind: number, o: number): boolean => city.obj.some((x, c) => x === o && city.tile[c] === T.Floor && city.rooms[city.id[c]].kind === kind)
    for (const kind of [K.Station, K.FireStation, K.Hospital]) assert.ok(somewhere(kind, O.Counter), `no front desk in kind ${kind} on seed ${seed}`)
    assert.ok(somewhere(K.Hospital, O.Ward) && somewhere(K.FireStation, O.Desk), `seed ${seed}`)
    assert.equal(city.rooms[armory].kind, K.Station)
    // The station has its desks and its cells, a room of one or the other, never both.
    const stationRooms = city.rooms.filter(r => r.kind === K.Station)
    const holds = (r: typeof stationRooms[number], o: number): boolean => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (city.obj[cell(x, y)] === o) return true; return false }
    assert.ok(stationRooms.some(r => holds(r, O.Desk)) && stationRooms.some(r => holds(r, O.Cell)), `seed ${seed}`)
    if (stationRooms.length > 2) for (const r of stationRooms) assert.ok(!(holds(r, O.Desk) && holds(r, O.Cell)), `seed ${seed}`)
    for (let c = 0; c < W * H; c++) if (city.obj[c]) assert.equal(city.tile[c], T.Floor)
    city.rooms.forEach((r, ri) => {
      if (ri === armory) return
      const has = new Set<number>()
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) has.add(city.obj[cell(x, y)])
      for (const o of needs[r.kind]) assert.ok(has.has(o), `a kind ${r.kind} room ${r.w}x${r.h} lacks object ${o} on seed ${seed}`)
    })
  }
})

test('the hospital has ward beds by the dozen', () => {
  const city = generate(1)
  assert.ok(city.obj.filter(o => o === O.Ward).length >= 24)
})
