// Walls, doors and roofs. The wall block, the door and what is left of each when it is
// broken are Blender models (blender/make_assets.py), instanced. Walls stand low, so the
// rooms can be seen into from the game's angle; from far off each building wears a roof.

import { BoxGeometry, Color, InstancedMesh, MeshLambertMaterial, Object3D, SRGBColorSpace, type BufferGeometry, type Material, type Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { H, T, W, cell, isOpenLot, type City } from '../sim/city.ts'
import { model } from './props.ts'

export const WALL_H = 1
// A wall beside a fire is left this much darker; a clean one is as it was modelled.
const SOOT = new Color(0.38, 0.36, 0.35), CLEAN = new Color(1, 1, 1)
const DOOR_H = 0.8
// A door swings a quarter turn open, this much of it a paint.
const DOOR_SWING = 0.2
const ROOF_T = 0.3
// Each wall block is drawn a little lighter or darker than the next, by its cell, so a wall is not one flat slab.
const WALL_SHADES = [0.9, 0.97, 1.04, 1.1] as const
const SHADE_MIX = 0x9e3779b1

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
  const roofs = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new MeshLambertMaterial(), built.length)
  const colour = new Color()
  built.forEach((b, i) => {
    at.position.set(b.x + b.w / 2, WALL_H, b.y + b.h / 2)
    at.scale.set(b.w, ROOF_T, b.h)
    at.updateMatrix()
    roofs.setMatrixAt(i, at.matrix)
    // The roof takes the floor's colour, which is what tells a station from a house.
    const room = city.rooms[b.rooms[0]]
    const rgba = city.base[cell(room.x, room.y)]
    roofs.setColorAt(i, colour.setRGB((rgba & 0xff) / 255, (rgba >> 8 & 0xff) / 255, (rgba >> 16 & 0xff) / 255, SRGBColorSpace))
  })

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
  const doorAt = new Map(doorCells.map((c, i) => [c, i]))
  const wrecks = scatter(wreckModel, material, doorCells.length)
  // How far open each is (0 shut, 1 open), where it is going, and the ones on the move.
  const open = new Float32Array(doorCells.length), want = new Float32Array(doorCells.length)
  const moving = new Set<number>()
  const hang = (i: number): void => {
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
    at.rotation.y += open[i] * Math.PI / 2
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
  return { walls, windows, doors, roofs, rubble: rubble.mesh, wrecks: wrecks.mesh, setCell, swing, smoke }
}
