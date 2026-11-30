// The Three.js scene: the ground as one textured quad, the buildings and their
// furniture standing on it, under an isometric camera.

import { AdditiveBlending, BoxGeometry, CanvasTexture, Group, CircleGeometry, ConeGeometry, IcosahedronGeometry, PlaneGeometry, BufferAttribute, BufferGeometry, DataTexture, DirectionalLight, HemisphereLight, InstancedMesh, Color, LineBasicMaterial, LineSegments, Mesh, MeshLambertMaterial, Object3D, Points, PointsMaterial, RingGeometry, Vector3, MeshBasicMaterial, LinearFilter, NearestFilter, OrthographicCamera, RGBAFormat, SRGBColorSpace, Scene, WebGLRenderer, EdgesGeometry, Matrix4 } from 'three'
import { H, K, O, PALETTE, T, W, isDoor, isOpenLot, type City } from '../sim/city.ts'
import { CONVOY_N, VEHICLE } from '../sim/army.ts'
import { A, ACT, CAUSE, WALL_HP, hourOf, lightLevel, type Sim } from '../sim/sim.ts'
import { GATE_HP, WINDOW_HP } from '../sim/zombie.ts'
import { TILE, cameraSide, type View } from './iso.ts'
import { buildings, scatter } from './buildings.ts'
import { props } from './props.ts'
import { CHOPPER_Y, DROP_TICKS, people, splash, type Figures } from './people.ts'
import { model } from './props.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { CHOPPER_TICKS, entries } from '../sim/army.ts'
import { land as openLand } from './land.ts'

// The camera stands this far out along (1, 1, 1): past anything the city will ever hold.
const CAMERA_OUT = W + H
const MAX_PIXEL_RATIO = 2
const BACKGROUND = '#0c0c10'
// Below this zoom a building is a roof; from it on, low walls and the furniture inside.
export const ROOF_ZOOM = 1.5
// The quality settings, from a slow machine's to a fast one's: the most device pixels drawn to a CSS pixel, how people
// are drawn, whether a fire is tongues of flame or a square of colour and furniture its model or a plain block, and
// whether there is smoke and mist, night
// lighting, soot, plants, and grain in the ground.
export type Quality = 'low' | 'mid' | 'high' | 'ultra'
const QUALITY: Record<Quality, { ratio: number; figures: Figures; flames: boolean; furniture: boolean; haze: boolean; lights: boolean; soot: boolean; plants: boolean; grain: boolean }> = {
  low: { ratio: 1, figures: 'dots', flames: false, furniture: false, haze: false, lights: false, soot: false, plants: false, grain: false },
  mid: { ratio: 1.25, figures: 'plain', flames: true, furniture: true, haze: false, lights: true, soot: true, plants: true, grain: true },
  high: { ratio: 2, figures: 'full', flames: true, furniture: true, haze: true, lights: true, soot: true, plants: true, grain: true },
  ultra: { ratio: 4, figures: 'full', flames: true, furniture: true, haze: true, lights: true, soot: true, plants: true, grain: true },
}
// Soot on a burnt floor: how dark the floor itself goes, and the smear over it: how solid, how high, how big by its cell, and how many at most.
const SCORCH = 0.72
const SOOT_OPACITY = 0.34
const SOOT_Y = 0.012
const SOOT_SIZE = [1.25, 1.9] as const
const SOOT_MAX = 30000
const SOOT_MIX = 0x9e3779b1
// The most repairs drawn at once, the stages a wall goes up in, and how wide its new courses are beside the old wall.
const WORKS_MAX = 256
const STAGES = 3
const COURSE_WIDTH = 0.96
// The box over the cell a tool points at: how solid it is.
const HOVER_OPACITY = 0.35
// A touch wider than a cell and higher than what it wraps; and how tall furniture and bare ground count as.
const HOVER_WIDTH = 1.06
const HOVER_OVER = 0.04
const HOVER_THING = 1.05
const HOVER_FLAT = 0.03
// Where the zombie tool would put one down: a ring and four ticks on the ground, turning slowly. Its radii, the ticks'
// reach, how high off the ground it lies and how fast it turns (radians a millisecond).
const SIGHT_RING = [0.3, 0.38] as const
const SIGHT_TICK = [0.2, 0.52, 0.07] as const
const SIGHT_Y = 0.06
const SIGHT_TURN = 0.0012
// Where the fire tool would light: a flame you can see through, licking (radians a millisecond).
const GHOST_OPACITY = 0.5
const GHOST_FLICKER = 0.012
const GHOST_COLOURS = ['#ff5a12', '#ffb01f'] as const
const GHOST_SIZE = [[0.5, 0.95], [0.3, 0.6]] as const
// The colour of the edge round someone a tool is aimed at; whoever is chosen has a white one.
const AIMED = '#ff2a2a', CHOSEN = '#ffffff'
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
// Burning cells (and people) drawn at once at most; past it the rest burn unseen.
const FLAMES_MAX = 1500
// A fire is layered tongues, from a wide dark red one to a thin white-hot core: each its
// colour, its width and its height, licking at its own pace (radians a tick).
const FLAME_COLOURS = ['#c2260a', '#ff5a12', '#ffb01f', '#fff2b0'] as const
const FLAME_WIDE = [1, 0.78, 0.52, 0.26] as const
const FLAME_TALL = [0.75, 1.05, 1.3, 0.85] as const
const TONGUES = FLAME_COLOURS.length
const FLAME = [0.46, 1.15] as const
const FLICKER = 1.1
// On the lowest setting a fire is one square of colour a cell, as people are dots: its colours, turned through this
// often (a tick), how high over the ground it sits, and its size in pixels a unit of zoom, within these bounds.
const PIXEL_FIRE = ['#ff5a12', '#ffb01f', '#c2260a'].map(hex => new Color(hex))
const PIXEL_FLICKER = 0.35
const PIXEL_FIRE_Y = 0.4
const PIXEL_FIRE_PX = 1.6
const PIXEL_FIRE_SPAN = [5, 64] as const
// The light a fire throws on the ground round it, and the sparks that fly up from it.
const FIRE_GLOW_R = 2.6
const FIRE_GLOW = '#ff7a22'
const EMBERS = 2
const EMBER_RISE = 2.6
const EMBER_SIZE = 0.07
// An extinguisher's jet is a run of white puffs from the firefighter to the fire, swelling as they go.
const MIST_PUFFS = 6
const MIST_MAX = 64
const MIST_SIZE = [0.18, 0.75] as const
// Smoke: so many puffs a fire, each climbing SMOKE_HEIGHT cells in SMOKE_RISE ticks a cell,
// swelling and drifting with the wind as it goes. Past SMOKE_MAX fires only one in so many smokes.
const PUFFS = 4
const SMOKE_HEIGHT = 5
const SMOKE_RISE = 30
const SMOKE_DRIFT = 1.5
const SMOKE_MAX = 250
const SMOKE_SIZE = [0.55, 1.9] as const
// Night: a lamp lights the ground this far round it, in the spec's lamp colour; lit rooms glow a cool white.
const LAMP_R = 7
const LAMP_LIGHT = 'rgb(255,196,110)'
const LAMP_GLOW = [0, 0.35, 0.6, 0.7] as const
// How fast the lamplight falls off towards its edge: 1 is straight, more is a tighter pool.
const LAMP_FALL = 1.5
// The lit head of a lamp post: where it hangs on the model, and how big.
const LAMP_HEAD = [0, 1.68, 0.32, 0.2] as const
const ROOM_LIGHT = '#cfe0ff'
const ROOM_GLOW = [0, 0, 0.22, 0.28] as const
const GLOW_PX = 64
// Where someone is on duty all night the lights are on all night: wall lights, a small bright strip every few cells
// round the inside of each room, and a faint white on the floor, from dusk. It is their only light: with the cool
// glow of an ordinary room under it as well, a ward's pale floor was a glare, and blue.
const NIGHT_DUTY = new Set<number>([K.Hospital, K.Station, K.FireStation, K.Prison])
const LED_LIGHT = '#ffffff'
const LED_GLOW = [0, 0.04, 0.05, 0.05] as const
// What shows them to be lights: each throws a pool on the floor before it, bright at the wall and gone this far out.
const LED_POOL_R = 1.5
const LED_POOL_IN = 0.9
const LED_POOL = [0, 0.2, 0.26, 0.26] as const
// A light every so many cells along a wall: this long, tall and deep, at this height, standing this far off the wall.
const LED_EVERY = 3
const LED_SIZE = [0.6, 0.1, 0.06] as const
const LED_Y = 0.62
const LED_OFF = 0.04
// The height a building's name floats at: just over its roof.
const ROOF_Y = 1.4
// How much lighter or darker than its colour a ground cell may be drawn, and the number that scatters it.
const GRAIN = 0.14
const GRAIN_MIX = 0x9e3779b1
// The convoy: so many vehicles drawn at most, and how fast a rotor turns (radians a tick).
const VEHICLES_MAX = 64
const ROTOR_SPIN = 1.3
// A stove being cooked on: a flame under its pot and a little steam off it. Where the pot stands on the stove as it
// is modelled (across, up, and towards its front), the flame's size and flicker, and the steam's puffs: how many,
// how far they climb, how big they get and how many ticks the climb takes.
const STOVES_MAX = 256
const POT_AT = [0.18, 0.52, 0.02] as const
const FLAME_SIZE = [0.27, 0.035, 0.27] as const
const FLAME_FLICKER = 1.9
const FLAME_COLOUR = '#ff9a2e'
const STEAM_PUFFS = 3
const STEAM_RISE = 0.7
const STEAM_SIZE = [0.07, 0.2] as const
const STEAM_TICKS = 22
const STEAM_OFF_POT = 0.2
// A helicopter's searchlight at night: how wide its spot on the ground, how far from under the helicopter the spot
// swings and how fast (radians a tick), and how bright the beam and the spot.
const SEARCH_SPOT = 2.2
const SEARCH_SWING = 3.5
const SEARCH_RATE = 0.045
const SEARCH_LIGHT = '#fff1c2'
const SEARCH_BEAM = 0.16
const SEARCH_GLOW = 0.22
const SPOT_Y = 0.05
const ROTOR_Y = 1.24
// A shot shows for this many ticks: a line from the gun, and a burst of flame at its muzzle.
const SHOT_TICKS = 2
const MUZZLE_OUT = 0.5
const MUZZLE_PX = 5
const MUZZLE_PX_MAX = 70
// The white line round whoever or whatever is chosen: how many pixels wide, and round how many ways the model is nudged to draw it.
const OUTLINE_PX = 2.5
const OUTLINE_WAYS = 12
// The live picture in a card: its size in the drawing buffer, and how close in it looks.
const THUMB_PX = 160
// The close-up is drawn afresh this often (milliseconds), not every frame: it is the whole city drawn a second time,
// and every figure posed in full for it, which with someone chosen halved the frame rate.
const THUMB_EVERY_MS = 200
// And never more than one frame in this many: on a machine drawing a few frames a second, a fifth of a second is every frame.
const THUMB_EVERY_FRAMES = 6
const THUMB_ZOOM = 15
// It looks at the middle of a figure, not at its feet.
const THUMB_LOOK_Y = 0.45

