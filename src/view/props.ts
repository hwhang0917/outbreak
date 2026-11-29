// Furniture and street lamps: one instanced mesh a model, the models made in Blender
// (blender/make_assets.py) and coloured by their vertices. Furniture comes in variants
// (prop-bed-a, -b, ...); each cell takes one, the same every time for that cell.

import { Color, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Object3D, type BufferGeometry, BoxGeometry, BufferAttribute, Vector3 } from 'three'
import { scatter } from './buildings.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { H, K, O, W, cellGates, type City } from '../sim/city.ts'

const urls = import.meta.glob<string>('../../assets/*.glb', { query: '?url', import: 'default', eager: true })

// Every model fetched ahead of its use, into the browser's cache: done while the player is still choosing a game,
// so the game that follows (a reload away) finds them there. One that fails is fetched again when it is wanted.
export function preload(): void {
  for (const url of Object.values(urls)) fetch(url).catch(() => { /* fetched again when wanted */ })
}

const MODEL_OF: Record<number, string> = {
  [O.Bed]: 'prop-bed', [O.Fridge]: 'prop-fridge', [O.Desk]: 'prop-desk', [O.Counter]: 'prop-counter',
  [O.Shelf]: 'prop-shelf', [O.Ward]: 'prop-ward', [O.Table]: 'prop-table', [O.Stove]: 'prop-stove', [O.Rack]: 'prop-rack',
  [O.Sofa]: 'prop-sofa', [O.Tv]: 'prop-tv', [O.Wardrobe]: 'prop-wardrobe', [O.Plant]: 'prop-plant',
  [O.Copier]: 'prop-copier', [O.Vending]: 'prop-vending', [O.Cooler]: 'prop-cooler', [O.Debris]: 'prop-debris',
  [O.Locker]: 'prop-locker', [O.Surgery]: 'prop-surgery', [O.RackShot]: 'prop-shotrack',
}
// A home's beds by how well off it is: bunks in a poor one, a plain bed, a divan in a rich one.
const BED_OF = ['prop-bunk', 'prop-bed', 'prop-divan'] as const
const LAMP_MODEL = 'street-lamp'
const DEBRIS_MODEL = 'prop-debris-a'
// The most furniture that can lie broken at once.
const DEBRIS_MAX = 20000
const NOTHING = new Matrix4().makeScale(0, 0, 0)
const SCORCHED = new Color(0.5, 0.47, 0.45), UNBURNT = new Color(1, 1, 1)
const CELL_BARS = 'cell-bars'
// What stands out of doors has a plain model of its own for a slow machine (the same shape, unbevelled), by this ending.
export const LOW_SUFFIX = '-low'
const CELL_GATE = 'cell-gate'
// A cage's gate swings open this far (radians) on the hinge at one end of its edge, this much of the way a paint.
const GATE_OPEN = 1.9
const GATE_SWING = 0.2
// The hinge, in the bars' own space: the end of the north edge of the cell.
const GATE_HINGE = [-0.5, 0, -0.47] as const
// The model's bars run along the north edge of its cell; so many quarter turns bring them to each other edge.
const BAR_SIDES = [[-W, 0], [-1, 1], [W, 2], [1, 3]] as const
// A cell's number, stirred, picks which variant of a piece of furniture stands on it.
const VARIANT_MIX = 0x9e3779b1
const VARIANT_SHIFT = 16

export async function model(loader: GLTFLoader, name: string): Promise<BufferGeometry> {
  const url = urls[`../../assets/${name}.glb`]
  if (!url) throw new Error(`assets/${name}.glb is missing: run blender/make_assets.py`)
  const gltf = await loader.loadAsync(url)
  let geometry: BufferGeometry | undefined
  gltf.scene.traverse(node => { if (node instanceof Mesh) geometry = node.geometry })
  if (!geometry) throw new Error(`assets/${name}.glb holds no mesh`)
  return geometry
}

