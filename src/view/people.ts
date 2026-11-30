// The people, drawn from parts made in Blender (rounded, with eyes, a belt, hands and
// shoes): legs, torso, head, hair or hat, arms, and a mark of blood and a thing carried. Skin stays skin; who someone is shows in what they wear, what they
// hold and how they stand. Each part is one instanced box, posed here every paint.

import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, InstancedMesh, MeshLambertMaterial, NearestFilter, Points, PointsMaterial } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { TILE } from './iso.ts'
import { model } from './props.ts'
import { H, K, NONE, O, PALETTE, T, W, isBunk, isDoor } from '../sim/city.ts'
import { ARMY_COOL, CONVOY_N, VEHICLE } from '../sim/army.ts'
import { CIV_SHOT_COOL, isCook } from '../sim/life.ts'
import { REPAIR_TICKS } from '../sim/fire.ts'
import { SHOT_COOL } from '../sim/police.ts'
import { A, ACT, CAUSE, FOOD_FULL, GUN, S, asleep, type Sim } from '../sim/sim.ts'
import { BITE_COOL } from '../sim/zombie.ts'

// People who share a cell stand apart on a 3 by 3 of places this far from each other.
const SPREAD = 0.28
const PLACES = 3
const MATRIX = 16
// Below this zoom a figure is legs, torso and head, standing still: the rest is too small to see.
const DETAIL_ZOOM = 2.5
// Hammer blows a tick.
const HAMMER = 0.06
// Further out than this a figure is a few pixels across: each is drawn as one dot of its colour, with no parts to pose.
const DOT_ZOOM = 1.2
// A dot's width in cells, and the least it is in pixels; and how high off the ground it sits.
const DOT_CELLS = 0.7
const DOT_PX_MIN = 2
// And the most, from far off: a dot should stay a dot.
const DOT_PX_MAX = 7
const DOT_Y = 0.5
// On the lowest quality, close in, a figure is three squares one on another: legs, body and head. How high each sits,
// and how big each is, in cells (and the least, in pixels).
// (Four, the two in the middle the body: short legs, a long body, a short head.)
const BLOCK_Y = [0.1, 0.29, 0.48, 0.67] as const
const BLOCK_CELLS = 0.19
// A square drawn that wide is a slab; each is drawn this much of its height across, so the three make a figure.
const BLOCK_WIDE = 0.7
const BLOCK_TEXELS = 16
// The white edge round whoever is chosen, as dots: this many pixels all round.
const HALO_PX = 2
const POOLS_MAX = 8000
// A pool of blood is a splash, not a disc: a lobed, ragged rim with a few drops flung clear of it. One shape, turned
// and stretched differently on every cell so no two pools match.
const SPLASH = { rim: 44, reach: 0.34, lobes: 0.3, drops: 7, far: [0.42, 0.66], drop: [0.03, 0.075], dropSides: 7, seed: 0x2545f491 } as const
const POOL_MIX = 0x9e3779b1
const POOL_SIZE = [0.8, 1.25] as const
export function splash(): BufferGeometry {
  let state: number = SPLASH.seed
  // ponytail: a tiny generator of its own, so the shape is the same on every load without touching the game's dice.
  const roll = (): number => ((state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0) >>> 0) / 2 ** 32
  const flat: number[] = []
  const fan = (cx: number, cz: number, sides: number, radius: (turn: number) => number): void => {
    for (let k = 0; k < sides; k++) {
      const a = k / sides * Math.PI * 2, b = (k + 1) / sides * Math.PI * 2, ra = radius(k / sides), rb = radius((k + 1) % sides / sides)
      // Wound so the face looks up.
      flat.push(cx, 0, cz, cx + Math.sin(a) * ra, 0, cz + Math.cos(a) * ra, cx + Math.sin(b) * rb, 0, cz + Math.cos(b) * rb)
    }
  }
  // The rim: a few broad lobes, finer ripples on them, and a jag here and there.
  const waves = [[3, roll()], [5, roll()], [9, roll()]].map(([n, at]) => [n, at * Math.PI * 2, roll()])
  const jags = Array.from({ length: SPLASH.rim }, () => roll() < 0.18 ? 0.12 + roll() * 0.14 : 0)
  fan(0, 0, SPLASH.rim, turn => SPLASH.reach * (1 + waves.reduce((sum, [n, at, weight]) => sum + Math.sin(turn * Math.PI * 2 * n + at) * weight, 0) * SPLASH.lobes) + jags[Math.round(turn * SPLASH.rim) % SPLASH.rim])
  for (let k = 0; k < SPLASH.drops; k++) {
    const a = roll() * Math.PI * 2, far = SPLASH.far[0] + roll() * (SPLASH.far[1] - SPLASH.far[0]), size = SPLASH.drop[0] + roll() * (SPLASH.drop[1] - SPLASH.drop[0])
    fan(Math.sin(a) * far, Math.cos(a) * far, SPLASH.dropSides, () => size)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(flat), 3))
  // Flat on the ground, so lit from straight above.
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(flat.length).map((_, k) => k % 3 === 1 ? 1 : 0), 3))
  return geometry
}
// A shot or a bite shows in the pose for this many ticks after it.
const POSE_TICKS = 8
// A zombie's bite is shown for this long after it lands, the lunge taking the first of it; and how fast it worries at
// its prey, pounds at what is in its way (blows a tick, the wind-up taking this share of each) and claws when it chases.
const BITE_TICKS = 14
const BITE_LUNGE = 3
const BITE_TEAR = 1.7
const SMASH_RATE = 0.16
const SMASH_WIND = 0.7
const CLAW_RATE = 0.9
const HALF_PI = Math.PI / 2
// Sweeping: how fast the strokes come (radians a tick), and where the broom's top is held.
const SWEEP = 0.45
// Chest high: held any lower the bristles are under the floor, and only a stick shows.
const BROOM_AT = [0.03, 0.8, 0.2] as const
// A squad let down from a helicopter comes down its ropes from this height over this many ticks.
export const CHOPPER_Y = 6
export const DROP_TICKS = 45
// Blood on a figure is a stain, not a square: a blotch at the top (the mouth of a zombie, the bite of the bitten) with
// a lobe to one side, runs of uneven length down from it and a drop fallen clear. Each piece is a box in a unit square
// standing on its foot: left, bottom, right, top.
const STAIN = [
  [-0.36, 0.56, 0.4, 1], [-0.5, 0.42, -0.08, 0.82], [0.22, 0.66, 0.5, 0.9],
  [-0.32, 0.04, -0.16, 0.56], [0.04, 0.22, 0.2, 0.6], [0.3, 0.38, 0.42, 0.66], [-0.06, 0, 0.06, 0.1],
] as const
// How fast a standing zombie sways (radians a tick); and from what fright, and under what belly, it shows in how one stands.
const ZOMBIE_SWAY = 0.09
const FRIGHT_SHOWS = 128
// Someone standing about changes what they do with their hands every so many ticks.
const IDLE_TURN = 110
// Someone who has just eaten is shown eating for this many ticks.
const EATING_TICKS = 60
// At a desk or a counter one stands behind it, this far from its middle, not in it.
const BEHIND = 0.42
const HUNGER_SHOWS = 3600
// How fast the limbs swing (radians a tick) and how far (radians), walking and running.
const WALK = [0.9, 0.6] as const
const RUN = [1.4, 1.0] as const
// Heights a lying figure lies at: on the ground, on a bed, over a shoulder.
// How far towards the foot of a bed (the end away from its pillow, whichever way it is turned) a sleeper's feet are.
const BED_FOOT = 0.4
// A pistol is the long gun's model cut short; and the tints that tell the two apart.
const PISTOL = [1.1, 0.4, 1.1] as const
const PISTOL_TINT = [0.35, 0.38, 0.45] as const
const SHOTGUN_TINT = [1, 0.72, 0.5] as const
// Crouched at a crop, one foot forward: how far the hips come down, how far the front leg goes out and the back one trails, and how far the body tips forward.
const KNEEL = { sink: 0.13, fore: 1.0, aft: 0.55, lean: 0.45 } as const
// Someone hiding is down on the floor: how far the hips come down, how far each leg is folded (one out in front, one
// tucked behind), and the bend of the back. The sink is what a leg of that length loses in height at that angle, so the
// hips rest almost on the floor: squatting with daylight under them, seen from behind they hung in the air.
const CROUCH = { sink: 0.22, fold: 1.3, lean: 0.3, arms: 2.5 } as const
const LIE = { ground: 0.06, bed: 0.34, bunk: 0.86, carried: 0.74 } as const

