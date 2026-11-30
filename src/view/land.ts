// What stands on open ground, all of it made in Blender: the crops in the fields, at the
// stage the sim has each and a scarecrow here and there, grass on the lawns, trees and benches in the parks, and the
// barricade on a door the police hold.

import { Color, Group, InstancedMesh, MeshLambertMaterial, Object3D, type BufferGeometry } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { H, K, T, W, Z, isDoor, zoneAt } from '../sim/city.ts'
import { A, CROP_RIPE, S, SOIL, type Sim } from '../sim/sim.ts'
import { scatter } from './buildings.ts'
import { LOW_SUFFIX, block, model } from './props.ts'

// One lawn cell in so many bears a tuft; one park cell in so many a tree, or a bench.
const GRASS_EVERY = 3
const TREE_EVERY = 9
const BENCH_EVERY = 31
// And one cell of open ground along a street in so many a street tree.
const STREET_TREE_EVERY = 5
// And one farm field cell in so many a scarecrow: a few to a field, none in most rows.
const SCARECROW_EVERY = 157
const MIX = 0x9e3779b1
const SIDES = [1, -1, W, -W] as const
// A tree or a bench that has stood in a fire is left black; one that has not is as it was modelled.
const BURNT = new Color('#1c1917'), UNBURNT = new Color(1, 1, 1)
const BARRICADES_MAX = 256
// The stages' models, from seeded to ripe (bare soil has none).
const CROP_MODELS = ['crop-seed', 'crop-sprout', 'crop-grown', 'crop-ripe'] as const

