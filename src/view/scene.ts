// The Three.js scene: the ground as one textured quad, the buildings and their
// furniture standing on it, under an isometric camera.

import { BufferAttribute, BufferGeometry, DataTexture, DirectionalLight, HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, NearestFilter, OrthographicCamera, RGBAFormat, SRGBColorSpace, Scene, WebGLRenderer } from 'three'
import { H, PALETTE, W, type City } from '../sim/city.ts'
import { hourOf, lightLevel, type Sim } from '../sim/sim.ts'
import { TILE, cameraSide, type View } from './iso.ts'
import { buildings } from './buildings.ts'
import { props } from './props.ts'
import { people } from './people.ts'

// The camera stands this far out along (1, 1, 1): past anything the city will ever hold.
const CAMERA_OUT = W + H
const MAX_PIXEL_RATIO = 2
const BACKGROUND = '#0c0c10'
// Below this zoom a building is a roof; from it on, low walls and the furniture inside.
const ROOF_ZOOM = 1.5
const SKY_LIGHT = 1.6
const SUN_LIGHT = 1.8
// The sun stands still over the city, so the shading turns with the view.
const SUN_FROM = [0.4, 1, 0.7] as const
// How much of the day's light the night takes away, by light level (the spec's night wash).
// ponytail: the night only dims; lamp glows and lit windows are still to draw.
const NIGHT_WASH = [0, 0.25, 0.55, 0.7] as const
// Shots drawn at once at most, and how high over the ground their lines run.
const SHOTS_MAX = 64
const SHOT_Y = 0.6

export type CityView = { resize(width: number, height: number): void; render(view: View): void }

export async function createScene(canvas: HTMLCanvasElement, sim: Sim): Promise<CityView> {
  const { city } = sim
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO))
  renderer.setClearColor(BACKGROUND)
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 4 * CAMERA_OUT)
  const sun = new DirectionalLight('#ffffff', SUN_LIGHT)
  sun.position.set(...SUN_FROM)
  const sky = new HemisphereLight('#ffffff', '#404048', SKY_LIGHT)
  const land = ground(city)
  const { walls, doors, roofs, setCell } = buildings(city)
  const { furniture, lamps } = await props(city)
  const folk = await people(sim)
  const shotAt = new BufferAttribute(new Float32Array(SHOTS_MAX * 6), 3)
  const shots = new LineSegments(new BufferGeometry().setAttribute('position', shotAt), new LineBasicMaterial({ color: PALETTE.flash }))
  shots.frustumCulled = false
  scene.add(land, sky, sun, walls, doors, roofs, furniture, lamps, folk.mesh, shots)

  return {
    resize(width, height) {
      renderer.setSize(width, height, false)
      camera.left = -width / 2 / TILE
      camera.right = width / 2 / TILE
      camera.top = height / 2 / TILE
      camera.bottom = -height / 2 / TILE
    },
    render(view) {
      camera.zoom = view.zoom
      roofs.visible = view.zoom < ROOF_ZOOM
      furniture.visible = !roofs.visible
      for (const c of sim.changed) setCell(c)
      sim.changed.length = 0
      // A stain, a broken door or a hole is a new colour on the ground.
      if (sim.repaint) { land.material.map!.needsUpdate = true; sim.repaint = false }
      folk.update()
      const count = Math.min(sim.flashes.length / 3, SHOTS_MAX)
      for (let k = 0; k < count; k++) {
        const from = sim.flashes[k * 3], to = sim.flashes[k * 3 + 1]
        shotAt.setXYZ(k * 2, from % W + 0.5, SHOT_Y, Math.floor(from / W) + 0.5)
        shotAt.setXYZ(k * 2 + 1, to % W + 0.5, SHOT_Y, Math.floor(to / W) + 0.5)
      }
      shotAt.needsUpdate = true
      shots.geometry.setDrawRange(0, count * 2)
      const day = 1 - NIGHT_WASH[lightLevel(hourOf(sim.tick))]
      land.material.color.setScalar(day)
      sky.intensity = SKY_LIGHT * day
      sun.intensity = SUN_LIGHT * day
      const [sx, sz] = cameraSide(view.turn)
      camera.position.set(view.tx + sx * CAMERA_OUT, CAMERA_OUT, view.tz + sz * CAMERA_OUT)
      camera.lookAt(view.tx, 0, view.tz)
      camera.updateProjectionMatrix()
      renderer.render(scene, camera)
    },
  }
}

// One quad the size of the map, a texel a cell: streets, floors, walls and doors are
// only colours for now. Texture row 0 is the map's row 0, so no flipping anywhere.
function ground(city: City): Mesh<BufferGeometry, MeshBasicMaterial> {
  const texture = new DataTexture(new Uint8Array(city.base.buffer), W, H, RGBAFormat)
  texture.magFilter = NearestFilter
  texture.minFilter = NearestFilter
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, W, 0, 0, 0, 0, H, W, 0, H]), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2))
  geometry.setIndex([0, 2, 1, 1, 2, 3])
  return new Mesh(geometry, new MeshBasicMaterial({ map: texture }))
}
