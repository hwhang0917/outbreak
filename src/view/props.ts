// Furniture and street lamps: one instanced mesh a model, the models made in Blender
// (blender/make_assets.py) and coloured by their vertices.

import { Group, InstancedMesh, Mesh, MeshLambertMaterial, Object3D, type BufferGeometry } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { H, O, W, type City } from '../sim/city.ts'

const urls = import.meta.glob<string>('../../assets/*.glb', { query: '?url', import: 'default', eager: true })

const MODEL_OF: Record<number, string> = {
  [O.Bed]: 'prop-bed', [O.Fridge]: 'prop-fridge', [O.Desk]: 'prop-desk', [O.Counter]: 'prop-counter',
  [O.Shelf]: 'prop-shelf', [O.Cell]: 'prop-cell', [O.Ward]: 'prop-ward', [O.Rack]: 'prop-rack',
}
const LAMP_MODEL = 'street-lamp'

export async function model(loader: GLTFLoader, name: string): Promise<BufferGeometry> {
  const url = urls[`../../assets/${name}.glb`]
  if (!url) throw new Error(`assets/${name}.glb is missing: run blender/make_assets.py`)
  const gltf = await loader.loadAsync(url)
  let geometry: BufferGeometry | undefined
  gltf.scene.traverse(node => { if (node instanceof Mesh) geometry = node.geometry })
  if (!geometry) throw new Error(`assets/${name}.glb holds no mesh`)
  return geometry
}

// The furniture as one group (hidden under the roofs from far off) and the lamps apart.
export async function props(city: City): Promise<{ furniture: Group; lamps: InstancedMesh }> {
  const loader = new GLTFLoader()
  const material = new MeshLambertMaterial({ vertexColors: true })
  const at = new Object3D()
  const place = (geometry: BufferGeometry, cells: ArrayLike<number>): InstancedMesh => {
    const mesh = new InstancedMesh(geometry, material, cells.length)
    for (let i = 0; i < cells.length; i++) {
      at.position.set(cells[i] % W + 0.5, 0, Math.floor(cells[i] / W) + 0.5)
      at.updateMatrix()
      mesh.setMatrixAt(i, at.matrix)
    }
    return mesh
  }

  const byObject = new Map<number, number[]>()
  for (let c = 0; c < W * H; c++) {
    const o = city.obj[c]
    if (o === O.None) continue
    if (!byObject.has(o)) byObject.set(o, [])
    byObject.get(o)!.push(c)
  }
  const furniture = new Group()
  for (const [o, cells] of byObject) furniture.add(place(await model(loader, MODEL_OF[o]), cells))
  return { furniture, lamps: place(await model(loader, LAMP_MODEL), city.lamps) }
}