export async function land(sim: Sim): Promise<{ group: Group; update(near: boolean): void; scorch(cell: number): void; plain(on: boolean): void }> {
  const { city } = sim
  const loader = new GLTFLoader()
  const material = new MeshLambertMaterial({ vertexColors: true })
  const group = new Group(), small = new Group()
  const at = new Object3D()
  const stir = (c: number): number => Math.imul(c, MIX) >>> 8
  // Stirred harder, for what is rare: by `stir` alone the cells picked came in pairs, side by side.
  const lone = (c: number): number => { const h = Math.imul(c, 0x85ebca6b); return Math.imul(h ^ h >>> 15, 0xc2b2ae35) >>> 16 }
  const stand = (c: number, turned: boolean): Object3D => {
    at.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
    // Turned a quarter this way or that by the cell, so a lawn is not a grid of the same tuft.
    at.rotation.set(0, turned ? stir(c) % 4 * Math.PI / 2 : 0, 0)
    at.updateMatrix()
    return at
  }
  // Each as modelled and as a plain block for a slow machine, as the furniture is.
  const kinds: [InstancedMesh, BufferGeometry, BufferGeometry][] = []
  const fixed = async (name: string, cells: number[]): Promise<InstancedMesh> => {
    const detailed = await model(loader, name)
    const mesh = new InstancedMesh(detailed, material, cells.length)
    // Grass has no plain model: one box does for a tuft, which that setting does not draw from afar anyway.
    kinds.push([mesh, detailed, name === 'grass' ? block(detailed) : await model(loader, name + LOW_SUFFIX)])
    cells.forEach((c, k) => mesh.setMatrixAt(k, stand(c, true).matrix))
    mesh.frustumCulled = false
    return mesh
  }

  const lawn: number[] = [], trees: number[] = [], benches: number[] = [], scarecrows: number[] = []
  for (let c = 0; c < W * H; c++) {
    const park = city.tile[c] === T.Field && city.rooms[city.id[c]].kind === K.Park
    if (city.tile[c] === T.Field && !park && lone(c) % SCARECROW_EVERY === 0) scarecrows.push(c)
    // A street tree: on the verge, the open ground beside the road, and never on a doorstep.
    const verge = city.tile[c] === T.Ground && SIDES.some(side => city.tile[c + side] === T.Street) && !SIDES.some(side => isDoor(city.tile[c + side]))
    if (verge && lone(c) % STREET_TREE_EVERY === 0) { trees.push(c); continue }
    if (park && stir(c) % TREE_EVERY === 0) trees.push(c)
    else if (park && stir(c) % BENCH_EVERY === 0) benches.push(c)
    else if ((park || (city.tile[c] === T.Ground && zoneAt(city, c % W, Math.floor(c / W)) !== Z.Downtown)) && stir(c) % GRASS_EVERY === 0) lawn.push(c)
  }
  const grass = await fixed('grass', lawn), wood = [await fixed('tree', trees), await fixed('bench', benches), await fixed('scarecrow', scarecrows)]
  small.add(grass)
  group.add(...wood, small)
  // Burnt ground: its grass is gone, and the tree, bench or scarecrow on it is charred (a scarecrow till new earth is spread round it).
  const lawnAt = new Map(lawn.map((c, k) => [c, k])), woodAt = [trees, benches, scarecrows].map(cells => new Map(cells.map((c, k) => [c, k])))
  // A burnt field on its way back: heaps of new earth, then ploughed ridges, then soil.
  const earth = [scatter(await model(loader, 'soil-dirt'), material, sim.fields.length * 2), scatter(await model(loader, 'soil-plowed'), material, sim.fields.length * 2)]
  for (const stage of earth) small.add(stage.mesh)
  const worked = new Uint8Array(W * H)
  const scorch = (c: number): void => {
    const soil = sim.soil[c]
    if (worked[c] !== soil) {
      if (worked[c] >= SOIL.Dirt) earth[worked[c] - SOIL.Dirt].drop(c)
      if (soil >= SOIL.Dirt) earth[soil - SOIL.Dirt].put(c, stand(c, soil === SOIL.Dirt).matrix)
      worked[c] = soil
    }
    const burnt = sim.charred[c] === 1 || soil === SOIL.Burnt, tuft = lawnAt.get(c)
    if (tuft !== undefined) {
      stand(c, true)
      at.scale.setScalar(burnt ? 0 : 1)
      at.updateMatrix()
      at.scale.setScalar(1)
      grass.setMatrixAt(tuft, at.matrix)
      grass.instanceMatrix.needsUpdate = true
    }
    woodAt.forEach((where, k) => {
      const i = where.get(c)
      if (i === undefined) return
      wood[k].setColorAt(i, burnt ? BURNT : UNBURNT)
      wood[k].instanceColor!.needsUpdate = true
    })
  }

  // The crops: each field cell's plant sits in the mesh of its stage, and moves when it grows or is picked.
  const stages = await Promise.all(CROP_MODELS.map(async name => scatter(await model(loader, name), material, sim.fields.length)))
  for (const stage of stages) small.add(stage.mesh)
  const shown = new Uint8Array(W * H)
  const crops = (): void => {
    for (const c of sim.fields) {
      const now = sim.crop[c]
      if (shown[c] === now) continue
      if (shown[c]) stages[shown[c] - 1].drop(c)
      if (now) stages[Math.min(now, CROP_RIPE) - 1].put(c, stand(c, false).matrix)
      shown[c] = now
    }
  }
  crops()

  const barricades = new InstancedMesh(await model(loader, 'barricade'), material, BARRICADES_MAX)
  barricades.frustumCulled = false
  group.add(barricades)

  return {
    group,
    scorch,
    // The trees, benches and scarecrows as plain blocks (the grass is not drawn at all on that setting's far view).
    plain(on) { for (const [mesh, detailed, simple] of kinds) mesh.geometry = on ? simple : detailed },
    // `near` is whether the view is close enough for grass and crops to be worth drawing.
    update(near) {
      small.visible = near
      crops()
      // A barricade across every door an officer holds, along the wall it is in.
      let count = 0
      for (let i = 0; i < sim.n && count < BARRICADES_MAX; i++) {
        const c = sim.pos[i]
        if (sim.kind[i] !== A.Police || sim.state[i] !== S.Hold || !sim.line[c]) continue
        const alongX = [c - 1, c + 1].some(n => city.tile[n] === T.Wall || city.tile[n] === T.Hole)
        at.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
        at.rotation.set(0, alongX ? 0 : Math.PI / 2, 0)
        at.updateMatrix()
        barricades.setMatrixAt(count++, at.matrix)
      }
      barricades.count = count
      barricades.instanceMatrix.needsUpdate = true
    },
  }
}