// `alpha` is how far the clock is from the last tick to the next, to glide the figures by.
export type CityView = {
  resize(width: number, height: number): void
  // `mark` is a cell to ring when nobody is chosen (a rack, a fridge, a shelf looked at), or -1.
  // `thumb`, when given, is a small canvas to draw a close-up of the chosen person or the marked cell on, live.
  render(view: View, chosen: number, alpha: number, mark: number, thumb?: HTMLCanvasElement): void
  // Whether buildings are roofed over when the view is far out (an option of the page's).
  setRoofs(on: boolean): void
  // How much is drawn, for slower machines: sharpness, how people are drawn, smoke and mist, the lights of the night, soot, plants and the ground's grain.
  setQuality(level: Quality): void
  // The cell a tool would act on, boxed in the tool's colour round whatever stands there; a negative cell clears it.
  // `shape` is how it is shown: the box, a sight on the ground, or a flame.
  hover(cell: number, colour?: string, shape?: 'box' | 'sight' | 'flame'): void
  // Whoever a tool is aimed at, edged in its colour till it is aimed elsewhere; a negative slot clears it.
  target(slot: number): void
  // Where a slot's figure was last drawn, on the ground.
  where(slot: number): [number, number]
  // Where a point on the roofs (x, z on the ground) falls on the page, in CSS pixels, as of the last paint.
  toScreen(x: number, z: number, y?: number): [number, number]
}

