// Walls, doors and roofs. The wall block, the door and what is left of each when it is
// broken are Blender models (blender/make_assets.py), instanced. Walls stand low, so the
// rooms can be seen into from the game's angle; from far off each building wears a roof.

import { BoxGeometry, Color, InstancedMesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, SRGBColorSpace, type BufferGeometry, type Material, type Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { H, K, T, W, cell, isOpenLot, type City } from '../sim/city.ts'
import { hash } from '../sim/rng.ts'
import { block, model } from './props.ts'

export const WALL_H = 1
// A wall beside a fire is left this much darker; a clean one is as it was modelled.
const SOOT = new Color(0.66, 0.64, 0.63), CLEAN = new Color(1, 1, 1)
const DOOR_H = 0.8
// A door swings a quarter turn open, this much of it a paint.
const DOOR_SWING = 0.2
const ROOF_T = 0.3
// A roof is more than a slab. A house's steps up to a ridge, each step so much in from the last and so high;
// any other roof is flat, with a low wall round its edge, a little darker than the roof.
const ROOF_STEPS = 2
const ROOF_STEP_IN = 0.7
const ROOF_STEP_H = 0.2
const PARAPET_H = 0.16
const PARAPET_W = 0.22
const PARAPET_SHADE = 0.8
// The most boxes a roof is made of: the slab and a parapet's four sides.
const ROOF_BOXES = 5
// What stands on a roof, by the kind of building: each a model and how many cells of roof there are to one of it
// (none: just the one). A house has its chimney, a kitchen its extractor, the big blocks their ventilation, pipes and tanks.
const ROOFTOP: Partial<Record<number, readonly (readonly [string, number?])[]>> = {
  [K.Home]: [['roof-chimney']],
  [K.Shop]: [['roof-vent']],
  [K.Cafe]: [['roof-duct']],
  [K.Restaurant]: [['roof-duct'], ['roof-vent']],
  [K.Office]: [['roof-vent', 40], ['roof-pipes', 90]],
  [K.Hall]: [['roof-vent', 40], ['roof-pipes', 90]],
  [K.College]: [['roof-vent', 50], ['roof-tank']],
  [K.Hospital]: [['roof-vent', 35], ['roof-pipes', 70], ['roof-tank']],
  [K.Senior]: [['roof-vent', 60], ['roof-tank']],
  [K.Station]: [['roof-vent', 60], ['roof-pipes']],
  [K.FireStation]: [['roof-tank'], ['roof-vent', 60]],
  [K.Works]: [['roof-vent', 60], ['roof-pipes', 60], ['roof-tank']],
  [K.Prison]: [['roof-vent', 60], ['roof-pipes', 100]],
}
const ROOFTOP_SALT = 31
// How far in from a roof's edge its things stand, where the roof is big enough, and how often a place is tried for one.
const ROOFTOP_IN = 2
const ROOFTOP_TRIES = 8
// Drawn bigger than life, as the figures are: a roof is only seen from far off, where a thing a cell across is a speck.
const ROOFTOP_SCALE = 1.8
// Each wall block is drawn a little lighter or darker than the next, by its cell, so a wall is not one flat slab.
const WALL_SHADES = [0.9, 0.97, 1.04, 1.1] as const
const SHADE_MIX = 0x9e3779b1
// A door being pounded shakes on its hinges: how far (radians) and how fast (radians a tick).
const RATTLE = 0.13
const RATTLE_RATE = 2.3
// Cracks in a wall or a window that is being broken through: lines across each face of the block, from its top down.
// Each is a run of points on a face (across from -0.5 to 0.5, up from 0 to 1). The first is all a little damage shows;
// from CRACKED_BADLY of the way to giving, the rest are there too.
const CRACKS = [
  [[[-0.15, 0.96], [-0.05, 0.8], [-0.2, 0.62], [-0.02, 0.45]]],
  [
    [[-0.15, 0.96], [-0.05, 0.8], [-0.2, 0.62], [-0.02, 0.45], [0.1, 0.3], [-0.05, 0.12], [0.05, 0.03]],
    [[-0.05, 0.8], [0.2, 0.7], [0.32, 0.82]], [[0.1, 0.3], [0.3, 0.22], [0.38, 0.05]], [[-0.2, 0.62], [-0.38, 0.5]],
  ],
] as const
const CRACKED_BADLY = 0.5
const CRACK_WIDE = 0.035
// How far a crack stands off the face it is on, so it is drawn over it and not through it.
const CRACK_OFF = 0.008
const CRACK_COLOUR = '#131116'
// The most walls and windows that can be cracked, lightly or badly, at once.
const CRACKS_MAX = 2048

// One stage of cracks as a shape: its lines on all four faces of a block a cell across and one high.
function cracked(lines: readonly (readonly (readonly [number, number])[])[]): BufferGeometry {
  const pieces: BufferGeometry[] = []
  for (let face = 0; face < 4; face++) for (const line of lines) for (let k = 1; k < line.length; k++) {
    const [u0, v0] = line[k - 1], [u1, v1] = line[k]
    pieces.push(new BoxGeometry(Math.hypot(u1 - u0, v1 - v0) + CRACK_WIDE, CRACK_WIDE, CRACK_OFF)
      .rotateZ(Math.atan2(v1 - v0, u1 - u0)).translate((u0 + u1) / 2, (v0 + v1) / 2, 0.5 + CRACK_OFF).rotateY(face * Math.PI / 2))
  }
  return mergeGeometries(pieces)
}

export type Buildings = {
  walls: InstancedMesh
  windows: InstancedMesh
  doors: InstancedMesh
  roofs: InstancedMesh
  // The rubble of walls holed through, and the wreck of doors broken.
  rubble: InstancedMesh
  wrecks: InstancedMesh
  // Redraws the door or the wall on a cell after the sim changed its tile.
  setCell(cell: number): void
  // Smokes or cleans the wall (or window) on a cell: darkened by a fire beside it.
  smoke(cell: number, sooty: boolean): void
  // Swings the doors that are opening or shutting a little further. True while any is still moving.
  swing(): boolean
  // The cracks in walls and windows, lightly and badly broken.
  cracks: InstancedMesh[]
  // Draws the doors as plain blocks, for a slow machine, or as modelled.
  plain(on: boolean): void
  // Shakes the shut doors on these cells, as they are at the time t, and stills the ones shaken before.
  rattle(cells: Iterable<number>, t: number): void
  // Cracks the wall or window on a cell by how far it is to giving way (0 to 1), or clears it at 0.
  strain(cell: number, share: number): void
}

// Instances that come and go by cell: the last takes the place of one removed.
export function scatter(geometry: BufferGeometry, material: Material, most: number): { mesh: InstancedMesh; put(key: number, matrix: Matrix4): void; drop(key: number): void } {
  const mesh = new InstancedMesh(geometry, material, most)
  mesh.count = 0
  mesh.frustumCulled = false
  const at = new Map<number, number>(), keys: number[] = []
  const swap = new Object3D().matrix
  return {
    mesh,
    put(key, matrix) {
      let i = at.get(key)
      if (i === undefined) { i = mesh.count++; at.set(key, i); keys[i] = key }
      mesh.setMatrixAt(i, matrix)
      mesh.instanceMatrix.needsUpdate = true
    },
    drop(key) {
      const i = at.get(key)
      if (i === undefined) return
      const last = --mesh.count
      if (i !== last) {
        mesh.getMatrixAt(last, swap)
        mesh.setMatrixAt(i, swap)
        keys[i] = keys[last]
        at.set(keys[i], i)
      }
      at.delete(key)
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}

export async function buildings(city: City): Promise<Buildings> {
  const loader = new GLTFLoader()
  const [wallModel, rubbleModel, doorModel, wreckModel, windowModel] = await Promise.all(['wall', 'wall-broken', 'door', 'door-broken', 'wall-window'].map(name => model(loader, name)))
  const material = new MeshLambertMaterial({ vertexColors: true })
  const at = new Object3D()
  const cells = (tile: number): number[] => {
    const out: number[] = []
    for (let c = 0; c < W * H; c++) if (city.tile[c] === tile) out.push(c)
    return out
  }

  const built = city.buildings.filter(b => !isOpenLot(b.kind))
  const roofs = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshLambertMaterial(), built.length * ROOF_BOXES)
  const colour = new Color()
  let boxes = 0
  const slab = (x: number, y: number, z: number, w: number, tall: number, h: number, shade: number): void => {
    at.position.set(x, y, z)
    at.rotation.set(0, 0, 0)
    at.scale.set(w, tall, h)
    at.updateMatrix()
    roofs.setMatrixAt(boxes, at.matrix)
    roofs.setColorAt(boxes++, shaded.copy(colour).multiplyScalar(shade))
  }
  const shaded = new Color()
  // What stands on the roofs: where each model goes, gathered before the meshes are made.
  const tops = new Map<string, Matrix4[]>()
  built.forEach((b, i) => {
    // The roof takes the floor's colour, which is what tells a station from a house.
    const room = city.rooms[b.rooms[0]]
    const rgba = city.base[cell(room.x, room.y)]
    colour.setRGB((rgba & 0xff) / 255, (rgba >> 8 & 0xff) / 255, (rgba >> 16 & 0xff) / 255, SRGBColorSpace)
    const mx = b.x + b.w / 2, mz = b.y + b.h / 2, top = WALL_H + ROOF_T
    slab(mx, WALL_H, mz, b.w, ROOF_T, b.h, 1)
    if (b.kind === K.Home) {
      for (let k = 1; k <= ROOF_STEPS; k++) {
        const w = b.w - 2 * k * ROOF_STEP_IN, h = b.h - 2 * k * ROOF_STEP_IN
        if (w > 0 && h > 0) slab(mx, top + (k - 1) * ROOF_STEP_H, mz, w, ROOF_STEP_H, h, 1 + k * (1 - PARAPET_SHADE) / ROOF_STEPS)
      }
    } else {
      for (const side of [-1, 1]) {
        slab(mx, top, mz + side * (b.h - PARAPET_W) / 2, b.w, PARAPET_H, PARAPET_W, PARAPET_SHADE)
        slab(mx + side * (b.w - PARAPET_W) / 2, top, mz, PARAPET_W, PARAPET_H, b.h - 2 * PARAPET_W, PARAPET_SHADE)
      }
    }
    // Each thing on a patch of the roof to itself (two cells by two, for the size they are drawn), picked and turned by the building, so a city is the same every time.
    const inX = b.w > 2 * ROOFTOP_IN + 1 ? ROOFTOP_IN : 0, inZ = b.h > 2 * ROOFTOP_IN + 1 ? ROOFTOP_IN : 0
    const taken = new Set<number>()
    let dice = 0
    const roll = (): number => hash(city.seed, i * ROOFTOP_TRIES * ROOF_BOXES + dice++, ROOFTOP_SALT)
    for (const [name, every] of ROOFTOP[b.kind] ?? []) {
      for (let n = every ? Math.max(1, Math.floor(b.w * b.h / every)) : 1; n > 0; n--) {
        for (let tries = 0; tries < ROOFTOP_TRIES; tries++) {
          const x = b.x + inX + Math.floor(roll() * (b.w - 2 * inX)), z = b.y + inZ + Math.floor(roll() * (b.h - 2 * inZ))
          if (taken.has(cell(x >> 1, z >> 1))) continue
          taken.add(cell(x >> 1, z >> 1))
          at.position.set(x + 0.5, top, z + 0.5)
          at.rotation.set(0, Math.floor(roll() * 4) * Math.PI / 2, 0)
          at.scale.setScalar(ROOFTOP_SCALE)
          at.updateMatrix()
          if (!tops.has(name)) tops.set(name, [])
          tops.get(name)!.push(at.matrix.clone())
          break
        }
      }
    }
  })
  roofs.count = boxes
  at.rotation.set(0, 0, 0)
  at.scale.set(1, 1, 1)
  // They are the roofs' children: seen when the roofs are, and gone with them when the view comes close.
  for (const [name, places] of tops) {
    const mesh = new InstancedMesh(await model(loader, name), material, places.length)
    places.forEach((m, k) => mesh.setMatrixAt(k, m))
    mesh.frustumCulled = false
    roofs.add(mesh)
  }

  // Walls: a block a cell; holed through, the block goes and its rubble lies there instead.
  // The windows are the city's: a wall block that is one is drawn as one, its glass along its wall.
  const allWalls = cells(T.Wall)
  const turned = new Map<number, number>()
  for (const c of allWalls) if (city.window[c]) turned.set(c, city.window[c])
  const wallCells = allWalls.filter(c => !turned.has(c)), windowCells = allWalls.filter(c => turned.has(c))
  const walls = new InstancedMesh(wallModel, material, wallCells.length)
  const windows = new InstancedMesh(windowModel, material, windowCells.length)
  const wallAt = new Map(wallCells.map((c, i) => [c, i]))
  const windowAt = new Map(windowCells.map((c, i) => [c, i]))
  const rubble = scatter(rubbleModel, material, wallCells.length)
  const wall = (c: number): void => {
    const standing = city.tile[c] === T.Wall
    at.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
    // A window's glass lies along its wall: as modelled for a wall running east and west, a quarter turned for one running north and south.
    at.rotation.set(0, turned.get(c) === 2 ? Math.PI / 2 : 0, 0)
    at.scale.set(1, standing ? WALL_H : 0, 1)
    at.updateMatrix()
    if (turned.has(c)) windows.setMatrixAt(windowAt.get(c)!, at.matrix)
    else walls.setMatrixAt(wallAt.get(c)!, at.matrix)
    if (standing) { rubble.drop(c); return }
    // The rubble turned a quarter this way or that, by its cell, so no two heaps lie alike.
    at.rotation.set(0, (Math.imul(c, SHADE_MIX) >>> 28) % 4 * Math.PI / 2, 0)
    at.scale.set(1, 1, 1)
    at.updateMatrix()
    rubble.put(c, at.matrix)
  }
  windowCells.forEach(c => wall(c))
  wallCells.forEach((c, i) => {
    wall(c)
    walls.setColorAt(i, colour.setScalar(WALL_SHADES[(Math.imul(c, SHADE_MIX) >>> 24) % WALL_SHADES.length]))
  })

  // Doors: a panel hung at one end of its cell, lying along its wall when shut.
  const doorCells = cells(T.DoorClosed)
  const doors = new InstancedMesh(doorModel, material, doorCells.length)
  const doorBlock = block(doorModel)
  const plain = (on: boolean): void => { doors.geometry = on ? doorBlock : doorModel }
  const doorAt = new Map(doorCells.map((c, i) => [c, i]))
  const wrecks = scatter(wreckModel, material, doorCells.length)
  // How far open each is (0 shut, 1 open), where it is going, and the ones on the move.
  const open = new Float32Array(doorCells.length), want = new Float32Array(doorCells.length)
  const moving = new Set<number>()
  const hang = (i: number, shake = 0): void => {
    const c = doorCells[i], x = c % W, z = Math.floor(c / W)
    const broken = city.tile[c] === T.DoorBroken
    const alongX = [c - 1, c + 1].some(n => city.tile[n] === T.Wall || city.tile[n] === T.Hole)
    at.position.set(alongX ? x : x + 0.5, 0, alongX ? z + 0.5 : z)
    at.rotation.set(0, alongX ? 0 : -Math.PI / 2, 0)
    at.scale.set(1, DOOR_H, 1)
    at.updateMatrix()
    // A broken door is gone from its hinges: what is left of it lies in the frame.
    if (broken) wrecks.put(c, at.matrix)
    else wrecks.drop(c)
    at.rotation.y += open[i] * Math.PI / 2 + shake
    at.scale.set(1, broken ? 0 : DOOR_H, 1)
    at.updateMatrix()
    doors.setMatrixAt(i, at.matrix)
    at.rotation.set(0, 0, 0)
  }
  doorCells.forEach((_, i) => hang(i))

  const setCell = (c: number): void => {
    const d = doorAt.get(c)
    if (d !== undefined) {
      want[d] = city.tile[c] === T.DoorOpen ? 1 : 0
      moving.add(d)
    } else if (wallAt.has(c) || windowAt.has(c)) {
      wall(c)
      walls.instanceMatrix.needsUpdate = windows.instanceMatrix.needsUpdate = true
    }
  }
  const swing = (): boolean => {
    // Asked before the loop: a door broken where it stood is rehung and done in the one pass, and must still be redrawn.
    const any = moving.size > 0
    for (const d of moving) {
      const left = want[d] - open[d]
      open[d] = Math.abs(left) <= DOOR_SWING ? want[d] : open[d] + Math.sign(left) * DOOR_SWING
      hang(d)
      if (open[d] === want[d]) moving.delete(d)
    }
    if (any) doors.instanceMatrix.needsUpdate = true
    return moving.size > 0
  }
  const smoke = (c: number, sooty: boolean): void => {
    const mesh = windowAt.has(c) ? windows : wallAt.has(c) ? walls : null
    if (!mesh) return
    mesh.setColorAt((windowAt.get(c) ?? wallAt.get(c))!, sooty ? SOOT : CLEAN)
    mesh.instanceColor!.needsUpdate = true
  }
  const rattled = new Set<number>()
  const rattle = (pounded: Iterable<number>, t: number): void => {
    let any = rattled.size > 0
    for (const d of rattled) hang(d)
    rattled.clear()
    for (const c of pounded) {
      const d = doorAt.get(c)
      if (d === undefined || city.tile[c] !== T.DoorClosed) continue
      hang(d, Math.sin(t * RATTLE_RATE + c) * RATTLE)
      rattled.add(d)
      any = true
    }
    if (any) doors.instanceMatrix.needsUpdate = true
  }
  const cracks = CRACKS.map(lines => scatter(cracked(lines), new MeshBasicMaterial({ color: CRACK_COLOUR }), CRACKS_MAX))
  const stageOf = new Map<number, number>()
  const strain = (c: number, share: number): void => {
    const stage = share <= 0 || city.tile[c] !== T.Wall ? -1 : share < CRACKED_BADLY ? 0 : 1
    const was = stageOf.get(c) ?? -1
    if (stage === was) return
    if (was >= 0) { cracks[was].drop(c); stageOf.delete(c) }
    // ponytail: past the most, a newly cracked wall shows nothing; raise CRACKS_MAX if a city ever has that many under attack.
    if (stage < 0 || cracks[stage].mesh.count >= CRACKS_MAX) return
    at.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
    at.rotation.set(0, 0, 0)
    at.scale.set(1, WALL_H, 1)
    at.updateMatrix()
    cracks[stage].put(c, at.matrix)
    stageOf.set(c, stage)
  }
  return { walls, windows, doors, roofs, rubble: rubble.mesh, wrecks: wrecks.mesh, setCell, swing, smoke, cracks: cracks.map(c => c.mesh), rattle, strain, plain }
}
