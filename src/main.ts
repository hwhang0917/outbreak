// The page: setup, the pointer and the wheel, and a paint only when something changed.

import { H, PEOPLE, W, generate, type City } from './sim/city.ts'
import { createScene } from './view/scene.ts'
import { pan, zoomAt, type View } from './view/iso.ts'

const SEED_MAX = 1e6
// Wheel travel that doubles or halves the zoom.
const WHEEL_DOUBLE = 300

declare global {
  interface Window { __city?: City; __paints?: number }
}

const params = new URLSearchParams(location.search)
const num = (name: string, fallback: number): number => {
  const v = Number(params.get(name))
  return params.has(name) && Number.isFinite(v) ? v : fallback
}
const $ = <E extends HTMLElement>(id: string): E => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`index.html has no #${id}`)
  return el as E
}

const canvas = $<HTMLCanvasElement>('view')
const setup = $<HTMLDialogElement>('setup')
const seedBox = $<HTMLInputElement>('seed')
const popBox = $<HTMLInputElement>('pop')
const popOut = $<HTMLOutputElement>('pop-out')
const reroll = (): number => Math.floor(Math.random() * SEED_MAX)

if (params.has('seed')) start(num('seed', 1), num('pop', PEOPLE))
else {
  seedBox.value = String(reroll())
  popBox.max = popBox.value = String(PEOPLE)
  popOut.value = popBox.value
  popBox.oninput = () => { popOut.value = popBox.value }
  $('reroll').onclick = () => { seedBox.value = String(reroll()) }
  setup.onclose = () => {
    params.set('seed', seedBox.value)
    params.set('pop', popBox.value)
    history.replaceState(null, '', `?${params}`)
    start(Number(seedBox.value), Number(popBox.value))
  }
  setup.showModal()
}

function start(seed: number, people: number): void {
  const city = generate(seed, people)
  const scene = createScene(canvas, city)
  const view: View = { tx: num('cx', W / 2), tz: num('cy', H / 2), zoom: 1 }
  zoomAt(view, num('zoom', 1), 0, 0, 0, 0)
  $('seed-label').textContent = `seed ${seed}`
  window.__city = city
  window.__paints = 0

  // One paint a frame at most, and none while nothing changes.
  let queued = false
  const paint = (): void => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      scene.render(view)
      window.__paints!++
    })
  }
  const resize = (): void => {
    scene.resize(canvas.clientWidth, canvas.clientHeight)
    paint()
  }
  addEventListener('resize', resize)
  resize()

  canvas.onpointerdown = e => canvas.setPointerCapture(e.pointerId)
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    pan(view, e.movementX, e.movementY)
    paint()
  }
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    zoomAt(view, view.zoom * 2 ** (-e.deltaY / WHEEL_DOUBLE), e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight)
    paint()
  }, { passive: false })
}