export async function createScene(canvas: HTMLCanvasElement, sim: Sim): Promise<CityView> {
  const { city } = sim
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO))
  renderer.setClearColor(BACKGROUND)
  const scene = new Scene()
  const spot = new Vector3()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 4 * CAMERA_OUT)
  const sun = new DirectionalLight('#ffffff', SUN_LIGHT)
  sun.position.set(...SUN_FROM)
  const sky = new HemisphereLight('#ffffff', '#404048', SKY_LIGHT)
  const land = ground(city)
  const { walls, windows, doors, roofs, rubble, wrecks, setCell, swing, smoke: smokeWall, cracks, rattle, strain, plain: plainDoors } = await buildings(city)
  // How far a wall or a window is to giving way under the zombies' blows, from 0 to 1.
  const worn = (c: number): number => city.tile[c] === T.Wall ? sim.hp[c] / (city.window[c] ? WINDOW_HP : WALL_HP) : 0
  const pounded = new Set<number>()
  const { furniture, lamps, wreck, mend, scorch, stand, gate: swingGate, plain: plainFurniture } = await props(city)
  const folk = await people(sim)
  const outdoors = await openLand(sim)
  // Shots and extinguisher jets: lines from one cell to another, a few ticks each.
  const lines = (colour: string): { mesh: LineSegments; draw(list: number[]): void } => {
    const at = new BufferAttribute(new Float32Array(SHOTS_MAX * 6), 3)
    const mesh = new LineSegments(new BufferGeometry().setAttribute('position', at), new LineBasicMaterial({ color: colour }))
    mesh.frustumCulled = false
    return {
      mesh,
      draw(list) {
        const count = Math.min(list.length / 3, SHOTS_MAX)
        for (let k = 0; k < count; k++) {
          const from = list[k * 3], to = list[k * 3 + 1]
          at.setXYZ(k * 2, from % W + 0.5, SHOT_Y, Math.floor(from / W) + 0.5)
          at.setXYZ(k * 2 + 1, to % W + 0.5, SHOT_Y, Math.floor(to / W) + 0.5)
        }
        at.needsUpdate = true
        mesh.geometry.setDrawRange(0, count * 2)
      },
    }
  }
  const shots = lines(PALETTE.flash)
  const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const at = new Object3D()
  // Fire: tongues of flame that add their light to what is behind them, and grey smoke above.
  const flames = new InstancedMesh(new ConeGeometry(0.5, 1, 6).translate(0, 0.5, 0),
    new MeshBasicMaterial({ transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false }), FLAMES_MAX * TONGUES)
  const tongue = FLAME_COLOURS.map(c => new Color(c))
  for (let k = 0; k < FLAMES_MAX * TONGUES; k++) flames.setColorAt(k, tongue[k % TONGUES])
  const smoke = new InstancedMesh(new IcosahedronGeometry(0.5, 1), new MeshBasicMaterial({ color: '#2f2f33', transparent: true, opacity: 0.38, depthWrite: false }), SMOKE_MAX * PUFFS)
  const sparkAt = new BufferAttribute(new Float32Array(FLAMES_MAX * 3), 3), sparkColour = new BufferAttribute(new Float32Array(FLAMES_MAX * 3), 3)
  const sparkLook = new PointsMaterial({ vertexColors: true, sizeAttenuation: false })
  const sparks = new Points(new BufferGeometry().setAttribute('position', sparkAt).setAttribute('color', sparkColour), sparkLook)
  sparks.frustumCulled = false
  const embers = new InstancedMesh(box, new MeshBasicMaterial({ color: '#ffd76a', transparent: true, blending: AdditiveBlending, depthWrite: false }), FLAMES_MAX * EMBERS)
  const burners = new InstancedMesh(box, new MeshBasicMaterial({ color: FLAME_COLOUR }), STOVES_MAX)
  const steam = new InstancedMesh(new IcosahedronGeometry(0.5, 1), new MeshBasicMaterial({ color: '#f2f2f2', transparent: true, opacity: 0.3, depthWrite: false }), STOVES_MAX * STEAM_PUFFS)
  burners.frustumCulled = steam.frustumCulled = false
  const mist = new InstancedMesh(new IcosahedronGeometry(0.5, 1), new MeshBasicMaterial({ color: '#f4fbff', transparent: true, opacity: 0.5, depthWrite: false }), MIST_MAX * MIST_PUFFS)
  smoke.frustumCulled = embers.frustumCulled = mist.frustumCulled = false
  // Night: a pool of lamplight on the ground under every lamp, its head lit, and the floors of lit rooms.
  const glow = document.createElement('canvas')
  glow.width = glow.height = GLOW_PX
  const pen = glow.getContext('2d')!
  const fade = pen.createRadialGradient(GLOW_PX / 2, GLOW_PX / 2, 0, GLOW_PX / 2, GLOW_PX / 2, GLOW_PX / 2)
  fade.addColorStop(0, '#ffffff')
  fade.addColorStop(1, '#000000')
  pen.fillStyle = fade
  pen.fillRect(0, 0, GLOW_PX, GLOW_PX)
  const glowMap = new CanvasTexture(glow)
  // The lamplight is one sheet over the map, lit cell by cell: it cannot leave the map or pass a wall.
  const lampLight = new MeshBasicMaterial({ map: lamplight(city), color: LAMP_LIGHT, transparent: true, blending: AdditiveBlending, depthWrite: false })
  const pools = new Mesh(land.geometry, lampLight)
  pools.position.y = 0.03
  const fireLight = new MeshBasicMaterial({ map: glowMap, color: FIRE_GLOW, transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false })
  const fireGlow = new InstancedMesh(new CircleGeometry(FIRE_GLOW_R, 20).rotateX(-Math.PI / 2), fireLight, FLAMES_MAX)
  fireGlow.frustumCulled = false
  const heads = new InstancedMesh(box, new MeshBasicMaterial({ color: LAMP_LIGHT }), city.lamps.length)
  city.lamps.forEach((c, k) => {
    at.position.set(c % W + 0.5 + LAMP_HEAD[0], LAMP_HEAD[1], Math.floor(c / W) + 0.5 + LAMP_HEAD[2])
    at.scale.setScalar(LAMP_HEAD[3])
    at.updateMatrix()
    heads.setMatrixAt(k, at.matrix)
  })
  const lit = city.rooms.flatMap((r, k) => isOpenLot(r.kind) || NIGHT_DUTY.has(r.kind) ? [] : [k])
  const roomLight = new MeshBasicMaterial({ color: ROOM_LIGHT, transparent: true, blending: AdditiveBlending, depthWrite: false })
  const rooms = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), roomLight, lit.length)
  const light = (k: number, on: boolean): void => {
    const r = city.rooms[lit[k]]
    at.position.set(r.x + r.w / 2, 0.04, r.y + r.h / 2)
    at.scale.set(on ? r.w : 0, 1, r.h)
    at.updateMatrix()
    rooms.setMatrixAt(k, at.matrix)
    rooms.instanceMatrix.needsUpdate = true
  }
  lit.forEach((_, k) => light(k, true))
  // The lights of the places that never shut: a faint pool of their light on each room's floor and the fittings on its walls.
  const duty = city.rooms.flatMap((r, k) => NIGHT_DUTY.has(r.kind) ? [k] : [])
  // Each room's lights: where each is, and whether it runs along x (on a wall across the room) or along z.
  const fittings = duty.map(k => {
    // (And which way is into the room from it.)
    const r = city.rooms[k], out: [number, number, boolean, number, number][] = []
    const wall = (x: number, y: number): boolean => city.tile[y * W + x] === T.Wall
    for (let x = r.x + (LED_EVERY >> 1); x < r.x + r.w; x += LED_EVERY) {
      if (wall(x, r.y - 1)) out.push([x + 0.5, r.y + LED_OFF, true, 0, 1])
      if (wall(x, r.y + r.h)) out.push([x + 0.5, r.y + r.h - LED_OFF, true, 0, -1])
    }
    for (let y = r.y + (LED_EVERY >> 1); y < r.y + r.h; y += LED_EVERY) {
      if (wall(r.x - 1, y)) out.push([r.x + LED_OFF, y + 0.5, false, 1, 0])
      if (wall(r.x + r.w, y)) out.push([r.x + r.w - LED_OFF, y + 0.5, false, -1, 0])
    }
    return out
  })
  const ledLight = new MeshBasicMaterial({ color: LED_LIGHT, transparent: true, blending: AdditiveBlending, depthWrite: false })
  const ledPools = new InstancedMesh(rooms.geometry, ledLight, duty.length)
  const tubes = new InstancedMesh(box, new MeshBasicMaterial({ color: LED_LIGHT }), fittings.reduce((sum, list) => sum + list.length, 0))
  const haloLight = new MeshBasicMaterial({ map: glowMap, color: LED_LIGHT, transparent: true, blending: AdditiveBlending, depthWrite: false })
  const halos = new InstancedMesh(new CircleGeometry(LED_POOL_R, 20).rotateX(-Math.PI / 2), haloLight, tubes.count)
  halos.frustumCulled = false
  const tubeStart = fittings.map((_, k) => fittings.slice(0, k).reduce((sum, list) => sum + list.length, 0))
  const led = (k: number, on: boolean): void => {
    const r = city.rooms[duty[k]]
    at.position.set(r.x + r.w / 2, 0.05, r.y + r.h / 2)
    at.scale.set(on ? r.w : 0, 1, r.h)
    at.updateMatrix()
    ledPools.setMatrixAt(k, at.matrix)
    fittings[k].forEach(([x, z, alongX, nx, nz], n) => {
      at.position.set(x, LED_Y, z)
      at.scale.set(on ? (alongX ? LED_SIZE[0] : LED_SIZE[2]) : 0, LED_SIZE[1], alongX ? LED_SIZE[2] : LED_SIZE[0])
      at.updateMatrix()
      tubes.setMatrixAt(tubeStart[k] + n, at.matrix)
      at.position.set(x + nx * LED_POOL_IN, 0.06, z + nz * LED_POOL_IN)
      at.scale.setScalar(on ? 1 : 0)
      at.updateMatrix()
      halos.setMatrixAt(tubeStart[k] + n, at.matrix)
    })
    ledPools.instanceMatrix.needsUpdate = tubes.instanceMatrix.needsUpdate = halos.instanceMatrix.needsUpdate = true
  }
  duty.forEach((_, k) => led(k, true))
  const ledAt = new Map(duty.map((r, k) => [r, k]))
  ledPools.frustumCulled = tubes.frustumCulled = false
  // A ruined building (a hole, a broken door, a burnt floor) is dark, till its walls and floors are mended.
  const dark = new Uint8Array(city.buildings.length)
  const litAt = new Map(lit.map((r, k) => [r, k]))
  const buildingAt = (c: number): number => city.tile[c] === T.Floor ? city.rooms[city.id[c]].building : city.tile[c] === T.Wall || city.tile[c] === T.Hole || isDoor(city.tile[c]) ? city.id[c] : -1
  const ruinedAt = (c: number): boolean => city.tile[c] === T.Hole || city.tile[c] === T.DoorBroken || sim.charred[c] === 1
  const relight = (c: number): void => {
    const b = buildingAt(c)
    if (b < 0) return
    let ruined = ruinedAt(c)
    // A mend may be the last one: look the whole building over.
    if (!ruined && dark[b] && city.tile[c] !== T.DoorOpen && city.tile[c] !== T.DoorClosed) {
      const { x, y, w, h } = city.buildings[b]
      for (let cy = y; cy < y + h && !ruined; cy++) for (let cx = x; cx < x + w; cx++) if (ruinedAt(cy * W + cx)) { ruined = true; break }
    } else if (!ruined) return
    if (+ruined === dark[b]) return
    dark[b] = +ruined
    for (const r of city.buildings[b].rooms) {
      if (litAt.has(r)) light(litAt.get(r)!, !ruined)
      if (ledAt.has(r)) led(ledAt.get(r)!, !ruined)
    }
  }
  // The army's vehicles, from Blender: trucks that drive the ring and park, a tank by each
  // parked truck, helicopters with turning rotors, and barbed wire round the map.
  const fleet = new GLTFLoader()
  const shaded = new MeshLambertMaterial({ vertexColors: true })
  // The searchlights: a cone of light from each helicopter (its point at the lamp, its mouth on the ground) and the
  // bright spot where it lands.
  const searchLight = (geometry: BufferGeometry, opacity: number): InstancedMesh => {
    const mesh = new InstancedMesh(geometry, new MeshBasicMaterial({ color: SEARCH_LIGHT, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false }), VEHICLES_MAX)
    mesh.frustumCulled = false
    mesh.count = 0
    return mesh
  }
  const beams = searchLight(new ConeGeometry(SEARCH_SPOT, 1, 20, 1, true).translate(0, -0.5, 0), SEARCH_BEAM)
  const spots = searchLight(new CircleGeometry(SEARCH_SPOT, 24).rotateX(-Math.PI / 2), SEARCH_GLOW)
  const DOWN = new Vector3(0, -1, 0), throwTo = new Vector3()
  const fleetMesh = async (name: string, count: number): Promise<InstancedMesh> => {
    const mesh = new InstancedMesh(await model(fleet, name), shaded, count)
    mesh.count = 0
    mesh.frustumCulled = false
    return mesh
  }
  const trucks = await fleetMesh('truck', VEHICLES_MAX), tanks = await fleetMesh('tank', VEHICLES_MAX)
  const choppers = await fleetMesh('chopper', VEHICLES_MAX), rotors = await fleetMesh('rotor', VEHICLES_MAX)
  const gates = entries()
  // The muzzle flash: a burst of flame at the gun, always facing the view.
  const muzzleAt = new BufferAttribute(new Float32Array(SHOTS_MAX * 3), 3)
  const muzzleLight = new PointsMaterial({ map: glowMap, color: '#ffb44a', sizeAttenuation: false, transparent: true, blending: AdditiveBlending, depthWrite: false })
  const muzzles = new Points(new BufferGeometry().setAttribute('position', muzzleAt), muzzleLight)
  muzzles.frustumCulled = false
  const young: number[] = []
  flames.frustumCulled = heads.frustumCulled = rooms.frustumCulled = false
  // The barricade: barbed wire along the ring's outer row, raised when the last vehicle has landed.
  const border: [number, number, boolean][] = []
  for (let x = 0; x < W; x++) border.push([x + 0.5, 0.5, true], [x + 0.5, H - 0.5, true])
  for (let z = 1; z < H - 1; z++) border.push([0.5, z + 0.5, false], [W - 0.5, z + 0.5, false])
  const barricade = new InstancedMesh(await model(fleet, 'wire'), shaded, border.length)
  barricade.frustumCulled = false
  border.forEach(([x, z, alongX], k) => {
    at.position.set(x, 0, z)
    at.rotation.set(0, alongX ? 0 : Math.PI / 2, 0)
    at.scale.set(1, 1, 1)
    at.updateMatrix()
    barricade.setMatrixAt(k, at.matrix)
  })
  at.rotation.set(0, 0, 0)
  scene.add(ledPools, tubes, halos)
  scene.add(land, sky, sun, outdoors.group, walls, windows, doors, ...cracks, rubble, wrecks, roofs, beams, spots, burners, steam, furniture, lamps, folk.group, shots.mesh, rooms, pools, heads, sparks, fireGlow, flames, embers, smoke, mist, trucks, tanks, choppers, rotors, muzzles, barricade)

  let roofed = true
  let quality = QUALITY.high
  // The chosen person or thing is outlined in white: its own model drawn again over the finished picture, first in flat
  // white a few pixels out every way round, then as itself on top. It is drawn last and over everything, so the line
  // shows through a wall.
  const overlay = new Scene(), overSky = sky.clone(), overSun = sun.clone()
  overlay.add(overSky, overSun)
  const edge = new MeshBasicMaterial({ color: '#ffffff', depthTest: false, depthWrite: false })
  type Rimmed = { from: InstancedMesh; index: number; rim: InstancedMesh; top: InstancedMesh }
  let rimmed: Rimmed[] = [], litFor = ''
  const rimOf = (from: InstancedMesh, index: number): Rimmed => {
    const rim = new InstancedMesh(from.geometry, edge, OUTLINE_WAYS), top = new InstancedMesh(from.geometry, from.material, 1)
    rim.frustumCulled = top.frustumCulled = false
    top.renderOrder = 1
    overlay.add(rim, top)
    return { from, index, rim, top }
  }
  const whole = new Matrix4(), nudged = new Matrix4(), tint = new Color()
  // What the close-up last showed (a slot, or a cell as -2 less it; -1 nothing), and when it was drawn.
  let thumbOf = -1, thumbAt = 0, thumbWait = 0
  // Sets the outline to the chosen person's parts or the marked cell's furniture, where they are this frame. False with nothing to outline.
  const outline = (chosen: number, mark: number, zoom: number): boolean => {
    const key = chosen >= 0 ? `p${chosen}` : mark >= 0 ? `c${mark}` : ''
    if (key !== litFor) {
      for (const l of rimmed) { overlay.remove(l.rim, l.top); l.rim.dispose(); l.top.dispose() }
      litFor = key
      const thing = chosen < 0 && mark >= 0 ? stand(mark) : undefined
      rimmed = chosen >= 0 ? folk.meshes.map(mesh => rimOf(mesh, chosen)) : thing ? [rimOf(thing[0], thing[1])] : []
    }
    // People drawn as dots have no model to trace.
    if (!rimmed.length || (chosen >= 0 && folk.dotted(zoom))) return false
    // So far across the screen and up it, in the world: the camera's own right and up.
    const e = camera.matrixWorld.elements, reach = OUTLINE_PX / (TILE * zoom)
    for (const l of rimmed) {
      l.from.getMatrixAt(l.index, whole)
      l.top.setMatrixAt(0, whole)
      if (l.from.instanceColor) { l.from.getColorAt(l.index, tint); l.top.setColorAt(0, tint); l.top.instanceColor!.needsUpdate = true }
      for (let k = 0; k < OUTLINE_WAYS; k++) {
        const a = k / OUTLINE_WAYS * Math.PI * 2, across = Math.cos(a) * reach, upward = Math.sin(a) * reach
        nudged.copy(whole)
        nudged.elements[12] += e[0] * across + e[4] * upward
        nudged.elements[13] += e[1] * across + e[5] * upward
        nudged.elements[14] += e[2] * across + e[6] * upward
        l.rim.setMatrixAt(k, nudged)
      }
      l.rim.instanceMatrix.needsUpdate = l.top.instanceMatrix.needsUpdate = true
    }
    return true
  }
  // Soot: where a floor has burnt, a ragged black smear over it and a little beyond, the walls beside it smoked and the
  // furniture on it blackened; all gone again when a builder mends the floor.
  const smears = scatter(splash(), new MeshBasicMaterial({ color: '#0b0a0a', transparent: true, opacity: SOOT_OPACITY, depthWrite: false }), SOOT_MAX)
  smears.mesh.renderOrder = 1
  scene.add(smears.mesh)
  const sooted = new Uint8Array(W * H)
  const soot = (c: number): void => {
    const burnt = sim.charred[c] === 1
    if (burnt === (sooted[c] === 1)) return
    sooted[c] = +burnt
    scorch(c, burnt)
    if (burnt) {
      const mix = Math.imul(c + 1, SOOT_MIX) >>> 0
      spare.position.set(c % W + 0.5, SOOT_Y + (mix >>> 24 & 7) * 0.001, Math.floor(c / W) + 0.5)
      spare.rotation.set(0, (mix & 0xff) / 256 * Math.PI * 2, 0)
      spare.scale.set(SOOT_SIZE[0] + (mix >>> 8 & 0xff) / 255 * (SOOT_SIZE[1] - SOOT_SIZE[0]), 1, SOOT_SIZE[0] + (mix >>> 16 & 0xff) / 255 * (SOOT_SIZE[1] - SOOT_SIZE[0]))
      spare.updateMatrix()
      smears.put(c, spare.matrix)
      spare.rotation.set(0, 0, 0)
    } else smears.drop(c)
    // A wall is smoked while any floor beside it is burnt.
    for (const side of [1, -1, W, -W]) {
      const wall = c + side
      smokeWall(wall, [wall + 1, wall - 1, wall + W, wall - W].some(n => sim.charred[n] === 1))
    }
  }
  const trestles = scatter(await model(fleet, 'works-frame'), shaded, WORKS_MAX), courses = scatter(await model(fleet, 'works-wall'), shaded, WORKS_MAX)
  const mending: number[] = [], spare = new Object3D()
  scene.add(trestles.mesh, courses.mesh)
  // Drawn over everything, so it shows on a wall's cell as well as on open floor.
  // A box a little larger than the cell, as tall as whatever stands on it, with its edges drawn: it wraps a wall or a table rather than lying under it.
  const aimBox = new BoxGeometry(HOVER_WIDTH, 1, HOVER_WIDTH)
  const aim = new Mesh(aimBox, new MeshBasicMaterial({ transparent: true, opacity: HOVER_OPACITY, depthWrite: false }))
  const aimEdges = new LineSegments(new EdgesGeometry(aimBox), new LineBasicMaterial({ depthTest: false }))
  aim.add(aimEdges)
  aim.visible = false
  aim.renderOrder = 10
  // The sight: flat on the ground, drawn over everything.
  const flat = new MeshBasicMaterial({ color: AIMED, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9 })
  const sight = new Group()
  sight.add(new Mesh(new RingGeometry(SIGHT_RING[0], SIGHT_RING[1], 24).rotateX(-Math.PI / 2), flat))
  for (let k = 0; k < 4; k++) {
    const tick = new Mesh(new BoxGeometry(SIGHT_TICK[1] - SIGHT_TICK[0], 0.001, SIGHT_TICK[2]).translate((SIGHT_TICK[0] + SIGHT_TICK[1]) / 2, 0, 0), flat)
    tick.rotation.y = k * Math.PI / 2
    sight.add(tick)
  }
  sight.traverse(part => { part.renderOrder = 10 })
  // The flame: two tongues, one inside the other.
  const ghost = new Group()
  for (let k = 0; k < GHOST_COLOURS.length; k++) {
    ghost.add(new Mesh(new ConeGeometry(0.5, 1, 6).translate(0, 0.5, 0), new MeshBasicMaterial({ color: GHOST_COLOURS[k], transparent: true, opacity: GHOST_OPACITY, depthWrite: false })))
  }
  ghost.traverse(part => { part.renderOrder = 10 })
  sight.visible = ghost.visible = false
  // What points at the map, together: hidden as one from a card's close-up.
  const pointer = new Group()
  pointer.add(aim, sight, ghost)
  scene.add(pointer)
  let aimed = -1
  return {
    resize(width, height) {
      renderer.setSize(width, height, false)
      camera.left = -width / 2 / TILE
      camera.right = width / 2 / TILE
      camera.top = height / 2 / TILE
      camera.bottom = -height / 2 / TILE
    },
    where: slot => folk.where(slot),
    toScreen(x, z, y = ROOF_Y) {
      spot.set(x, y, z).project(camera)
      return [(spot.x + 1) / 2 * canvas.clientWidth, (1 - spot.y) / 2 * canvas.clientHeight]
    },
    setRoofs(on) { roofed = on },
    setQuality(level) {
      quality = QUALITY[level]
      renderer.setPixelRatio(Math.min(devicePixelRatio, quality.ratio))
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
      folk.setFigures(quality.figures)
      plainFurniture(!quality.furniture)
      plainDoors(!quality.furniture)
      outdoors.plain(!quality.furniture)
      smoke.visible = mist.visible = embers.visible = quality.haze
      // What is on a stove goes under the roof with the stove.
      burners.visible = furniture.visible
      steam.visible = quality.haze && furniture.visible
      smears.mesh.visible = quality.soot
      grain(city, (land.material.map!.image as { data: Uint8Array }).data, sim, !quality.grain)
      land.material.map!.needsUpdate = true
    },
    target(slot) { aimed = slot },
    hover(cell, colour, shape = 'box') {
      aim.visible = cell >= 0 && shape === 'box'
      sight.visible = cell >= 0 && shape === 'sight'
      ghost.visible = cell >= 0 && shape === 'flame'
      if (cell < 0) return
      // As tall as the wall or the door on the cell, or the furniture; flat on bare ground.
      const t = city.tile[cell]
      const tall = t === T.Wall || isDoor(t) ? ROOF_Y : city.obj[cell] ? HOVER_THING : HOVER_FLAT
      // On top of a wall, where the pointer is on one; else on the ground.
      sight.position.set(cell % W + 0.5, (t === T.Wall ? ROOF_Y : 0) + SIGHT_Y, Math.floor(cell / W) + 0.5)
      // The flame stands on what it would light: the top of a wall, else the ground.
      ghost.position.set(cell % W + 0.5, t === T.Wall ? ROOF_Y : 0, Math.floor(cell / W) + 0.5)
      aim.scale.y = tall + HOVER_OVER
      aim.position.set(cell % W + 0.5, (tall + HOVER_OVER) / 2, Math.floor(cell / W) + 0.5)
      if (colour) { aim.material.color.set(colour); aimEdges.material.color.set(colour) }
    },
    render(view, chosen, alpha, mark, thumb) {
      camera.zoom = view.zoom
      roofs.visible = roofed && view.zoom < ROOF_ZOOM
      furniture.visible = !roofs.visible
      for (const c of sim.changed) { setCell(c); relight(c); if (city.obj[c] === O.Debris) wreck(c); else mend(c); soot(c); strain(c, worn(c)); outdoors.scorch(c) }
      swing()
      // The gates of the cells: open while one of the living stands in one (a zombie there is held by it, and it
      // stays shut), gone once the zombies have it down.
      sim.route.gates.forEach(({ inside, outside }, k) => swingGate(k, sim.crowd[inside] - sim.zed[inside] + sim.crowd[outside] - sim.zed[outside] > 0, sim.hp[inside] >= GATE_HP))
      // What the zombies are pounding at: a door shakes under it, a wall or a window cracks further.
      pounded.clear()
      for (let i = 0; i < sim.n; i++) if (sim.kind[i] === A.Zombie && sim.act[i] === ACT.Smash && sim.mark[i] !== sim.pos[i]) pounded.add(sim.mark[i])
      rattle(pounded, sim.tick + alpha)
      for (const c of pounded) strain(c, worn(c))
      sim.changed.length = 0
      // A stain, a broken door or a hole is a new colour on the ground.
      if (sim.repaint) {
        grain(city, (land.material.map!.image as { data: Uint8Array }).data, sim, !quality.grain)
        land.material.map!.needsUpdate = true
        sim.repaint = false
      }
      // With a close-up to draw the figures are posed in full, however far out the main view is.
      // A tool's target has the edge, in the tool's colour, before whoever is chosen.
      folk.pick(aimed >= 0 ? aimed : chosen, aimed >= 0 ? AIMED : CHOSEN)
      // The sight turns and the flame licks by the clock on the wall, so they move with the game paused too.
      const beat = performance.now()
      sight.rotation.y = beat * SIGHT_TURN
      ghost.children.forEach((tongue, k) => {
        const lick = Math.sin(beat * GHOST_FLICKER * (1 + k * 0.4) + k * 2)
        tongue.scale.set(GHOST_SIZE[k][0] * (1 - 0.1 * lick), GHOST_SIZE[k][1] * (1 + 0.18 * lick), GHOST_SIZE[k][0] * (1 - 0.1 * lick))
      })
      // Whether this is a frame the close-up is drawn on: at its own pace, and at once for a new subject.
      const subject = chosen >= 0 ? chosen : mark >= 0 ? -2 - mark : -1
      const closeUp = thumb !== undefined && subject !== -1 && (subject !== thumbOf || (++thumbWait >= THUMB_EVERY_FRAMES && performance.now() - thumbAt >= THUMB_EVERY_MS))
      if (closeUp) { thumbOf = subject; thumbAt = performance.now(); thumbWait = 0 }
      if (subject === -1) thumbOf = -1
      folk.update(alpha, closeUp ? Math.max(view.zoom, THUMB_ZOOM) : view.zoom)
      // Work in hand: trestles and a toolbox on every cell being mended, and on a holed wall the new courses going up, a third at a time.
      for (const c of mending) { trestles.drop(c); courses.drop(c) }
      mending.length = 0
      for (let k = 0; k < folk.works.length && mending.length < WORKS_MAX; k += 2) {
        const c = folk.works[k], stage = Math.min(STAGES, 1 + Math.floor(folk.works[k + 1] * STAGES))
        if (mending.includes(c)) continue
        mending.push(c)
        spare.position.set(c % W + 0.5, 0, Math.floor(c / W) + 0.5)
        spare.scale.set(1, 1, 1)
        spare.updateMatrix()
        trestles.put(c, spare.matrix)
        if (city.tile[c] !== T.Hole) continue
        spare.scale.set(COURSE_WIDTH, stage / (STAGES + 1), COURSE_WIDTH)
        spare.updateMatrix()
        courses.put(c, spare.matrix)
      }
      outdoors.update(!roofs.visible && quality.plants)
      // A shot is a moment: its line, and the flame at the muzzle, show for a tick or two only.
      young.length = 0
      for (let k = 0; k < sim.flashes.length; k += 3) if (sim.tick - sim.flashes[k + 2] <= SHOT_TICKS) young.push(sim.flashes[k], sim.flashes[k + 1], sim.flashes[k + 2])
      shots.draw(young)
      const fired = Math.min(young.length / 3, SHOTS_MAX)
      for (let k = 0; k < fired; k++) {
        const from = young[k * 3], to = young[k * 3 + 1]
        const dx = to % W - from % W, dz = Math.floor(to / W) - Math.floor(from / W), far = Math.hypot(dx, dz) || 1
        muzzleAt.setXYZ(k, from % W + 0.5 + dx / far * MUZZLE_OUT, SHOT_Y, Math.floor(from / W) + 0.5 + dz / far * MUZZLE_OUT)
      }
      muzzleAt.needsUpdate = true
      muzzles.geometry.setDrawRange(0, fired)
      muzzleLight.size = Math.min(MUZZLE_PX_MAX, MUZZLE_PX * view.zoom + 10)
      // Fire: two tongues on every burning cell and burning person, licking; and smoke climbing from the cells.
      const t = sim.tick + alpha
      let fires = 0
      const flame = (x: number, y: number, z: number, seed: number): void => {
        if (fires === FLAMES_MAX) return
        if (!quality.flames) {
          // A square of colour, flickering from one of its colours to the next, each fire to its own beat.
          sparkAt.setXYZ(fires, x, y + PIXEL_FIRE_Y, z)
          const colour = PIXEL_FIRE[Math.floor(t * PIXEL_FLICKER + seed * 0.37) % PIXEL_FIRE.length]
          sparkColour.setXYZ(fires++, colour.r, colour.g, colour.b)
          return
        }
        for (let k = 0; k < TONGUES; k++) {
          // Each tongue sways and stretches to its own beat, so no two fires move alike.
          const lick = Math.sin(t * FLICKER * (1 + k * 0.23) + seed * 1.7 + k * 2.1), gust = Math.sin(t * FLICKER * 0.37 + seed * 0.9)
          const wide = FLAME[0] * FLAME_WIDE[k] * 2 * (1 - 0.12 * lick)
          at.position.set(x + lick * 0.09 * (k % 2 ? -1 : 1) + gust * 0.05, y, z + Math.cos(t * FLICKER * 0.7 + seed + k) * 0.07)
          at.scale.set(wide, FLAME[1] * FLAME_TALL[k] * (0.82 + 0.22 * lick + 0.12 * gust), wide)
          at.updateMatrix()
          flames.setMatrixAt(fires * TONGUES + k, at.matrix)
        }
        // Its light on the ground, pulsing a little; and sparks climbing out of it.
        at.position.set(x, 0.05, z)
        at.scale.setScalar(0.85 + 0.15 * Math.sin(t * FLICKER * 0.8 + seed))
        at.updateMatrix()
        fireGlow.setMatrixAt(fires, at.matrix)
        for (let k = 0; k < EMBERS; k++) {
          const up = (t / 14 + k / EMBERS + (seed % 5) / 5) % 1
          at.position.set(x + Math.sin(seed + k * 3 + up * 6) * 0.3, y + 0.6 + up * EMBER_RISE, z + Math.cos(seed * 2 + k + up * 5) * 0.3)
          at.scale.setScalar(EMBER_SIZE * (1 - up))
          at.updateMatrix()
          embers.setMatrixAt(fires * EMBERS + k, at.matrix)
        }
        fires++
      }
      for (const c of sim.blaze) flame(c % W + 0.5, city.tile[c] === T.Wall ? 1 : 0, Math.floor(c / W) + 0.5, c)
      // A burning person's fire is on them, where they are drawn (between cells as they run), not on the cell they are counted in: it trailed a step behind.
      for (let i = 0; i < sim.n; i++) if (sim.burn[i]) { const [x, z] = folk.where(i); flame(x, 0.3, z, i) }
      flames.count = quality.flames ? fires * TONGUES : 0
      fireGlow.count = quality.flames ? fires : 0
      embers.count = quality.flames ? fires * EMBERS : 0
      sparks.geometry.setDrawRange(0, quality.flames ? 0 : fires)
      sparkAt.needsUpdate = sparkColour.needsUpdate = true
      sparkLook.size = Math.min(PIXEL_FIRE_SPAN[1], Math.max(PIXEL_FIRE_SPAN[0], view.zoom * PIXEL_FIRE_PX))
      flames.instanceMatrix.needsUpdate = fireGlow.instanceMatrix.needsUpdate = embers.instanceMatrix.needsUpdate = true
      // The extinguishers: puffs of white mist blown from each firefighter at the fire, billowing where they land.
      let clouds = 0
      for (let k = 0; k < sim.sprays.length && clouds < MIST_MAX * MIST_PUFFS; k += 3) {
        const from = sim.sprays[k], to = sim.sprays[k + 1]
        const fx = from % W + 0.5, fz = Math.floor(from / W) + 0.5, dx = to % W + 0.5 - fx, dz = Math.floor(to / W) + 0.5 - fz
        for (let p = 0; p < MIST_PUFFS; p++) {
          const along = ((p + (t * 0.5) % 1) / MIST_PUFFS) % 1
          at.position.set(fx + dx * along + Math.sin(t + p * 2 + k) * 0.08 * along, 0.5 + along * 0.25, fz + dz * along + Math.cos(t * 0.8 + p + k) * 0.08 * along)
          at.scale.setScalar(MIST_SIZE[0] + (MIST_SIZE[1] - MIST_SIZE[0]) * along)
          at.updateMatrix()
          mist.setMatrixAt(clouds++, at.matrix)
        }
      }
      mist.count = clouds
      mist.instanceMatrix.needsUpdate = true
      const every = Math.ceil(sim.blaze.length / SMOKE_MAX)
      let puffs = 0
      for (let k = 0; k < sim.blaze.length && puffs < SMOKE_MAX * PUFFS; k += every) {
        const c = sim.blaze[k]
        for (let p = 0; p < PUFFS; p++) {
          // Each puff is somewhere on its climb, by the clock and its own place in the round.
          const up = (t / (SMOKE_RISE * SMOKE_HEIGHT) + p / PUFFS + (c % 7) / 7) % 1
          at.position.set(c % W + 0.5 + up * SMOKE_DRIFT, 1 + up * SMOKE_HEIGHT, Math.floor(c / W) + 0.5 - up * SMOKE_DRIFT * 0.5)
          at.scale.setScalar(SMOKE_SIZE[0] + (SMOKE_SIZE[1] - SMOKE_SIZE[0]) * up)
          at.updateMatrix()
          smoke.setMatrixAt(puffs++, at.matrix)
        }
      }
      smoke.count = puffs
      smoke.instanceMatrix.needsUpdate = true
      // The stoves with a cook at them: the flame flickers under the pot, and steam climbs off it and thins out.
      let lit = 0
      for (let i = 0; i < sim.n && lit < STOVES_MAX; i++) {
        const c = sim.pos[i]
        if (sim.act[i] !== ACT.Cook || sim.kind[i] !== A.Civ || city.obj[c] !== O.Stove) continue
        // The pot is to one side of the stove, which may be turned.
        const turn = city.spin[c] * Math.PI / 2, cos = Math.cos(turn), sin = Math.sin(turn)
        const x = c % W + 0.5 + POT_AT[0] * cos + POT_AT[2] * sin, z = Math.floor(c / W) + 0.5 - POT_AT[0] * sin + POT_AT[2] * cos
        const flicker = 0.8 + 0.2 * Math.sin(t * FLAME_FLICKER + c)
        at.position.set(x, POT_AT[1], z)
        at.scale.set(FLAME_SIZE[0] * flicker, FLAME_SIZE[1], FLAME_SIZE[2] * flicker)
        at.updateMatrix()
        burners.setMatrixAt(lit, at.matrix)
        for (let p = 0; p < STEAM_PUFFS; p++) {
          const up = (t / STEAM_TICKS + p / STEAM_PUFFS + (c % 5) / 5) % 1
          at.position.set(x, POT_AT[1] + STEAM_OFF_POT + up * STEAM_RISE, z)
          // Swelling as it climbs, then gone to nothing at the top, since a puff cannot fade by itself.
          at.scale.setScalar((STEAM_SIZE[0] + (STEAM_SIZE[1] - STEAM_SIZE[0]) * up) * Math.min(1, (1 - up) * 3))
          at.updateMatrix()
          steam.setMatrixAt(lit * STEAM_PUFFS + p, at.matrix)
        }
        lit++
      }
      burners.count = lit
      steam.count = lit * STEAM_PUFFS
      burners.instanceMatrix.needsUpdate = steam.instanceMatrix.needsUpdate = true
      // The convoy. A truck drives the ring to its entry point and parks, and a tank stands
      // by it. A helicopter flies in, hovers while its squad goes down the ropes, and flies off.
      let nTrucks = 0, nTanks = 0, nChoppers = 0
      const now = sim.tick + alpha
      const park = (mesh: InstancedMesh, k: number, x: number, y: number, z: number, yaw: number): void => {
        at.position.set(x, y, z)
        at.rotation.set(0, yaw, 0)
        at.scale.set(1, 1, 1)
        at.updateMatrix()
        mesh.setMatrixAt(k, at.matrix)
      }
      for (let v = 0; v < sim.convoy.length && Math.max(nTrucks, nChoppers) < VEHICLES_MAX; v += CONVOY_N) {
        const from = sim.convoy[v + 1], to = sim.convoy[v + 2], out = sim.convoy[v + 3], lands = sim.convoy[v + 4]
        if (now < out) continue
        const fx = from % W + 0.5, fz = Math.floor(from / W) + 0.5, tx = to % W + 0.5, tz = Math.floor(to / W) + 0.5
        // The models' noses point along +x; a yaw turns that to the way they are going.
        const heading = (dx: number, dz: number): number => Math.atan2(-dz, dx)
        if (sim.convoy[v] === VEHICLE.Truck) {
          const way = Math.min(1, (now - out) / (lands - out))
          park(trucks, nTrucks++, fx + (tx - fx) * way, 0, fz + (tz - fz) * way, heading(tx - fx, tz - fz))
          // Its tank, a little inside the entry point, gun towards the middle of the city.
          if (sim.convoy[v + 6]) {
            const ix = Math.sign(W / 2 - tx) * 2.5, iz = Math.sign(H / 2 - tz) * 2.5
            park(tanks, nTanks++, tx + ix, 0, tz + iz, heading(W / 2 - tx, H / 2 - tz))
          }
          continue
        }
        // In, hovering over the drop, then out the way it came; gone after that.
        const leaves = lands + DROP_TICKS
        if (now > leaves + CHOPPER_TICKS) continue
        const way = now < lands ? (now - out) / (lands - out) : now < leaves ? 1 : 1 - (now - leaves) / CHOPPER_TICKS
        const x = fx + (tx - fx) * way, z = fz + (tz - fz) * way
        const yaw = now < leaves ? heading(tx - fx, tz - fz) : heading(fx - tx, fz - tz)
        park(choppers, nChoppers, x, CHOPPER_Y, z, yaw)
        // Its searchlight sweeps the ground under it in a slow circle, each helicopter's out of step with the next.
        const sx = x + Math.cos(now * SEARCH_RATE + v) * SEARCH_SWING, sz = z + Math.sin(now * SEARCH_RATE + v) * SEARCH_SWING
        throwTo.set(sx - x, -CHOPPER_Y, sz - z)
        at.position.set(x, CHOPPER_Y, z)
        at.scale.set(1, throwTo.length(), 1)
        at.quaternion.setFromUnitVectors(DOWN, throwTo.normalize())
        at.updateMatrix()
        beams.setMatrixAt(nChoppers, at.matrix)
        park(spots, nChoppers, sx, SPOT_Y, sz, 0)
        park(rotors, nChoppers++, x, CHOPPER_Y + ROTOR_Y, z, now * ROTOR_SPIN)
      }
      at.rotation.set(0, 0, 0)
      trucks.count = nTrucks
      tanks.count = nTanks
      choppers.count = rotors.count = beams.count = spots.count = nChoppers
      for (const mesh of [trucks, tanks, choppers, rotors, beams, spots]) mesh.instanceMatrix.needsUpdate = true
      barricade.visible = sim.army >= 2
      const level = lightLevel(hourOf(sim.tick))
      beams.visible = spots.visible = level > 0 && quality.lights
      pools.visible = heads.visible = level > 0 && quality.lights
      lampLight.opacity = LAMP_GLOW[level]
      // Indoors the lights are on from the evening, where there is a floor to see them on.
      rooms.visible = ROOM_GLOW[level] > 0 && !roofs.visible && quality.lights
      roomLight.opacity = ROOM_GLOW[level]
      // The wall lights come on at dusk, before a house's, and stay on.
      ledPools.visible = tubes.visible = halos.visible = LED_GLOW[level] > 0 && !roofs.visible && quality.lights
      ledLight.opacity = LED_GLOW[level]
      haloLight.opacity = LED_POOL[level]
      const day = 1 - NIGHT_WASH[level]
      land.material.color.setScalar(day)
      sky.intensity = SKY_LIGHT * day
      sun.intensity = SUN_LIGHT * day
      const [sx, sz] = cameraSide(view.turn)
      if (thumb && closeUp) {
        // The close-up first, into a corner of the canvas, copied out before the main view is drawn over it: the same
        // scene from the same side, square, close in on whoever or whatever is chosen, with no roofs and no glow.
        const [x, z] = chosen >= 0 ? folk.where(chosen) : [mark % W + 0.5, Math.floor(mark / W) + 0.5]
        const was = [camera.left, camera.right, camera.top, camera.bottom] as const, shown = [roofs.visible, furniture.visible, pointer.visible] as const
        const ratio = renderer.getPixelRatio(), side = THUMB_PX / ratio, half = side / 2 / TILE
        camera.left = -half; camera.right = half; camera.top = half; camera.bottom = -half
        camera.zoom = THUMB_ZOOM
        camera.position.set(x + sx * CAMERA_OUT, CAMERA_OUT, z + sz * CAMERA_OUT)
        camera.lookAt(x, THUMB_LOOK_Y, z)
        camera.updateProjectionMatrix()
        roofs.visible = pointer.visible = false
        furniture.visible = true
        renderer.setViewport(0, 0, side, side)
        renderer.setScissor(0, 0, side, side)
        renderer.setScissorTest(true)
        folk.sizeDots(THUMB_ZOOM)
        renderer.render(scene, camera)
        // And whoever it is about over it, outlined: in their own picture they are never behind a wall.
        camera.updateMatrixWorld()
        edge.color.set(CHOSEN)
        if (outline(chosen, mark, THUMB_ZOOM)) {
          overSky.intensity = sky.intensity
          overSun.intensity = sun.intensity
          renderer.autoClear = false
          renderer.clearDepth()
          renderer.render(overlay, camera)
          renderer.autoClear = true
        }
        thumb.getContext('2d')!.drawImage(canvas, 0, canvas.height - THUMB_PX, THUMB_PX, THUMB_PX, 0, 0, thumb.width, thumb.height)
        renderer.setScissorTest(false)
        renderer.setViewport(0, 0, canvas.width / ratio, canvas.height / ratio)
        ;[camera.left, camera.right, camera.top, camera.bottom] = was
        ;[roofs.visible, furniture.visible, pointer.visible] = shown
        camera.zoom = view.zoom
        // The figures again as the main view has them: dots from far off, not the close-up's full poses.
        folk.update(alpha, view.zoom)
      }
      camera.position.set(view.tx + sx * CAMERA_OUT, CAMERA_OUT, view.tz + sz * CAMERA_OUT)
      camera.lookAt(view.tx, 0, view.tz)
      camera.updateProjectionMatrix()
      folk.sizeDots(view.zoom)
      renderer.render(scene, camera)
      camera.updateMatrixWorld()
      edge.color.set(aimed >= 0 ? AIMED : CHOSEN)
      if (outline(aimed >= 0 ? aimed : chosen, aimed >= 0 ? -1 : mark, view.zoom)) {
        overSky.intensity = sky.intensity
        overSun.intensity = sun.intensity
        // Over the picture just drawn, with depth begun afresh: the white rim, then the model itself on it.
        renderer.autoClear = false
        renderer.clearDepth()
        renderer.render(overlay, camera)
        renderer.autoClear = true
      }
    },
  }
}

