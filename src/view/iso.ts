// The isometric view's arithmetic, kept free of Three.js so it can be tested.
// At turn 0 the camera looks along (-1, -1, -1); each turn swings it a quarter round
// the point it looks at. One cell is one world unit, and cell (x, y) covers the ground
// from (x, 0, y) to (x + 1, 0, y + 1).

import { H, W } from '../sim/city.ts'

// Screen pixels to a world unit at zoom 1.
export const TILE = 4
// Not the spec's 1: seen at an angle the map is wider than a screen at 1, so the view may pull back further.
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 16

// How far the ground runs under one unit of screen height: 1 / sin of the camera's pitch, over √2 for each axis.
const DEPTH = Math.sqrt(1.5)

export const TURNS = 4

// The point of the ground at the middle of the screen, the zoom, and the quarter turns (0 to 3).
export type View = { tx: number; tz: number; zoom: number; turn: number }

// A ground offset swung round by quarter turns.
function swing(dx: number, dz: number, turn: number): [number, number] {
  switch (turn & 3) {
    case 1: return [-dz, dx]
    case 2: return [-dx, -dz]
    case 3: return [dz, -dx]
    default: return [dx, dz]
  }
}

// Where the camera stands from the point it looks at, on the ground plane (its height is 1).
export const cameraSide = (turn: number): [number, number] => swing(1, 1, turn)

export function rotate(view: View, by: number): void {
  view.turn = (view.turn + by) & 3
}

// An offset on the screen (right and up, in world units) as an offset on the ground.
export function screenToGround(sx: number, sy: number, turn = 0): [number, number] {
  return swing(sx * Math.SQRT1_2 - sy * DEPTH, -sx * Math.SQRT1_2 - sy * DEPTH, turn)
}

export function groundToScreen(dx: number, dz: number, turn = 0): [number, number] {
  [dx, dz] = swing(dx, dz, TURNS - turn)
  return [(dx - dz) * Math.SQRT1_2, -(dx + dz) / (2 * DEPTH)]
}

// The ground under a pixel of a width × height screen.
export function groundAt(view: View, px: number, py: number, width: number, height: number): [number, number] {
  const scale = TILE * view.zoom
  const [dx, dz] = screenToGround((px - width / 2) / scale, (height / 2 - py) / scale, view.turn)
  return [view.tx + dx, view.tz + dz]
}

export function pan(view: View, dxPx: number, dyPx: number): void {
  const scale = TILE * view.zoom
  const [dx, dz] = screenToGround(dxPx / scale, -dyPx / scale, view.turn)
  view.tx = clamp(view.tx - dx, 0, W)
  view.tz = clamp(view.tz - dz, 0, H)
}

// Zoom keeping the ground under the pixel where it is.
export function zoomAt(view: View, zoom: number, px: number, py: number, width: number, height: number): void {
  const [gx, gz] = groundAt(view, px, py, width, height)
  view.zoom = clamp(zoom, ZOOM_MIN, ZOOM_MAX)
  const [nx, nz] = groundAt(view, px, py, width, height)
  view.tx = clamp(view.tx + gx - nx, 0, W)
  view.tz = clamp(view.tz + gz - nz, 0, H)
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
