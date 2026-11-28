// Walls, doors and roofs as instanced boxes. Walls stand low, so the rooms can be
// seen into from the game's angle; from far off each building wears a roof instead.

import { BoxGeometry, Color, InstancedMesh, MeshLambertMaterial, Object3D, SRGBColorSpace } from 'three'
import { H, K, PALETTE, T, W, cell, type City } from '../sim/city.ts'

export const WALL_H = 1
const DOOR_H = 0.8
// An open door is drawn as its threshold.
const DOOR_OPEN_H = 0.05
const ROOF_T = 0.3
// The palette's wall is near black, which hides the shading that makes it read as a block.
const WALL_3D = '#4a4a52'

export type Buildings = {
  walls: InstancedMesh
  doors: InstancedMesh
  roofs: InstancedMesh
  // Redraws the door or the wall on a cell after the sim changed its tile.
  setCell(cell: number): void
}

export function buildings(city: City): Buildings {
  // A unit box standing on the ground at its footprint's centre.
  const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const at = new Object3D()
  const cells = (tile: number): number[] => {
    const out: number[] = []
    for (let c = 0; c < W * H; c++) if (city.tile[c] === tile) out.push(c)
    return out
  }
  const blocks = (list: number[], height: number, colour: string): InstancedMesh => {
    const mesh = new InstancedMesh(box, new MeshLambertMaterial({ color: colour }), list.length)
    list.forEach((c, i) => {
      at.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
      at.scale.set(1, height, 1)
      at.updateMatrix()
      mesh.setMatrixAt(i, at.matrix)
    })
    return mesh
  }

  const built = city.buildings.filter(b => b.kind !== K.Farm)
  const roofs = new InstancedMesh(box, new MeshLambertMaterial(), built.length)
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

  const doorCells = cells(T.DoorClosed)
  const doors = blocks(doorCells, DOOR_H, PALETTE.door)
  const doorAt = new Map(doorCells.map((c, i) => [c, i]))
  const wallCells = cells(T.Wall)
  const walls = blocks(wallCells, WALL_H, WALL_3D)
  const wallAt = new Map(wallCells.map((c, i) => [c, i]))
  // A broken door and a wall holed through are gone: the ground's colour shows them.
  const HEIGHT: Partial<Record<number, number>> = { [T.DoorClosed]: DOOR_H, [T.DoorOpen]: DOOR_OPEN_H, [T.Wall]: WALL_H }
  const setCell = (c: number): void => {
    const mesh = doorAt.has(c) ? doors : walls, i = doorAt.get(c) ?? wallAt.get(c)
    if (i === undefined) return
    at.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
    at.scale.set(1, HEIGHT[city.tile[c]] ?? 0, 1)
    at.updateMatrix()
    mesh.setMatrixAt(i, at.matrix)
    mesh.instanceMatrix.needsUpdate = true
  }
  return { walls, doors, roofs, setCell }
}