// Each part: its size, and the pivot it turns about, from the feet (x right, y up, z forward).
const SIZE = {
  leg: [0.1, 0.3, 0.1], torso: [0.26, 0.3, 0.15], head: [0.17, 0.17, 0.17], hair: [0.19, 0.06, 0.19], arm: [0.07, 0.27, 0.07],
  blood: [0.24, 0.36, 0.03], wound: [0.13, 0.15, 0.03], pack: [0.2, 0.22, 0.12],
} as const
const PIVOT = {
  legL: [-0.06, 0.3, 0], legR: [0.06, 0.3, 0], torso: [0, 0.3, 0], head: [0, 0.6, 0], hair: [0, 0.76, 0], armL: [-0.17, 0.59, 0], armR: [0.17, 0.59, 0],
  blood: [0, 0.32, 0.085], wound: [0.06, 0.44, 0.085], rifle: [0.19, 0.5, 0.05], pack: [0, 0.6, -0.14],
} as const

const rgb = (hex: string): [number, number, number] => { const c = new Color(hex); return [c.r, c.g, c.b] }
const SKIN = ['#f1c9a5', '#e0ac7e', '#c68e63', '#a06a42', '#6e4428'].map(rgb)
const HAIR = ['#2b1d12', '#5a3a1e', '#a8763a', '#d9c07a', '#8a8a8a'].map(rgb)
const SHIRT = ['#d9d4c7', '#b5483c', '#3c6fb5', '#4f9a5a', '#c9a23a', '#7a4fa0', '#d77a2f', '#4aa5a5', '#8a8f99', '#c46a92'].map(rgb)
const TROUSERS = ['#2f3a55', '#3b3b3b', '#6b5a42', '#1f2a2a', '#55606e'].map(rgb)
// What the force wears: shirt, trousers and hat.
const UNIFORM: Partial<Record<number, [number, number, number][]>> = {
  [A.Police]: [PALETTE.police, '#1c2a55', '#1c2a55'].map(rgb),
  [A.Medic]: ['#f2f2f2', PALETTE.medic, '#f2f2f2'].map(rgb),
  [A.Guard]: [PALETTE.guard, '#22302e', PALETTE.guard].map(rgb),
  [A.Fire]: [PALETTE.firefighter, '#7a2a22', '#e8c547'].map(rgb),
  [A.Soldier]: [PALETTE.soldier, '#4a5a2a', '#3d4a22'].map(rgb),
}
const WHOLE = [1, 1, 1] as const, WHITE = rgb('#ffffff')
const BLOOD = rgb('#8f0f0f'), CHARCOAL = rgb(PALETTE.char), SACK = rgb(PALETTE.criminal), TANK = rgb('#e8c547'), HARD_HAT = rgb('#f2c200')
// What a job is dressed in, for those with no uniform: an office's shirts and ties, a shop's colours (one to a shop, so
// its staff match), a care nurse's scrubs, a farm's denim, a cafe's apron, and a waiter's black and white.
const OFFICE_SHIRT = ['#f4f1e6', '#cfdcf0', '#e9d7dc'].map(rgb)
const TIE = ['#8a2432', '#1f3a6b', '#2b2b2e', '#4f6b3a', '#7a4fa0'].map(rgb)
const SHOP_COLOUR = ['#c8443a', '#2f7d6b', '#d98a2b', '#3d5fa8'].map(rgb)
const HI_VIS = rgb('#f08a1c'), SCRUBS = rgb('#7fc4c0'), DENIM = rgb('#3d5a8a'), CAFE_APRON = rgb('#5a3d2a'), WAITER_BLACK = rgb('#22232a'), WAITER_SHIRT = rgb('#f2f0ea')
// The clothes' models, in the order they are taken up below.
const WEAR = ['wear-apron', 'wear-tie', 'wear-coat', 'wear-bib', 'hat-helmet', 'hat-cap', 'wear-vest', 'wear-bands', 'wear-cross', 'wear-collar', 'wear-tag', 'hat-straw'] as const
// A cup of coffee is held like a tool, though having one is no work; and where it is lifted to for a sip.
const CUP = 100
const SIP_Y = 0.3
// What a working hand holds, by what it is doing: its size, where it hangs from, and its colour.
const TOOL: Partial<Record<number, [readonly number[], readonly number[], [number, number, number]]>> = {
  [ACT.Water]: [[0.14, 0.14, 0.1], [0.2, 0.42, 0.16], rgb('#5f8fb5')],
  // A shovel's and a hoe's handle, held out in front and worked into the ground.
  [ACT.Dirt]: [[0.035, 0.6, 0.035], [0.1, 0.5, 0.2], rgb('#8a6a44')],
  [ACT.Plow]: [[0.035, 0.6, 0.035], [0.1, 0.5, 0.2], rgb('#6b5236')],
  [ACT.Watch]: [[0.07, 0.11, 0.02], [0.15, 0.7, 0.2], rgb('#15151a')],
  [ACT.Serve]: [[0.26, 0.025, 0.2], [-0.17, 0.5, 0.26], rgb('#c9ccd2')],
  [CUP]: [[0.055, 0.085, 0.055], [0.17, 0.4, 0.24], rgb('#f4f1e6')],
}
// Someone watching takes a picture now and then: how often (a share of the time), and how big the flash.
const FLASH_SHARE = 0.03
const FLASH_RATE = 0.04
// The flash's picture is this many texels across, and is drawn this many pixels wide a unit of zoom, up to a most.
const FLASH_TEXELS = 64
const FLASH_PX = 7
const FLASH_PX_MAX = 90
const FLASHES_MAX = 256
// An officer holding a line stands this far out from the door, behind the barricade.
const BEHIND_LINE = 0.75
const ZOMBIE = rgb(PALETTE.zombie)
// A zombie's skin is a dead, pale green and its clothes have gone drab, so it is told at a glance from someone
// living who is only bitten or hurt, whose skin and clothes are still their own.
const ZOMBIE_SKIN = ['#a9c79b', '#97b98d', '#b6d0a8'].map(rgb)
const ZOMBIE_DRAB = 0.62
const drabShirt: [number, number, number] = [0, 0, 0], drabTrousers: [number, number, number] = [0, 0, 0]
const drab = (colour: readonly number[], into: [number, number, number]): [number, number, number] => {
  for (let k = 0; k < 3; k++) into[k] = colour[k] * ZOMBIE_DRAB
  return into
}
// An inmate's overalls, top and legs: from the pale orange of someone in for a night to the deep orange of the dangerous.
const JUMPSUIT = ['#ffc98a', '#ffa64d', '#f07f1e', '#c2560a'].map(hex => [rgb(hex), rgb(hex).map(v => v * 0.82) as [number, number, number], rgb(hex)])
const STRAIN = { runner: rgb(PALETTE.runner), instant: rgb(PALETTE.instant), swarm: rgb(PALETTE.swarm) }

