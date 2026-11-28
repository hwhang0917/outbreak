// The people: one instanced figure (made in Blender, white, tinted here), moved to
// its person's cell and coloured by what they are each paint.

import { Color, InstancedMesh, MeshLambertMaterial } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { PALETTE, W } from '../sim/city.ts'
import { A, S, type Sim } from '../sim/sim.ts'
import { model } from './props.ts'

const FIGURE_MODEL = 'figure'
// People who share a cell stand apart on a 3 by 3 of places this far from each other.
const SPREAD = 0.28
const PLACES = 3
const MATRIX = 16
const TINT = {
  person: new Color(PALETTE.person), scared: new Color(PALETTE.scared), bitten: new Color(PALETTE.bitten),
  zombie: new Color(PALETTE.zombie), runner: new Color(PALETTE.runner), instant: new Color(PALETTE.instant),
  swarm: new Color(PALETTE.swarm), police: new Color(PALETTE.police), line: new Color(PALETTE.line),
  criminal: new Color(PALETTE.criminal), medic: new Color(PALETTE.medic), guard: new Color(PALETTE.guard),
}

function tint(sim: Sim, i: number): Color {
  if (sim.kind[i] === A.Zombie) return sim.runner ? TINT.runner : sim.instant ? TINT.instant : sim.swarm ? TINT.swarm : TINT.zombie
  if (sim.infect[i] > 0) return TINT.bitten
  if (sim.kind[i] === A.Police) return sim.state[i] === S.Hold ? TINT.line : TINT.police
  if (sim.kind[i] === A.Medic) return TINT.medic
  if (sim.kind[i] === A.Guard) return TINT.guard
  // Whoever carries loot is a criminal till the bag is put away at home.
  if (sim.loot[i] > 0) return TINT.criminal
  return sim.aware[i] > 0 ? TINT.scared : TINT.person
}

export async function people(sim: Sim): Promise<{ mesh: InstancedMesh; update(): void }> {
  const slots = sim.kind.length
  const mesh = new InstancedMesh(await model(new GLTFLoader(), FIGURE_MODEL), new MeshLambertMaterial({ vertexColors: true }), slots)
  // The figures move, and the bounds three.js would cull by are taken once.
  mesh.frustumCulled = false
  mesh.setColorAt(0, TINT.person)
  const matrices = mesh.instanceMatrix.array, colours = mesh.instanceColor!.array
  for (let i = 0; i < slots; i++) matrices[i * MATRIX + 15] = 1
  return {
    mesh,
    // ponytail: figures jump a cell a tick; ease between cells if the walk looks jerky up close.
    update() {
      mesh.count = sim.n
      for (let i = 0; i < sim.n; i++) {
        // A body, or a slot not in use, is no figure: scaled to nothing.
        const size = sim.kind[i] === A.None ? 0 : 1
        const c = sim.pos[i], m = i * MATRIX
        matrices[m] = matrices[m + 5] = matrices[m + 10] = size
        matrices[m + 12] = c % W + 0.5 + (i % PLACES - 1) * SPREAD
        matrices[m + 14] = Math.floor(c / W) + 0.5 + (Math.floor(i / PLACES) % PLACES - 1) * SPREAD
        const { r, g, b } = tint(sim, i)
        colours[i * 3] = r
        colours[i * 3 + 1] = g
        colours[i * 3 + 2] = b
      }
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    },
  }
}
