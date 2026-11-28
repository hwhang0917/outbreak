// The page: setup, the clock and its speed, the pointer and the wheel, and a paint only
// when a tick ran or the view changed.

import { H, PEOPLE, W, generate } from './sim/city.ts'
import { MAX_MEDICS, MAX_POLICE, MEDICS, POLICE, START_HOUR, TICK_HZ, createSim, dayOf, hourOf, step, type Sim } from './sim/sim.ts'
import { DANGER_NAME } from './sim/police.ts'
import { place, seedOutbreak } from './sim/zombie.ts'
import { createScene } from './view/scene.ts'
import { groundAt, pan, rotate, zoomAt, type View } from './view/iso.ts'

const SEED_MAX = 1e6
// Wheel travel that doubles or halves the zoom.
const WHEEL_DOUBLE = 300
// At 1x the city runs at half real time: a day in four minutes (spec, PACE).
const PACE = 0.5
const SPEEDS = [0, 0.5, 1, 2, 4, 8] as const
const SPEED_START = 2
const MAX_STEPS_PER_FRAME = 8
// A press that moves less than this many pixels is a click, not a drag.
const CLICK_SLOP = 4
const STARS = 5
const RUIN_NAME = 'ruin · every one for themselves'
const STRAINS = ['runner', 'instant', 'swarm'] as const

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
const policeBox = $<HTMLInputElement>('police')
const policeOut = $<HTMLOutputElement>('police-out')
const medicsBox = $<HTMLInputElement>('medics')
const medicsOut = $<HTMLOutputElement>('medics-out')
const speedBox = $<HTMLSelectElement>('speed')
const reroll = (): number => Math.floor(Math.random() * SEED_MAX)

// "Day 2 · 6:30 am"
function clock(tick: number): string {
  const hour = hourOf(tick), h = Math.floor(hour)
  const minutes = String(Math.floor(hour % 1 * 60)).padStart(2, '0')
  return `Day ${dayOf(tick)} · ${h % 12 || 12}:${minutes} ${h < 12 ? 'am' : 'pm'}`
}

if (params.has('seed')) start(num('seed', 1), num('pop', PEOPLE), num('police', POLICE), num('medics', MEDICS))
else {
  seedBox.value = String(reroll())
  popBox.max = popBox.value = String(PEOPLE)
  popOut.value = popBox.value
  popBox.oninput = () => { popOut.value = popBox.value }
  policeBox.max = String(MAX_POLICE)
  policeBox.value = policeOut.value = String(POLICE)
  policeBox.oninput = () => { policeOut.value = policeBox.value }
  medicsBox.max = String(MAX_MEDICS)
  medicsBox.value = medicsOut.value = String(MEDICS)
  medicsBox.oninput = () => { medicsOut.value = medicsBox.value }
  $('reroll').onclick = () => { seedBox.value = String(reroll()) }
  setup.onclose = () => {
    params.set('seed', seedBox.value)
    params.set('pop', popBox.value)
    params.set('police', policeBox.value)
    params.set('medics', medicsBox.value)
    history.replaceState(null, '', `?${params}`)
    start(Number(seedBox.value), Number(popBox.value), Number(policeBox.value), Number(medicsBox.value))
  }
  setup.showModal()
}

async function start(seed: number, people: number, police: number, medics: number): Promise<void> {
  const within = (count: number, most: number): number => Math.min(Math.max(0, Math.floor(count)), most)
  const sim = createSim(generate(seed, people), { hour: num('hour', START_HOUR), police: within(police, MAX_POLICE), medics: within(medics, MAX_MEDICS) })
  seedOutbreak(sim, num('z', 0))
  // The strains: boxes on the page, set from the URL's dna=runner,instant,swarm.
  const dna = (params.get('dna') ?? '').split(',')
  for (const strain of STRAINS) {
    const box = $<HTMLInputElement>(`dna-${strain}`)
    box.checked = sim[strain] = dna.includes(strain)
    box.onchange = () => { sim[strain] = box.checked; paint() }
  }
  const scene = await createScene(canvas, sim)
  const view: View = { tx: num('cx', W / 2), tz: num('cy', H / 2), zoom: 1, turn: 0 }
  rotate(view, num('turn', 0))
  zoomAt(view, num('zoom', 1), 0, 0, 0, 0)
  $('seed-label').textContent = `seed ${seed}`
  for (const speed of SPEEDS) speedBox.add(new Option(speed ? `${speed}×` : 'paused'))
  speedBox.selectedIndex = SPEED_START
  window.__sim = sim
  window.__paints = 0

  // One paint a frame at most, and none while the clock is stopped and nothing moves.
  let dirty = true
  function paint(): void { dirty = true }
  const hud = (): void => {
    $('clock').textContent = clock(sim.tick)
    $('danger').textContent = `${'★'.repeat(sim.rank)}${'☆'.repeat(STARS - sim.rank)} ${sim.ruin ? RUIN_NAME : DANGER_NAME[sim.rank]}`
    const counts: [string, number][] = [
      ['alive', sim.alive], ['bitten', sim.infected], ['zombies', sim.zombies], ['dead', sim.dead], ['police', sim.police],
      ['medics', sim.medics], ['guards', sim.guards], ['calls', sim.calls.length / 2],
    ]
    $('counts').textContent = `${counts.map(([name, count]) => `${name} ${count.toLocaleString()}`).join(' · ')} · fear ${Math.round(sim.fear * 100)}%`
  }
  const advance = (ticks: number): void => {
    for (let k = 0; k < ticks; k++) step(sim)
    hud()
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
  hud()
  requestAnimationFrame(frame)
  const resize = (): void => {
    scene.resize(canvas.clientWidth, canvas.clientHeight)
    paint()
  }
  addEventListener('resize', resize)
  resize()

  // The tools: the hand only drags; with the zombie, a click puts one down (or turns the person clicked).
  const hand = $<HTMLInputElement>('tool-hand'), zombieTool = $<HTMLInputElement>('tool-zombie')
  let moved = 0
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); moved = 0 }
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    moved += Math.abs(e.movementX) + Math.abs(e.movementY)
    pan(view, e.movementX, e.movementY)
    paint()
  }
  canvas.onpointerup = e => {
    if (!zombieTool.checked || moved > CLICK_SLOP) return
    const [x, y] = groundAt(view, e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight).map(Math.floor)
    if (x < 0 || x >= W || y < 0 || y >= H) return
    // ponytail: one zombie a click; the spec's held-down line of them is still to do.
    place(sim, y * W + x)
    hud()
    paint()
  }
  // ponytail: the turn snaps; tween it if it feels abrupt.
  const turn = (by: number): void => { rotate(view, by); paint() }
  $('turn-left').onclick = () => turn(-1)
  $('turn-right').onclick = () => turn(1)
  addEventListener('keydown', e => {
    if (e.key === 'q' || e.key === 'Q') turn(-1)
    else if (e.key === 'e' || e.key === 'E') turn(1)
    else if (e.key === '1') hand.checked = true
    else if (e.key === '2') zombieTool.checked = true
    else if (e.key === '+' || e.key === '=') speedBox.selectedIndex = Math.min(speedBox.selectedIndex + 1, SPEEDS.length - 1)
    else if (e.key === '-') speedBox.selectedIndex = Math.max(speedBox.selectedIndex - 1, 0)
  })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    zoomAt(view, view.zoom * 2 ** (-e.deltaY / WHEEL_DOUBLE), e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight)
    paint()
  }, { passive: false })
}