// A model as one box: its bounds, in the average of its colours.
export function block(detailed: BufferGeometry): BufferGeometry {
  detailed.computeBoundingBox()
  const bounds = detailed.boundingBox!, size = bounds.getSize(new Vector3()), middle = bounds.getCenter(new Vector3())
  const box = new BoxGeometry(size.x, size.y, size.z).translate(middle.x, middle.y, middle.z)
  const colours = detailed.getAttribute('color'), mean = [0, 0, 0]
  if (colours) for (let k = 0; k < colours.count; k++) { mean[0] += colours.getX(k); mean[1] += colours.getY(k); mean[2] += colours.getZ(k) }
  const corners = box.getAttribute('position').count, shade = new Float32Array(corners * 3)
  for (let k = 0; k < corners; k++) for (let j = 0; j < 3; j++) shade[k * 3 + j] = colours ? mean[j] / colours.count : 1
  return box.setAttribute('color', new BufferAttribute(shade, 3))
}

// The furniture as one group (hidden under the roofs from far off) and the lamps apart.
export async function props(city: City): Promise<{ furniture: Group; lamps: InstancedMesh; wreck(cell: number): void; mend(cell: number): void; scorch(cell: number, burnt: boolean): void; plain(on: boolean): void; gate(k: number, open: boolean, broken: boolean): void; stand(cell: number): [InstancedMesh, number] | undefined }> {
  const loader = new GLTFLoader()
  const material = new MeshLambertMaterial({ vertexColors: true })
  const at = new Object3D()
  // Where each cell's furniture is drawn, so it can be taken away when it is broken.
  const stands = new Map<number, [InstancedMesh, number]>()
  const place = (geometry: BufferGeometry, cells: ArrayLike<number>): InstancedMesh => {
    const mesh = new InstancedMesh(geometry, material, cells.length)
    for (let i = 0; i < cells.length; i++) {
      stands.set(cells[i], [mesh, i])
      at.position.set(cells[i] % W + 0.5, 0, Math.floor(cells[i] / W) + 0.5)
      // Turned as the city has it: a quarter turn at a time, its back to a wall.
      at.rotation.set(0, city.spin[cells[i]] * Math.PI / 2, 0)
      at.updateMatrix()
      mesh.setMatrixAt(i, at.matrix)
    }
    at.rotation.set(0, 0, 0)
    return mesh
  }

  const names = Object.keys(urls).map(path => path.slice(path.lastIndexOf('/') + 1, -'.glb'.length))
  const byModel = new Map<string, number[]>()
  for (let c = 0; c < W * H; c++) {
    const o = city.obj[c]
    // A holding cell is not a thing a cell: its bars are drawn round the block of them, below.
    if (o === O.None || o === O.Cell) continue
    const room = city.rooms[city.id[c]]
    const stem = o === O.Bed && room?.kind === K.Home ? BED_OF[city.wealth[city.id[c]]] : MODEL_OF[o]
    const variants = names.filter(name => name.startsWith(`${stem}-`))
    if (!variants.length) throw new Error(`assets/${stem}-*.glb is missing: run blender/make_assets.py`)
    // The cell picks its variant: scattered, but the same on every visit.
    const name = variants[(Math.imul(c, VARIANT_MIX) >>> VARIANT_SHIFT) % variants.length]
    if (!byModel.has(name)) byModel.set(name, [])
    byModel.get(name)!.push(c)
  }
  const furniture = new Group()
  // Each kind of furniture as modelled, and as a plain block for a slow machine: one box the size of the model, in
  // the model's average colour. The same instances wear either, so what is broken or burnt stays so.
  const kinds: [InstancedMesh, BufferGeometry, BufferGeometry][] = []
  for (const [name, cells] of byModel) {
    const detailed = await model(loader, name), mesh = place(detailed, cells)
    kinds.push([mesh, detailed, block(detailed)])
    furniture.add(mesh)
  }
  const plain = (on: boolean): void => { for (const [mesh, detailed, simple] of kinds) mesh.geometry = on ? simple : detailed }
  // The bars of the holding cells: a length of them on every edge of a cell that is the block's edge, but where its gate is.
  const gateways = cellGates(city)
  const edges: [number, number][] = []
  for (let c = 0; c < W * H; c++) {
    if (city.obj[c] !== O.Cell) continue
    BAR_SIDES.forEach(([side, turn]) => { if (city.obj[c + side] !== O.Cell && !gateways.some(g => g.inside === c && g.outside === c + side)) edges.push([c, turn]) })
  }
  // The gates: bars of their own, hung at one end, swung by `gate` as someone goes through and gone once broken down.
  const gates = new InstancedMesh(await model(loader, CELL_GATE), material, gateways.length)
  const swung = new Float32Array(gateways.length).fill(-1), hung = new Matrix4(), turned = new Matrix4()
  const gate = (k: number, open: boolean, broken: boolean): void => {
    const want = broken ? -1 : open ? 1 : 0
    if (swung[k] === want) return
    // Broken or just mended it is set at once; else it swings.
    swung[k] = want < 0 || swung[k] < 0 ? want : swung[k] + Math.sign(want - swung[k]) * Math.min(GATE_SWING, Math.abs(want - swung[k]))
    const { inside, outside } = gateways[k]
    const turn = BAR_SIDES.find(([side]) => side === outside - inside)![1]
    at.position.set(inside % W + 0.5, 0, Math.floor(inside / W) + 0.5)
    at.rotation.set(0, turn * Math.PI / 2, 0)
    at.scale.setScalar(swung[k] < 0 ? 0 : 1)
    at.updateMatrix()
    at.scale.setScalar(1)
    at.rotation.set(0, 0, 0)
    // About the hinge: out to it, turned, and back.
    hung.makeTranslation(...GATE_HINGE).multiply(turned.makeRotationY(Math.max(0, swung[k]) * GATE_OPEN)).multiply(turned.makeTranslation(-GATE_HINGE[0], -GATE_HINGE[1], -GATE_HINGE[2]))
    gates.setMatrixAt(k, hung.premultiply(at.matrix))
    gates.instanceMatrix.needsUpdate = true
  }
  gateways.forEach((_, k) => gate(k, false, false))
  const bars = new InstancedMesh(await model(loader, CELL_BARS), material, edges.length)
  edges.forEach(([c, turn], k) => {
    at.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
    at.rotation.set(0, turn * Math.PI / 2, 0)
    at.updateMatrix()
    bars.setMatrixAt(k, at.matrix)
  })
  at.rotation.set(0, 0, 0)
  furniture.add(bars, gates)
  // Broken furniture: the thing itself is shrunk to nothing, and a heap of debris, turned by its cell, stands in its place.
  const heaps = scatter(await model(loader, DEBRIS_MODEL), material, DEBRIS_MAX)
  furniture.add(heaps.mesh)
  const lampModel = await model(loader, LAMP_MODEL), lamps = place(lampModel, city.lamps)
  kinds.push([lamps, lampModel, await model(loader, LAMP_MODEL + LOW_SUFFIX)])
  const gone = new Map<number, [InstancedMesh, number, Matrix4]>()
  const wreck = (c: number): void => {
    const stand = stands.get(c)
    if (!stand) return
    stands.delete(c)
    const was = new Matrix4()
    stand[0].getMatrixAt(stand[1], was)
    gone.set(c, [stand[0], stand[1], was])
    stand[0].setMatrixAt(stand[1], NOTHING)
    stand[0].instanceMatrix.needsUpdate = true
    at.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
    at.rotation.set(0, (Math.imul(c, VARIANT_MIX) >>> 28) / 16 * Math.PI * 2, 0)
    at.updateMatrix()
    heaps.put(c, at.matrix)
    at.rotation.set(0, 0, 0)
  }
  // Mended: the heap cleared and the thing stood back where it was.
  const mend = (c: number): void => {
    const was = gone.get(c)
    if (!was) return
    gone.delete(c)
    was[0].setMatrixAt(was[1], was[2])
    was[0].instanceMatrix.needsUpdate = true
    stands.set(c, [was[0], was[1]])
    heaps.drop(c)
  }
  // Furniture that stood in a fire is left blackened; cleaned when the floor under it is mended.
  const scorch = (c: number, burnt: boolean): void => {
    const stand = stands.get(c)
    if (!stand) return
    stand[0].setColorAt(stand[1], burnt ? SCORCHED : UNBURNT)
    stand[0].instanceColor!.needsUpdate = true
  }
  return { furniture, lamps, wreck, mend, scorch, stand: c => stands.get(c), gate, plain }
}