// How people are drawn: a dot each; legs, body and head; or all of them, arms and hair and what they hold.
export type Figures = 'dots' | 'plain' | 'full'
type Part = { mesh: InstancedMesh; m: Float32Array; c: Float32Array }
// A thing worn, and how many of it are on this paint.
type Worn = Part & { n: number }

// `where` is where a slot's figure was last drawn (x, z on the ground): the ring and the camera go by it.
export async function people(sim: Sim): Promise<{ group: Group; update(alpha: number, zoom: number): void; where(slot: number): [number, number]; works: number[]; meshes: InstancedMesh[]; sizeDots(zoom: number): void; pick(slot: number, colour: string): void; setFigures(mode: Figures): void; dotted(zoom: number): boolean }> {
  const slots = sim.kind.length
  const { tile, obj } = sim.city
  // A box hanging from its pivot (a limb) and one standing on it (a torso, a head).
  const hang = new BoxGeometry(1, 1, 1).translate(0, -0.5, 0), stand = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const loader = new GLTFLoader()
  const [limb, trunk, skull, crown, rifle, besom, maul] = await Promise.all(['part-limb', 'part-torso', 'part-head', 'part-hair', 'rifle', 'broom', 'hammer'].map(name => model(loader, name)))
  // The Blender parts carry their own light and dark (eyes, belt, shoes), which the tint multiplies.
  const shaded = new MeshLambertMaterial({ vertexColors: true }), plain = new MeshLambertMaterial()
  const group = new Group()
  const stain = mergeGeometries(STAIN.map(([x0, y0, x1, y1]) => new BoxGeometry(x1 - x0, y1 - y0, 1).translate((x0 + x1) / 2, (y0 + y1) / 2, 0)))
  const part = (geometry: BufferGeometry): Part => {
    const mesh = new InstancedMesh(geometry, geometry.hasAttribute('color') ? shaded : plain, slots)
    // The figures move, and the bounds three.js would cull by are taken once.
    mesh.frustumCulled = false
    mesh.setColorAt(0, new Color())
    group.add(mesh)
    return { mesh, m: mesh.instanceMatrix.array as Float32Array, c: mesh.instanceColor!.array as Float32Array }
  }
  const legL = part(limb), legR = part(limb), torso = part(trunk), head = part(skull)
  const hair = part(crown), armL = part(limb), armR = part(limb), mark = part(stain), item = part(hang), gun = part(rifle), broom = part(besom), mallet = part(maul)
  const coarse = [legL, legR, torso, head], fine = [hair, armL, armR, mark, item, gun, broom, mallet]
  // What is worn over the figure, drawn with the fine parts. Few wear any one thing, so each is counted out afresh
  // every paint, to those wearing it, and not kept a place for every slot as the body's parts are.
  const garb: Worn[] = (await Promise.all(WEAR.map(name => model(loader, name)))).map(geometry => ({ ...part(geometry), n: 0 }))
  const [apron, tie, coat, bib, helmet, cap, vest, bands, cross, collar, tag, straw] = garb
  const pools = new InstancedMesh(splash(), new MeshLambertMaterial({ color: '#6b0c0c' }), POOLS_MAX)
  pools.frustumCulled = false
  // A phone's flash: a point of light drawn as a soft burst with four rays, always facing
  // the view, adding its light to whatever is behind it.
  const burst = document.createElement('canvas')
  burst.width = burst.height = FLASH_TEXELS
  const pen = burst.getContext('2d')!, mid = FLASH_TEXELS / 2
  const glow = pen.createRadialGradient(mid, mid, 0, mid, mid, mid)
  glow.addColorStop(0, 'rgba(255,255,255,1)')
  glow.addColorStop(0.18, 'rgba(255,255,240,0.85)')
  glow.addColorStop(0.5, 'rgba(200,225,255,0.25)')
  glow.addColorStop(1, 'rgba(180,210,255,0)')
  pen.fillStyle = glow
  pen.fillRect(0, 0, FLASH_TEXELS, FLASH_TEXELS)
  pen.strokeStyle = 'rgba(255,255,255,0.9)'
  pen.lineWidth = 2
  pen.beginPath()
  pen.moveTo(2, mid); pen.lineTo(FLASH_TEXELS - 2, mid)
  pen.moveTo(mid, 2); pen.lineTo(mid, FLASH_TEXELS - 2)
  pen.stroke()
  const flashAt = new BufferAttribute(new Float32Array(FLASHES_MAX * 3), 3)
  const flashLight = new PointsMaterial({ map: new CanvasTexture(burst), sizeAttenuation: false, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false })
  const dotAt = new BufferAttribute(new Float32Array(slots * BLOCK_Y.length * 3), 3), dotColour = new BufferAttribute(new Float32Array(slots * BLOCK_Y.length * 3), 3)
  const dotLook = new PointsMaterial({ vertexColors: true, sizeAttenuation: false, alphaTest: 0.5 })
  // A point is drawn square: for the stacked figures it wears a picture that is solid only down its middle.
  const slim = document.createElement('canvas')
  slim.width = slim.height = BLOCK_TEXELS
  const across = Math.round(BLOCK_TEXELS * BLOCK_WIDE)
  const slimPen = slim.getContext('2d')!
  // White, so each point keeps its own colour.
  slimPen.fillStyle = '#fff'
  slimPen.fillRect((BLOCK_TEXELS - across) >> 1, 0, across, BLOCK_TEXELS)
  const slimMap = new CanvasTexture(slim)
  slimMap.magFilter = slimMap.minFilter = NearestFilter
  const dots = new Points(new BufferGeometry().setAttribute('position', dotAt).setAttribute('color', dotColour), dotLook)
  dots.frustumCulled = false
  // Whoever is chosen, as dots: the same dots in white and a little bigger, drawn under their own, so a white edge
  // shows all round them. (Through a wall too: it marks where they are.)
  const haloAt = new BufferAttribute(new Float32Array(BLOCK_Y.length * 3), 3)
  const haloLook = new PointsMaterial({ color: '#ffffff', sizeAttenuation: false, alphaTest: 0.5, depthTest: false })
  const halo = new Points(new BufferGeometry().setAttribute('position', haloAt), haloLook)
  halo.frustumCulled = false
  halo.renderOrder = 1
  dots.renderOrder = 2
  let picked = -1
  const flashes = new Points(new BufferGeometry().setAttribute('position', flashAt), flashLight)
  flashes.frustumCulled = false
  group.add(pools, flashes, halo, dots)

  // Where each stood a tick ago and stands now, to glide between; and the way each faces.
  const from = new Int32Array(slots).fill(-1), to = new Int32Array(slots).fill(-1), yaw = new Float32Array(slots)
  let seen = -1
  // How much of a figure is drawn at all, by the quality asked for.
  let figures: Figures = 'full'
  // Whether the dots are stacked three to a figure; and their size for a view at a zoom, which is set for each picture
  // drawn (the main view and a card's close-up are at different zooms, and one size for both made the close-up's
  // squares fill the map).
  let stacked = false
  const sizeDots = (zoom: number): void => {
    haloLook.size = HALO_PX * 2 * devicePixelRatio + (stacked ? Math.max(DOT_PX_MIN, BLOCK_CELLS * TILE * zoom) : Math.min(DOT_PX_MAX, Math.max(DOT_PX_MIN, DOT_CELLS * TILE * zoom))) * devicePixelRatio
    dotLook.size = (stacked ? Math.max(DOT_PX_MIN, BLOCK_CELLS * TILE * zoom) : Math.min(DOT_PX_MAX, Math.max(DOT_PX_MIN, DOT_CELLS * TILE * zoom))) * devicePixelRatio
  }
  // The cells being mended this frame and how far along each is (0 to 1), in pairs.
  const works: number[] = []
  // Per cell, the frame in which a sleeper last took its lower berth.
  const berth = new Uint32Array(W * H)
  let frame = 0
  const drawnX = new Float32Array(slots), drawnZ = new Float32Array(slots)

  // The pose of the figure being drawn: where its feet are, the way it faces, how far it leans.
  let ox = 0, oy = 0, oz = 0, c1 = 1, s1 = 0, lean = 0, cb = 1, sb = 0
  const put = (p: Part, i: number, pivot: readonly number[], size: readonly number[], pitch: number): void => {
    const { m } = p, o = i * MATRIX
    const [px, py, pz] = pivot, [sx, sy, sz] = size
    const qy = py * cb - pz * sb, qz = py * sb + pz * cb
    const ca = Math.cos(lean + pitch), sa = Math.sin(lean + pitch)
    m[o] = c1 * sx; m[o + 1] = 0; m[o + 2] = -s1 * sx
    m[o + 4] = s1 * sa * sy; m[o + 5] = ca * sy; m[o + 6] = c1 * sa * sy
    m[o + 8] = s1 * ca * sz; m[o + 9] = -sa * sz; m[o + 10] = c1 * ca * sz
    m[o + 12] = ox + c1 * px + s1 * qz; m[o + 13] = oy + qy; m[o + 14] = oz - s1 * px + c1 * qz; m[o + 15] = 1
  }
  const hide = (p: Part, i: number): void => { p.m.fill(0, i * MATRIX, i * MATRIX + 11) }
  const paint = (p: Part, i: number, colour: readonly number[]): void => { p.c[i * 3] = colour[0]; p.c[i * 3 + 1] = colour[1]; p.c[i * 3 + 2] = colour[2] }
  // A thing put on the figure being drawn: at its own size, where the torso stands or the head ends.
  const don = (g: Worn, colour: readonly number[], pivot: readonly number[] = PIVOT.torso, pitch = 0): void => { put(g, g.n, pivot, WHOLE, pitch); paint(g, g.n++, colour) }

  return {
    group,
    where: slot => [drawnX[slot], drawnZ[slot]],
    works,
    setFigures(mode) { figures = mode },
    pick(slot, colour) { picked = slot; haloLook.color.set(colour) },
    sizeDots,
    dotted: zoom => figures === 'dots' || zoom < DOT_ZOOM,
    meshes: [...coarse, ...fine].map(p => p.mesh),
    update(alpha, zoom) {
      const n = sim.n, detail = figures === 'full' && zoom >= DETAIL_ZOOM
      if (sim.tick !== seen) {
        seen = sim.tick
        for (let i = 0; i < n; i++) { from[i] = to[i] < 0 ? sim.pos[i] : to[i]; to[i] = sim.pos[i] }
      }
      frame++
      works.length = 0
      const far = figures === 'dots' || zoom < DOT_ZOOM
      for (const p of coarse) { p.mesh.count = n; p.mesh.visible = !far }
      for (const p of fine) { p.mesh.count = n; p.mesh.visible = detail }
      for (const g of garb) { g.n = g.mesh.count = 0; g.mesh.visible = detail }
      dots.visible = far
      halo.visible = false
      pools.visible = flashes.visible = !far
      if (far) {
        // The whole city in view: a dot each, where they are between this cell and the last. Close in on the lowest
        // quality the dot is three: trousers, shirt (or what they are, by its colour) and face.
        const blocks = zoom >= DOT_ZOOM
        const at = dotAt.array as Float32Array, tint = dotColour.array as Float32Array
        const zed = sim.runner ? STRAIN.runner : sim.instant ? STRAIN.instant : sim.swarm ? STRAIN.swarm : ZOMBIE
        let count = 0
        for (let i = 0; i < n; i++) {
          const kind = sim.kind[i]
          if (kind === A.None) continue
          const a = from[i], c = to[i]
          const near = Math.abs(c % W - a % W) + Math.abs(Math.floor(c / W) - Math.floor(a / W)) <= 2, back = near ? 1 - alpha : 0
          const x = c % W + 0.5 + (a % W - c % W) * back, z = Math.floor(c / W) + 0.5 + (Math.floor(a / W) - Math.floor(c / W)) * back
          drawnX[i] = x; drawnZ[i] = z
          if (i === picked) {
            halo.visible = true
            for (let k = 0; k < BLOCK_Y.length; k++) haloAt.setXYZ(k, x, blocks ? BLOCK_Y[k] : DOT_Y, z)
            haloAt.needsUpdate = true
          }
          const colour = kind === A.Zombie ? zed : UNIFORM[kind]?.[0] ?? SHIRT[i * 7 % SHIRT.length]
          if (!blocks) {
            at[count * 3] = x; at[count * 3 + 1] = DOT_Y; at[count * 3 + 2] = z
            tint[count * 3] = colour[0]; tint[count * 3 + 1] = colour[1]; tint[count * 3 + 2] = colour[2]
            count++
            continue
          }
          const legs = UNIFORM[kind]?.[1] ?? TROUSERS[i * 3 % TROUSERS.length], face = kind === A.Zombie ? ZOMBIE_SKIN[i % ZOMBIE_SKIN.length] : SKIN[i % SKIN.length]
          for (let k = 0; k < BLOCK_Y.length; k++) {
            const part = k === 0 ? legs : k === BLOCK_Y.length - 1 ? face : colour
            at[count * 3] = x; at[count * 3 + 1] = BLOCK_Y[k]; at[count * 3 + 2] = z
            tint[count * 3] = part[0]; tint[count * 3 + 1] = part[1]; tint[count * 3 + 2] = part[2]
            count++
          }
        }
        dots.geometry.setDrawRange(0, count)
        dotAt.needsUpdate = dotColour.needsUpdate = true
        if (stacked !== blocks) { dotLook.map = haloLook.map = blocks ? slimMap : null; dotLook.needsUpdate = haloLook.needsUpdate = true }
        stacked = blocks
        sizeDots(zoom)
        return
      }
      const t = sim.tick + alpha
      let lit = 0
      // The squads that came by helicopter, and when each was let down.
      const dropped = new Map<number, number>()
      for (let v = 0; v < sim.convoy.length; v += CONVOY_N) if (sim.convoy[v] === VEHICLE.Chopper && sim.convoy[v + 6]) dropped.set(sim.convoy[v + 5] + 1, sim.convoy[v + 4])
      const strain = sim.runner ? STRAIN.runner : sim.instant ? STRAIN.instant : sim.swarm ? STRAIN.swarm : BLOOD

      for (let i = 0; i < n; i++) {
        const kind = sim.kind[i], c = to[i]
        const body = kind === A.None && sim.body[c] === i + 1
        if (kind === A.None && !body) {
          for (const p of coarse) hide(p, i)
          if (detail) for (const p of fine) hide(p, i)
          continue
        }
        // Gliding from the last cell to this one, when they are neighbours.
        const a = from[i]
        const dx = c % W - a % W, dz = Math.floor(c / W) - Math.floor(a / W)
        const moving = a !== c && Math.abs(dx) + Math.abs(dz) <= 2
        const glide = moving ? alpha - 1 : 0
        if (moving) yaw[i] = Math.atan2(dx, dz)
        ox = c % W + 0.5 + (i % PLACES - 1) * SPREAD + dx * glide
        oz = Math.floor(c / W) + 0.5 + (Math.floor(i / PLACES) % PLACES - 1) * SPREAD + dz * glide
        oy = 0
        if (!moving && (obj[c] === O.Desk || obj[c] === O.Counter || obj[c] === O.Table || obj[c] === O.Stove)) {
          // Behind the desk (or the counter, the table), facing out across the top, whichever way it is turned. At a
          // stove it is the other way about: its back is to a wall, and the cook stands in front of it, facing it.
          const out = sim.city.spin[c] * HALF_PI, side = obj[c] === O.Stove ? 1 : -1
          ox = c % W + 0.5 + Math.sin(out) * BEHIND * side
          oz = Math.floor(c / W) + 0.5 + Math.cos(out) * BEHIND * side
          yaw[i] = side > 0 ? out + Math.PI : out
        }
        // On the sofa: in the middle of it, facing out from its back.
        if (!moving && obj[c] === O.Sofa) { ox = c % W + 0.5; oz = Math.floor(c / W) + 0.5; yaw[i] = sim.city.spin[c] * HALF_PI }
        const state = sim.state[i], zombie = kind === A.Zombie
        if (state === S.Hold && kind === A.Police && sim.line[c]) {
          // Behind the barricade, on the side that is open ground, facing out.
          for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const side = tile[c + sx + sz * W]
            if (side !== T.Street && side !== T.Ground) continue
            ox = c % W + 0.5 + sx * BEHIND_LINE
            oz = Math.floor(c / W) + 0.5 + sz * BEHIND_LINE
            yaw[i] = Math.atan2(sx, sz)
            break
          }
        }
        if (!moving && state === S.Idle && sim.act[i] === ACT.Watch && sim.zpos[i] !== c) {
          // Watching, one faces what is being watched: the scene of the call, or the fire.
          const at = sim.zpos[i]
          yaw[i] = Math.atan2(at % W + 0.5 - ox, Math.floor(at / W) + 0.5 - oz)
        }
        // A zombie turns on what it has its teeth in, and on the door or wall it is pounding.
        const biting = zombie && sim.cool[i] > BITE_COOL - BITE_TICKS
        const smashing = zombie && !biting && !moving && sim.act[i] === ACT.Smash
        if ((biting || smashing) && sim.mark[i] !== c) {
          const at = sim.mark[i]
          yaw[i] = Math.atan2(at % W + 0.5 - ox, Math.floor(at / W) + 0.5 - oz)
        }
        c1 = Math.cos(yaw[i]); s1 = Math.sin(yaw[i])

        const role = zombie || body ? sim.was[i] : kind
        // Off duty one of the services is in their own clothes, the gun left at work.
        const off = !zombie && !body && sim.state[i] === S.Off
        const armed = !zombie && !body && !off && (sim.armed[i] > 0 || role === A.Police || role === A.Guard || role === A.Soldier)
        const cool = sim.cool[i]
        const shooting = armed && cool > (role === A.Soldier ? ARMY_COOL : role === A.Civ ? CIV_SHOT_COOL : SHOT_COOL) - POSE_TICKS
        const running = moving && (state === S.Flee || state === S.Frenzy || state === S.Respond || (zombie && sim.runner))
        const panic = !zombie && (sim.burn[i] > 0 || (role === A.Civ && sim.aware[i] > 0 && moving))
        const [rate, reach] = running ? RUN : WALK
        const swing = moving ? Math.sin(t * rate + i) * reach : 0
        let legs = swing, other = -swing, left = -swing * 0.7, right = swing * 0.7, lying = false
        // The head may nod or turn apart from the body; the whole figure may sway or sink.
        let nod = 0, look = 0, sway = 0, sink = 0, hammering = false
        // The tool in hand, if the work has one, and how it is held.
        let tool = ACT.None as number, wield = 0, twist = 0
        lean = running ? 0.25 : 0

        if (body) { lying = true; oy = LIE.ground }
        else if (state === S.Carried) { lying = true; oy = LIE.carried }
        else if (state === S.Down) { lying = true; oy = LIE.ground }
        else if (!moving && (obj[c] === O.Bed || obj[c] === O.Ward) && (state === S.Idle || state === S.Quarantine || state === S.Restrained || state === S.Hide || state === S.Off || state === S.Rest)) {
          // Along the bed with the head on its pillow, not wherever they stopped: lying across it they hung out over the floor.
          lying = true; oy = LIE.bed
          // A bunk sleeps two: whoever comes second in the frame's count has the top berth.
          if (isBunk(sim.city, sim.city.id[c])) { if (berth[c] === frame) oy = LIE.bunk; else berth[c] = frame }
          yaw[i] = sim.city.spin[c] * HALF_PI; c1 = Math.cos(yaw[i]); s1 = Math.sin(yaw[i])
          ox = c % W + 0.5 + s1 * BED_FOOT; oz = Math.floor(c / W) + 0.5 + c1 * BED_FOOT
        }
        // Asleep with no bed to lie on: on the floor at home.
        else if (!moving && !zombie && asleep(sim, i)) { lying = true; oy = LIE.ground }
        // Lying still, but for the breath.
        if (lying) { lean = -HALF_PI; legs = other = left = right = 0; if (!body) oy += Math.sin(t * 0.1 + i) * 0.008 }
        else if (zombie) {
          const slow = t * ZOMBIE_SWAY + i * 1.3
          // A twitch now and then: a sharp jerk of the head and an arm, and still again.
          const twitch = Math.max(0, Math.sin(t * 0.11 + i * 2.7)) ** 24
          if (biting) {
            // The bite: a lunge onto one foot with both arms out to seize, then the head down into it, worrying
            // at it from side to side while the arms drag the prey in.
            const into = Math.min(1, (BITE_COOL - cool + alpha) / BITE_LUNGE)
            const tear = Math.sin(t * BITE_TEAR + i)
            lean = 0.25 + into * 0.6
            legs = -into * 0.55
            other = into * 0.4
            left = -1.55 + into * tear * 0.25
            right = -1.55 - into * tear * 0.25
            nod = into * (0.55 + tear * 0.2)
            look = into * tear * 0.45
          } else if (smashing) {
            // Pounding: both fists hauled up over the head and brought down hard, one a little behind the other,
            // the whole body thrown into the blow.
            const beat = (t * SMASH_RATE + i * 0.37) % 1
            const raised = beat < SMASH_WIND ? beat / SMASH_WIND : 1 - (beat - SMASH_WIND) / (1 - SMASH_WIND)
            const late = Math.max(0, raised - 0.15)
            left = -1.0 - raised * 1.8
            right = -1.0 - late * 1.8
            lean = 0.55 - raised * 0.5
            nod = 0.45 - raised * 0.6
            legs = -0.25
            other = 0.3
            sway = Math.sin(t * SMASH_RATE * Math.PI + i) * 0.03
          } else if (moving && state === S.Chase) {
            // After prey: faster and lower, both arms out and clawing at the air in turn, the head up at what it wants.
            other = -swing * 0.6
            lean = 0.38 + Math.sin(t * rate + i) * 0.1
            sway = Math.sin(t * rate * 0.5 + i) * 0.05
            left = -1.45 + Math.sin(t * CLAW_RATE + i) * 0.3
            right = -1.45 - Math.sin(t * CLAW_RATE + i) * 0.3
            nod = 0.1
          } else if (moving) {
            // A lurching walk: one leg dragged stiff behind the other, the body rocking, one arm reaching.
            other = -swing * 0.25
            lean = 0.22 + Math.sin(t * rate + i) * 0.1
            sway = Math.sin(t * rate * 0.5 + i) * 0.05
            left = -1.35 + Math.sin(slow) * 0.15
            right = -0.5 + swing * 0.4
            nod = 0.35
          } else {
            // Standing: swaying on its feet, slumped, arms hanging, the head lolling to one side and round.
            lean = 0.18 + Math.sin(slow) * 0.09
            sway = Math.sin(slow * 0.7) * 0.06
            left = -0.25 + Math.sin(slow * 1.3) * 0.2 - twitch * 0.9
            right = 0.1 + Math.sin(slow * 0.9 + 1) * 0.12
            nod = 0.45 + Math.sin(slow * 0.6) * 0.15 - twitch * 0.5
            look = Math.sin(slow * 0.4) * 0.6 + twitch * 0.8
            legs = Math.sin(slow * 0.7) * 0.08
            other = -legs
          }
        } else if (shooting) { right = -HALF_PI; left = -1.2 }
        else if (panic) { left = Math.PI + Math.sin(t * 2 + i) * 0.3; right = Math.PI - Math.sin(t * 2 + i) * 0.3 }
        else if (state === S.Hide) {
          // Cowering: down on the floor with one leg out in front and one tucked behind, the back a little bent,
          // arms over the bowed head, trembling. (Leaning the whole figure over instead read as someone toppling.)
          lean = CROUCH.lean
          sink = CROUCH.sink
          legs = -CROUCH.fold - lean
          other = CROUCH.fold - lean
          // The arms go up over the bowed head, a little forward of it: straight up they read as a surrender, held
          // out in front as a dive.
          left = right = -CROUCH.arms - lean
          nod = 0.75
          sway = Math.sin(t * 3 + i) * 0.012
        } else if (state === S.Carry) { left = right = -2.4; lean = 0.12 }
        else if (state === S.Hold) { right = -1.3 }
        else if (state === S.Douse) { right = -1.3; left = -0.3 }
        else if (state === S.Build && sim.mark[i]) {
          // Hammering, turned to the work: the arm drawn back slowly and brought down fast, the body going with each blow.
          const beat = (t * HAMMER + i) % 1, blow = beat < 0.7 ? beat / 0.7 : 1 - (beat - 0.7) / 0.3
          right = -0.7 - blow * 1.7
          left = -0.9
          lean = 0.12 + (1 - blow) * 0.14
          nod = 0.3
          hammering = true
          const job = sim.quarry[i] - 1
          yaw[i] = Math.atan2(job % W + 0.5 - ox, Math.floor(job / W) + 0.5 - oz)
          c1 = Math.cos(yaw[i]); s1 = Math.sin(yaw[i])
          // What is being mended, and how far along it is, for the scene to draw.
          works.push(job, 1 - sim.cool[i] / REPAIR_TICKS)
        }
        else if (state === S.Collect || state === S.Respond) lean = moving ? 0.3 : 0
        // A hand out to the door; a hand to the mouth at the fridge, and a nod with each bite.
        else if (isDoor(tile[c])) right = -1.4
        else if (!moving && role === A.Civ && sim.food[i] > FOOD_FULL - EATING_TICKS) { right = -2.2 + Math.sin(t * 0.6 + i) * 0.5; nod = 0.15 + Math.sin(t * 0.6 + i) * 0.15 }
        else if (!moving && state === S.Idle && sim.act[i] && !lying) {
          const act = sim.act[i], beat = Math.sin(t * 0.5 + i)
          tool = act
          // Sowing and picking are done down at the plant: on one knee, the body only a little forward, the hands at the soil.
          // (Bent stiff from the feet, a figure with no knees or waist just looked tipped over.)
          if (act === ACT.Seed || act === ACT.Harvest) {
            lean = KNEEL.lean
            sink = KNEEL.sink
            legs = -KNEEL.fore - lean
            other = KNEEL.aft - lean
            nod = 0.45
            if (act === ACT.Seed) { right = -0.9 + beat * 0.4; left = -0.3 }
            else { left = -0.8 + beat * 0.5; right = -0.8 - beat * 0.5 }
          }
          // Spreading new earth and ploughing it: standing bent to it, both hands on a long handle, driven down into the
          // ground and drawn back; the plough's stroke is the longer.
          else if (act === ACT.Dirt || act === ACT.Plow) {
            const reach = act === ACT.Plow ? 0.55 : 0.3
            lean = 0.4 + beat * 0.12
            right = left = -0.95 + beat * reach
            wield = -0.5 + beat * reach
            legs = -0.2
            other = 0.25
            nod = 0.35
          }
          // The can tipped over the plant.
          else if (act === ACT.Water) { right = -1.1; wield = -0.9 + beat * 0.15; lean = 0.15 }
          // Reaching up to the shelf with one hand, then the other.
          else if (act === ACT.Restock) { left = beat > 0 ? -2.5 : 0; right = beat > 0 ? 0 : -2.5; look = beat * 0.2 }
          // Sweeping: bent to it, both hands on the broom out in front, the head of it drawn across the
          // floor and pushed away again, the body turning with each stroke and the feet shifting.
          else if (act === ACT.Clean) {
            const stroke = Math.sin(t * SWEEP + i)
            left = -0.55 - stroke * 0.2
            right = -0.75 - stroke * 0.25
            wield = -(0.55 + stroke * 0.2)
            twist = stroke * 0.4
            lean = 0.3
            nod = 0.35
            legs = stroke * 0.12
            other = -legs
          }
          // A meal at table: fork to mouth. At the stove: stirring.
          else if (act === ACT.Dine) { right = -1.9 + beat * 0.4; nod = 0.25 + beat * 0.1; lean = 0.1 }
          // At the copier: a sheet fed in, the lid pressed down. At the cooler or the vending machine: a button held, a wait.
          else if (act === ACT.Copy) { right = -1.3 + beat * 0.35; left = -0.5 - beat * 0.2; nod = 0.35; lean = 0.12 }
          else if (act === ACT.Vend) { right = beat > 0.3 ? -1.7 : -0.9; nod = 0.2; sway = Math.cos(t * 0.3 + i) * 0.02 }
          else if (act === ACT.Cook) { right = -1.0 + beat * 0.25; left = -0.3; sway = Math.cos(t * 0.5 + i) * 0.03; nod = 0.3 }
          // The phone held up; a picture now and then.
          else if (act === ACT.Watch) {
            right = -2.0
            look = Math.sin(t * 0.05 + i) * 0.3
            if (detail && lit < FLASHES_MAX && (t * FLASH_RATE + i * 0.37) % 1 < FLASH_SHARE) {
              flashAt.setXYZ(lit++, ox + s1 * 0.22, 0.72, oz + c1 * 0.22)
            }
          }
        }
        else if (!moving && obj[c] === O.Sofa && state === S.Idle && !zombie && !lying) {
          // Sat on the sofa: legs out in front, hands in the lap, the head turning now and then.
          legs = other = -1.45
          left = right = -0.35
          look = Math.sin(t * 0.04 + i) * 0.3
        }
        else if (!moving && (obj[c] === O.Desk || obj[c] === O.Counter)) {
          // At a desk or a counter: hands busy on it, a glance up now and then.
          left = -0.5 + Math.sin(t * 0.5 + i) * 0.12
          right = -0.6 + Math.sin(t * 0.5 + i + 2) * 0.12
          nod = 0.3
          look = Math.max(0, Math.sin(t * 0.03 + i)) ** 6 * 0.9
        } else if (!moving) {
          // Standing about is never standing still: breathing, shifting the weight, and every
          // few seconds something else to do with the hands, each person in their own turn.
          const slow = t * 0.08 + i
          sway = Math.sin(t * 0.05 + i * 2) * 0.025
          sink = Math.sin(slow * 1.3) * 0.006
          look = Math.sin(t * 0.04 + i * 1.7) * 0.7
          const habit = (Math.floor(t / IDLE_TURN) + i) % 6
          // With straight arms, two held out in front read as a zombie's: the living keep theirs
          // down, or use one at a time.
          if (habit === 0) { left = right = Math.sin(slow) * 0.08 }                                // hands at the sides
          else if (habit === 1) { right = -1.0 + Math.sin(slow * 2) * 0.06; nod = 0.45; look = 0 } // looking at a phone
          else if (habit === 2) { left = 0.35; right = 0.35; lean = -0.06 }                        // hands behind the back, rocking
          else if (habit === 3) { right = -2.8 + Math.sin(slow * 3) * 0.2; nod = -0.1 }            // scratching the head
          else if (habit === 4) { right = -0.45 + Math.sin(slow * 2.5) * 0.3; look = Math.sin(slow * 0.7) * 0.4 } // talking with a hand
          else { left = right = Math.sin(slow) * 0.12; legs = Math.sin(slow * 0.8) * 0.1; other = -legs } // shifting from foot to foot
          // Frightened but with nowhere to run: hugging themselves, glancing about fast.
          if (sim.fright[i] > FRIGHT_SHOWS) { left = right = 0.3; lean = 0.15; look = Math.sin(t * 0.5 + i) * 0.9; sway = Math.sin(t * 2.5 + i) * 0.01 }
        } else if (role === A.Civ && sim.food[i] < HUNGER_SHOWS) {
          // Starving: a slow, bent walk, an arm across the belly.
          lean = 0.3
          left = -0.8
          nod = 0.3
        }
        // A waiter carries a tray wherever they go; anyone with a coffee holds it, and sips it now and then, standing or walking.
        let lift = 0
        if (!lying && !zombie && !panic && !shooting && !body) {
          if (sim.act[i] === ACT.Serve) { left = -1.5; tool = ACT.Serve }
          else if (sim.cup[i] > 0 && !tool) {
            const sip = (t * 0.04 + i * 0.3) % 1 < 0.22
            right = sip ? -2.2 : -0.7
            if (sip) { nod = -0.15; lift = SIP_Y }
            tool = CUP
          }
        }
        // The body turned at the waist, for a stroke of the broom.
        if (twist) { c1 = Math.cos(yaw[i] + twist); s1 = Math.sin(yaw[i] + twist) }
        ox += c1 * sway
        oz -= s1 * sway
        oy -= sink
        drawnX[i] = ox
        drawnZ[i] = oz
        if (kind === A.Soldier && dropped.has(sim.squad[i])) {
          // Down the rope, hand over hand.
          const fallen = (t - dropped.get(sim.squad[i])!) / DROP_TICKS
          if (fallen < 1) { oy += CHOPPER_Y * (1 - fallen); left = Math.PI - 0.2; right = Math.PI + 0.2; legs = other = 0.2 }
        }
        cb = Math.cos(lean); sb = Math.sin(lean)

        const burnt = body && sim.cause[i] === CAUSE.Burned
        // In the cells everyone is in orange, and the prison's own in a darker orange the more dangerous they are.
        const inmate = !zombie && !body && state === S.Jailed
        const uniform = off ? undefined : inmate ? JUMPSUIT[sim.menace[i]] : UNIFORM[role]
        // The job shows in the clothes of those with no uniform, by where they work (a builder's is the hard hat).
        const work = sim.work[i], trade = uniform || work === NONE || sim.builder[i] ? NONE : sim.city.rooms[work].kind
        const cooking = trade === K.Restaurant && isCook(sim, i)
        // A builder is in the hard hat and the jacket on duty only: on a job or on the way to one, or in at the works. Off it they dress as anyone.
        const builder = !uniform && sim.builder[i] === 1 && (state === S.Build || sim.quarry[i] > 0
          || (work !== NONE && tile[c] === T.Floor && sim.city.rooms[sim.city.id[c]].building === sim.city.rooms[work].building))
        const worn = uniform ? uniform[0] : builder ? HI_VIS : trade === K.Office ? OFFICE_SHIRT[i % OFFICE_SHIRT.length] : trade === K.Shop ? SHOP_COLOUR[work % SHOP_COLOUR.length]
          : trade === K.Senior ? SCRUBS : trade === K.Restaurant ? WAITER_SHIRT : SHIRT[i * 7 % SHIRT.length]
        // A zombie put down is a zombie still: its body keeps the dead skin and the drab clothes it walked in.
        const undead = zombie || (body && sim.was[i] === A.Zombie)
        const shirt = burnt ? CHARCOAL : undead ? drab(worn, drabShirt) : worn
        const skin = burnt ? CHARCOAL : undead ? ZOMBIE_SKIN[i % ZOMBIE_SKIN.length] : SKIN[i % SKIN.length]
        // What is on the head, for the living who are up: the force's caps and helmets, a hard hat, a farm's straw, a shop's cap.
        const dressed = detail && !undead && !body && !burnt && !inmate && !lying
        let hat: Worn | undefined, hatTint: readonly number[] = WHITE
        if (dressed) {
          if (builder) { hat = helmet; hatTint = HARD_HAT }
          else if (uniform) { if (role !== A.Medic) { hat = role === A.Fire || role === A.Soldier ? helmet : cap; hatTint = uniform[2] } }
          else if (trade === K.Farm) hat = straw
          else if (trade === K.Shop) { hat = cap; hatTint = worn }
        }
        put(legL, i, PIVOT.legL, SIZE.leg, legs)
        put(legR, i, PIVOT.legR, SIZE.leg, other)
        put(torso, i, PIVOT.torso, SIZE.torso, 0)
        // The head turns on the neck apart from the body, and nods.
        const bodyC = c1, bodyS = s1
        if (look) { c1 = Math.cos(yaw[i] + look); s1 = Math.sin(yaw[i] + look) }
        put(head, i, PIVOT.head, SIZE.head, nod)
        if (detail) {
          const crownAt = nod ? [0, PIVOT.head[1] + SIZE.head[1] * Math.cos(nod), SIZE.head[1] * Math.sin(nod)] : PIVOT.hair
          put(hair, i, crownAt, SIZE.hair, nod)
          if (hat) don(hat, hatTint, crownAt, nod)
        }
        c1 = bodyC; s1 = bodyS
        const legwear = uniform ? uniform[1] : trade === K.Farm ? DENIM : trade === K.Senior ? SCRUBS : trade === K.Restaurant && !cooking ? WAITER_BLACK : TROUSERS[i * 3 % TROUSERS.length]
        const trousers = burnt ? CHARCOAL : undead ? drab(legwear, drabTrousers) : legwear
        paint(legL, i, trousers)
        paint(legR, i, trousers)
        paint(torso, i, shirt)
        paint(head, i, skin)
        if (!detail) continue

        // (A cook's white is the cap pulled over the hair; every other hat is a thing of its own, put on above.)
        paint(hair, i, burnt ? CHARCOAL : sim.act[i] === ACT.Cook && !zombie && !body ? WHITE : HAIR[(i >> 2) % HAIR.length])
        put(armL, i, PIVOT.armL, SIZE.arm, left)
        put(armR, i, PIVOT.armR, SIZE.arm, right)
        // Sleeves on the force, in an office and on a waiter, bare arms on the rest; a zombie's sleeves are torn away, its green arms held out.
        const sleeved = (uniform || builder || trade === K.Office || trade === K.Restaurant) && !burnt && !undead
        paint(armL, i, sleeved ? shirt : skin)
        paint(armR, i, sleeved ? shirt : skin)
        if (dressed) {
          if (uniform) {
            // Some of the police are in armour (those with the shotguns), the rest in collar and tie; a guard and a
            // soldier in armour too; the brigade in long coats with bands that catch the light; a medic in a long coat with the cross.
            if (role === A.Police && sim.gun[i] !== GUN.Shotgun) { don(collar, WHITE); don(tie, uniform[1]) }
            else if (role === A.Fire) { don(coat, shirt); don(bands, WHITE) }
            else if (role === A.Medic) { don(coat, shirt); don(cross, WHITE) }
            else don(vest, WHITE)
          }
          // A builder's jacket is the long coat in a colour to be seen in, with the bands that catch the light.
          else if (builder) { don(coat, shirt); don(bands, WHITE) }
          else if (trade === K.Office) { don(collar, WHITE); don(tie, TIE[(i >> 1) % TIE.length]) }
          else if (trade === K.Shop) { don(collar, WHITE); don(tag, WHITE) }
          else if (trade === K.Senior) don(tag, WHITE)
          else if (trade === K.Cafe) don(apron, CAFE_APRON)
          else if (trade === K.Restaurant) don(apron, cooking ? WHITE : WAITER_BLACK)
          else if (trade === K.Farm) don(bib, DENIM)
        }
        // Blood: down the front of a zombie (in its strain's colour) and of the dead, a wound on the bitten.
        if (zombie || (body && !burnt)) { put(mark, i, PIVOT.blood, SIZE.blood, 0); paint(mark, i, zombie ? strain : BLOOD) }
        else if (sim.infect[i] > 0 || sim.bleed[i] > 0) { put(mark, i, PIVOT.wound, SIZE.wound, 0); paint(mark, i, BLOOD) }
        else hide(mark, i)
        // What is carried: a rifle, a looter's sack, a firefighter's tank.
        // The broom is a model of its own too, held out in front and worked across the floor.
        // The hammer goes with the arm that swings it.
        if (hammering) put(mallet, i, PIVOT.armR, WHOLE, right)
        else hide(mallet, i)
        paint(mallet, i, WHITE)
        if (tool === ACT.Clean) put(broom, i, BROOM_AT, WHOLE, wield)
        else hide(broom, i)
        paint(broom, i, WHITE)
        // The rifle is a model of its own, at its own size: levelled to shoot, slung down otherwise.
        // A soldier's is a rifle; the police's and the armory's are pistols, short and dark, and shotguns, long with a wooden stock.
        if (armed) {
          const short = role !== A.Soldier && sim.gun[i] === GUN.Pistol
          put(gun, i, PIVOT.rifle, short ? PISTOL : WHOLE, shooting ? -HALF_PI : 0.5)
          paint(gun, i, role === A.Soldier ? WHITE : short ? PISTOL_TINT : SHOTGUN_TINT)
          hide(item, i)
          continue
        }
        hide(gun, i)
        if (sim.loot[i] > 0 && !zombie && !body) { put(item, i, PIVOT.pack, SIZE.pack, 0); paint(item, i, SACK) }
        else if (role === A.Fire && !zombie && !body) { put(item, i, PIVOT.pack, SIZE.pack, 0); paint(item, i, TANK) }
        else if (TOOL[tool]) { const [size, pivot, colour] = TOOL[tool]!; put(item, i, lift ? [pivot[0], pivot[1] + lift, pivot[2]] : pivot, size, wield); paint(item, i, colour) }
        else hide(item, i)
      }
      for (const p of coarse) { p.mesh.instanceMatrix.needsUpdate = true; p.mesh.instanceColor!.needsUpdate = true }
      if (detail) for (const p of fine) { p.mesh.instanceMatrix.needsUpdate = true; p.mesh.instanceColor!.needsUpdate = true }
      if (detail) for (const g of garb) { g.mesh.count = g.n; g.mesh.instanceMatrix.needsUpdate = true; g.mesh.instanceColor!.needsUpdate = true }

      // A pool of blood under every body.
      const pm = pools.instanceMatrix.array as Float32Array
      let count = 0
      for (const b of sim.bodies) {
        if (count === POOLS_MAX) break
        if (sim.kind[b] !== A.None || sim.body[sim.pos[b]] !== b + 1 || sim.cause[b] === CAUSE.Burned || tile[sim.pos[b]] === T.DoorOpen) continue
        const o = count++ * MATRIX
        // Turned and stretched by the cell, and a hair higher or lower so pools that overlap do not flicker.
        const mix = Math.imul(sim.pos[b] + 1, POOL_MIX) >>> 0
        const turn = (mix & 0xff) / 256 * Math.PI * 2, span = POOL_SIZE[1] - POOL_SIZE[0]
        const sx = POOL_SIZE[0] + (mix >>> 8 & 0xff) / 255 * span, sz = POOL_SIZE[0] + (mix >>> 16 & 0xff) / 255 * span
        pm.fill(0, o, o + MATRIX)
        pm[o] = Math.cos(turn) * sx; pm[o + 2] = -Math.sin(turn) * sx
        pm[o + 8] = Math.sin(turn) * sz; pm[o + 10] = Math.cos(turn) * sz
        pm[o + 5] = pm[o + 15] = 1
        pm[o + 12] = sim.pos[b] % W + 0.5
        pm[o + 13] = 0.02 + (mix >>> 24 & 7) * 0.002
        pm[o + 14] = Math.floor(sim.pos[b] / W) + 0.5
      }
      pools.count = count
      flashes.geometry.setDrawRange(0, lit)
      flashAt.needsUpdate = true
      flashLight.size = Math.min(FLASH_PX_MAX, FLASH_PX * zoom + 14)
      pools.instanceMatrix.needsUpdate = true
    },
  }
}
