// The people: one instanced figure (made in Blender, white, tinted here), moved to
// its person's cell each paint.

import { Color, InstancedMesh, MeshLambertMaterial } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { PALETTE, W } from '../sim/city.ts'
import type { Sim } from '../sim/sim.ts'
import { model } from './props.ts'

const FIGURE_MODEL = 'figure'
// People who share a cell stand apart on a 3 by 3 of places this far from each other.
const SPREAD = 0.28
const PLACES = 3
const MATRIX = 16

export async function people(sim: Sim): Promise<{ mesh: InstancedMesh; update(): void }> {
  const mesh = new InstancedMesh(await model(new GLTFLoader(), FIGURE_MODEL), new MeshLambertMaterial({ vertexColors: true }), sim.n)
  // The figures move, and the bounds three.js would cull by are taken once.
  mesh.frustumCulled = false
  const colour = new Color(PALETTE.person)
  const matrices = mesh.instanceMatrix.array
  for (let i = 0; i < sim.n; i++) {
    mesh.setColorAt(i, colour)
    matrices[i * MATRIX] = matrices[i * MATRIX + 5] = matrices[i * MATRIX + 10] = matrices[i * MATRIX + 15] = 1
  }
  return {
    mesh,
    // ponytail: figures jump a cell a tick; ease between cells if the walk looks jerky up close.
    update() {
      for (let i = 0; i < sim.n; i++) {
        const c = sim.pos[i]
        matrices[i * MATRIX + 12] = c % W + 0.5 + (i % PLACES - 1) * SPREAD
        matrices[i * MATRIX + 14] = Math.floor(c / W) + 0.5 + (Math.floor(i / PLACES) % PLACES - 1) * SPREAD
      }
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
