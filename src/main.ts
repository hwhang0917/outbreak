// The page: setup, the clock and its speed, the pointer and the wheel, and a paint only
// when a tick ran or the view changed.

import { H, PEOPLE, W, generate } from './sim/city.ts'
import { START_HOUR, TICK_HZ, createSim, dayOf, hourOf, step, type Sim } from './sim/sim.ts'
import { createScene } from './view/scene.ts'
import { pan, rotate, zoomAt, type View } from './view/iso.ts'

const SEED_MAX = 1e6
// Wheel travel that doubles or halves the zoom.
const WHEEL_DOUBLE = 300
// At 1x the city runs at half real time: a day in four minutes (spec, PACE).
const PACE = 0.5
const SPEEDS = [0, 0.5, 1, 2, 4, 8] as const
const SPEED_START = 2
const MAX_STEPS_PER_FRAME = 8

declare global {
  interface Window { __sim?: Sim; __paints?: number; __step?: (ticks: number) => void }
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
const speedBox = $<HTMLSelectElement>('speed')
const reroll = (): number => Math.floor(Math.random() * SEED_MAX)

// "Day 2 · 6:30 am"
function clock(tick: number): string {
  const hour = hourOf(tick), h = Math.floor(hour)
  const minutes = String(Math.floor(hour % 1 * 60)).padStart(2, '0')
  return `Day ${dayOf(tick)} · ${h % 12 || 12}:${minutes} ${h < 12 ? 'am' : 'pm'}`
}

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

async function start(seed: number, people: number): Promise<void> {
  const sim = createSim(generate(seed, people), num('hour', START_HOUR))
  const scene = await createScene(canvas, sim)
  const view: View = { tx: num('cx', W / 2), tz: num('cy', H / 2), zoom: 1, turn: 0 }
  rotate(view, num('turn', 0))
  zoomAt(view, num('zoom', 1), 0, 0, 0, 0)
  $('seed-label').textContent = `seed ${seed} · ${sim.n.toLocaleString()} people`
  for (const speed of SPEEDS) speedBox.add(new Option(speed ? `${speed}×` : 'paused'))
  speedBox.selectedIndex = SPEED_START
  window.__sim = sim
  window.__paints = 0

  // One paint a frame at most, and none while the clock is stopped and nothing moves.
  let dirty = true
  const paint = (): void => { dirty = true }
  const advance = (ticks: number): void => {
    for (let k = 0; k < ticks; k++) step(sim)
    $('clock').textContent = clock(sim.tick)
    paint()
  }
  window.__step = advance
  let owed = 0, last = performance.now()
  const frame = (now: number): void => {
    owed += (now - last) / 1000 * TICK_HZ * PACE * SPEEDS[speedBox.selectedIndex]
    last = now
    const ticks = Math.min(Math.floor(owed), MAX_STEPS_PER_FRAME)
    // What a slow frame cannot run is dropped, not owed: the city slows rather than stalls.
    owed = Math.min(owed - ticks, 1)
    if (ticks) advance(ticks)
    if (dirty) {
      dirty = false
      scene.render(view)
      window.__paints!++
    }
    requestAnimationFrame(frame)
  }
  $('clock').textContent = clock(sim.tick)
  requestAnimationFrame(frame)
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
  // ponytail: the turn snaps; tween it if it feels abrupt.
  const turn = (by: number): void => { rotate(view, by); paint() }
  $('turn-left').onclick = () => turn(-1)
  $('turn-right').onclick = () => turn(1)
  addEventListener('keydown', e => {
    if (e.key === 'q' || e.key === 'Q') turn(-1)
    else if (e.key === 'e' || e.key === 'E') turn(1)
    else if (e.key === '+' || e.key === '=') speedBox.selectedIndex = Math.min(speedBox.selectedIndex + 1, SPEEDS.length - 1)
    else if (e.key === '-') speedBox.selectedIndex = Math.max(speedBox.selectedIndex - 1, 0)
  })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    zoomAt(view, view.zoom * 2 ** (-e.deltaY / WHEEL_DOUBLE), e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight)
    paint()
  }, { passive: false })
}