// How brightly each cell is lit by the street lamps: the light spreads from every lamp
// over open ground (street, yard, field) out to LAMP_R cells, and stops at walls and
// doors, so it never shines into a building; and the sheet is the map, so it never leaves it.
function lamplight(city: City): DataTexture {
  const light = new Uint8Array(W * H * 4)
  const open = (c: number): boolean => city.tile[c] === T.Street || city.tile[c] === T.Ground || city.tile[c] === T.Field
  const reached = new Int32Array(W * H).fill(-1)
  for (let k = 0; k < city.lamps.length; k++) {
    const lamp = city.lamps[k], lx = lamp % W, ly = Math.floor(lamp / W)
    const queue = [lamp]
    reached[lamp] = k
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q], x = c % W, y = Math.floor(c / W)
      const far = Math.hypot(x - lx, y - ly)
      const bright = Math.round(255 * (1 - far / LAMP_R) ** LAMP_FALL)
      for (let ch = 0; ch < 3; ch++) light[c * 4 + ch] = Math.max(light[c * 4 + ch], bright)
      light[c * 4 + 3] = 255
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const n = ny * W + nx
        if (nx < 0 || nx >= W || ny < 0 || ny >= H || reached[n] === k || !open(n) || Math.hypot(nx - lx, ny - ly) >= LAMP_R) continue
        reached[n] = k
        queue.push(n)
      }
    }
  }
  const texture = new DataTexture(light, W, H, RGBAFormat)
  texture.magFilter = texture.minFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}

