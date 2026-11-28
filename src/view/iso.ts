// The isometric view's arithmetic, kept free of Three.js so it can be tested.
// The camera looks along (-1, -1, -1); one cell is one world unit, and cell (x, y)
// covers the ground from (x, 0, y) to (x + 1, 0, y + 1).

import { H, W } from '../sim/city.ts'

// Screen pixels to a world unit at zoom 1.
export const TILE = 4
// Not the spec's 1: seen at an angle the map is wider than a screen at 1, so the view may pull back further.
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 16

// How far the ground runs under one unit of screen height: 1 / sin of the camera's pitch, over √2 for each axis.
const DEPTH = Math.sqrt(1.5)

// The point of the ground at the middle of the screen, and the zoom.
export type View = { tx: number; tz: number; zoom: number }

// An offset on the screen (right and up, in world units) as an offset on the ground.
export function screenToGround(sx: number, sy: number): [number, number] {
  return [sx * Math.SQRT1_2 - sy * DEPTH, -sx * Math.SQRT1_2 - sy * DEPTH]
}

export function groundToScreen(dx: number, dz: number): [number, number] {
  return [(dx - dz) * Math.SQRT1_2, -(dx + dz) / (2 * DEPTH)]
}

// The ground under a pixel of a width × height screen.
export function groundAt(view: View, px: number, py: number, width: number, height: number): [number, number] {
  const scale = TILE * view.zoom
  const [dx, dz] = screenToGround((px - width / 2) / scale, (height / 2 - py) / scale)
  return [view.tx + dx, view.tz + dz]
}

export function pan(view: View, dxPx: number, dyPx: number): void {
  const scale = TILE * view.zoom
  const [dx, dz] = screenToGround(dxPx / scale, -dyPx / scale)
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
