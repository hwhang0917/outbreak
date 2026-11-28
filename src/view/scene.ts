// The Three.js scene: the ground as one textured quad under an isometric camera.

import { BufferAttribute, BufferGeometry, DataTexture, Mesh, MeshBasicMaterial, NearestFilter, OrthographicCamera, RGBAFormat, SRGBColorSpace, Scene, WebGLRenderer } from 'three'
import { H, W, type City } from '../sim/city.ts'
import { TILE, cameraSide, type View } from './iso.ts'

// The camera stands this far out along (1, 1, 1): past anything the city will ever hold.
const CAMERA_OUT = W + H
const MAX_PIXEL_RATIO = 2
const BACKGROUND = '#0c0c10'

export type CityView = { resize(width: number, height: number): void; render(view: View): void }

export function createScene(canvas: HTMLCanvasElement, city: City): CityView {
  const renderer = new WebGLRenderer({ canvas })
  renderer.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO))
  renderer.setClearColor(BACKGROUND)
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 4 * CAMERA_OUT)
  scene.add(ground(city))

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
function ground(city: City): Mesh {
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
