import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { TILE, TURNS, ZOOM_MAX, cameraSide, groundAt, groundToScreen, pan, rotate, screenToGround, zoomAt, type View } from './iso.ts'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`)

test('ground to screen and back is the same point, at every turn', () => {
  for (let turn = 0; turn < TURNS; turn++) {
    const [sx, sy] = groundToScreen(7, -3, turn)
    const [dx, dz] = screenToGround(sx, sy, turn)
    near(dx, 7)
    near(dz, -3)
  }
})

test('the middle of the screen is the view target, and up the screen is away from the camera', () => {
  const view: View = { tx: 100, tz: 50, zoom: 2, turn: 0 }
  assert.deepEqual(groundAt(view, 400, 300, 800, 600), [100, 50])
  const [x, z] = groundAt(view, 400, 200, 800, 600)
  assert.ok(x < 100 && z < 50)
})

test('the arithmetic agrees with a Three.js camera at every turn', () => {
  for (let turn = 0; turn < TURNS; turn++) agrees({ tx: 100, tz: 50, zoom: 2, turn })
})

function agrees(view: View): void {
  const width = 800, height = 600
  const camera = new OrthographicCamera(-width / 2 / TILE, width / 2 / TILE, height / 2 / TILE, -height / 2 / TILE, 0.1, 1000)
  camera.zoom = view.zoom
  const [sx, sz] = cameraSide(view.turn)
  camera.position.set(view.tx + sx * 100, 100, view.tz + sz * 100)
  camera.lookAt(view.tx, 0, view.tz)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  const [gx, gz] = groundAt(view, 650, 120, width, height)
  const p = new Vector3(gx, 0, gz).project(camera)
  near((p.x + 1) / 2 * width, 650)
  near((1 - p.y) / 2 * height, 120)
}

test('four quarter turns come back round, and a turn keeps the middle of the screen', () => {
  const view: View = { tx: 100, tz: 50, zoom: 2, turn: 0 }
  rotate(view, -1)
  assert.equal(view.turn, 3)
  assert.deepEqual(groundAt(view, 400, 300, 800, 600), [100, 50])
  rotate(view, 1)
  assert.equal(view.turn, 0)
})

test('zooming keeps the ground under the cursor, and stops at the limits', () => {
  const view: View = { tx: 100, tz: 50, zoom: 1, turn: 1 }
  const before = groundAt(view, 123, 456, 800, 600)
  zoomAt(view, 4, 123, 456, 800, 600)
  const after = groundAt(view, 123, 456, 800, 600)
  near(after[0], before[0])
  near(after[1], before[1])
  zoomAt(view, 1000, 400, 300, 800, 600)
  assert.equal(view.zoom, ZOOM_MAX)
})

test('dragging moves the ground with the pointer', () => {
  const view: View = { tx: 100, tz: 50, zoom: 2, turn: 3 }
  const before = groundAt(view, 300, 300, 800, 600)
  pan(view, 40, -25)
  const after = groundAt(view, 340, 275, 800, 600)
  near(after[0], before[0])
  near(after[1], before[1])
})