// The ground's colours with a little grain: each cell a touch lighter or darker than its
// neighbours, by its place, so grass, tarmac and floors are not flat sheets of one colour.
function grain(city: City, pixels: Uint8Array, sim?: Sim, flat = false): Uint8Array {
  const base = new Uint8Array(city.base.buffer), under = sim && new Uint8Array(sim.ground.buffer)
  for (let c = 0; c < W * H; c++) {
    const by = flat ? 1 : 1 + ((Math.imul(c, GRAIN_MIX) >>> 24) / 255 - 0.5) * GRAIN
    // Under a body the cell keeps its own colour: the blood is the splash drawn over it, not a red square. A burnt body's cell stays charred.
    const burnt = sim !== undefined && sim.charred[c] === 1
    const from = under && (burnt || (sim.body[c] && sim.cause[sim.body[c] - 1] !== CAUSE.Burned)) ? under : base
    // A burnt floor is its own colour scorched darker, not a flat black square: the soot's ragged smear lies over it.
    for (let k = 0; k < 3; k++) pixels[c * 4 + k] = Math.min(255, from[c * 4 + k] * by * (burnt ? SCORCH : 1))
    pixels[c * 4 + 3] = 255
  }
  return pixels
}

// One quad the size of the map, a texel a cell: streets, floors, walls and doors are
// only colours for now. Texture row 0 is the map's row 0, so no flipping anywhere.
function ground(city: City): Mesh<BufferGeometry, MeshBasicMaterial> {
  const texture = new DataTexture(grain(city, new Uint8Array(W * H * 4)), W, H, RGBAFormat)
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
