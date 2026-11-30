// What the simulation keeps (docs/spec.md §4): numbers by slot, by room and by cell,
// and the constants and codes every part of it shares. No behaviour in here.

import { H, W, type City } from './city.ts'
import type { Rng } from './rng.ts'
import type { Route } from './route.ts'

export const TICK_HZ = 30
export const DAY_TICKS = 3600
export const TICKS_PER_HOUR = 150
export const START_HOUR = 6.5
export const NIGHT_HOME = 21
export const DAY_START = 6
export const POLL = 30
export const SCAN = 4
export const IDLE_SHUFFLE = 60
export const DISPATCH_EVERY = 10

export const OLD_AGE = [66, 88] as const
export const FORCE_AGE = [24, 55] as const
// Not in the spec: health. The living have HEALTH of it and a zombie ZOMBIE_HEALTH, and what is kept is the harm done
// to each, so a new slot is whole without being told so. A wound bleeds: every BLEED_EVERY ticks it costs what it is
// bleeding at, and bleeds one less, till it has closed.
export const HEALTH = 100
export const ZOMBIE_HEALTH = 200
export const BLEED_EVERY = 30
export const POLICE = 60
export const MAX_POLICE = 200
export const MEDICS = 30
export const MAX_MEDICS = 100
export const GUARDS = 8
export const FIREFIGHTERS = 20
export const MAX_FIREFIGHTERS = 100
// Free slots kept for the zombies the player places.
export const SPARE = 2048

export const BUCKET = 8
export const BW = Math.ceil(W / BUCKET)
export const BH = Math.ceil(H / BUCKET)

// Sight in cells, by kind (A).
export const SIGHT = [12, 16, 14, 0, 12, 16, 16, 12] as const
// Ticks without a sight before a chase or an engagement is given up, by kind.
export const LOSE = [0, 60, 150, 0, 0, 60, 60, 0] as const
export const AWARE_TICKS = 300
export const ALARM_TICKS = 60
export const BLOCKED_RANDOM = 3
export const BLOCKED_REPLAN = 30
export const BITE_SLOW_MAX = 4
export const OLD_EVERY = 2
export const ZOMBIE_FOOD = 3600
export const DOOR_HP = 90
export const WALL_HP = 900
export const SCARE_MAX = 255
export const SCARE_HOME = 128
export const SCARE_FADE = 3
export const RANK_STATION_EMPTIES = 2
export const RANK_LINES = 3
export const RANK_LOCKDOWN = 4
export const RANK_OVERRUN = 5
export const FEAR_UNIT = 0.004
export const FEAR_HALF = 1800
export const MAX_EVENTS = 1024
// A hold with no end set yet: someone on the way to a trip, till they get there.
export const NEVER = 0x7fffffff
// The belly, in ticks of food: full is three days, and under two one is hungry.
export const FOOD_FULL = 10800
export const HUNGRY = 7200
export const STARVING = 3600
export const WITNESS_R = 6
// Not in the spec, asked for since: people tire a tick a tick awake and rest it off asleep,
// faster in a bed than on the floor. From TIRED (sixteen hours awake) they walk and run a step slower.
export const TIRED = 2400
export const TIRED_MAX = 4800
export const REST_BED = 3
export const REST_FLOOR = 2
// A shot is kept this many ticks for the view to draw.
export const FLASH_TICKS = 6

export const A = { Civ: 0, Police: 1, Zombie: 2, None: 3, Medic: 4, Guard: 5, Soldier: 6, Fire: 7 } as const
// The spec's states by its numbers; the ones not here yet come with their slices.
export const S = {
  Idle: 0, Going: 1, Flee: 2, Hide: 3, Wander: 4, Chase: 5, Patrol: 6, Engage: 7, Standby: 8, Respond: 9, Collect: 10, Carry: 11,
  Carried: 12, Quarantine: 13, Hold: 14, Jailed: 15, Muster: 16, Raid: 17, Down: 18, Restrained: 19, Frenzy: 20, Douse: 21,
  Build: 22,
  // Not in the spec: one of the services off duty at their lodging, and one lying down between calls on a night shift.
  Off: 23, Rest: 24,
  // And one of them on the way to the canteen for a meal.
  Mess: 25,
} as const
export const CAUSE = { None: 0, Shot: 1, ZombieStarved: 2, Sedated: 3, Starved: 4, Heart: 5, Murdered: 6, Eaten: 7, Burned: 8, Executed: 9, Gunned: 10 } as const
// What one is out for, till one gets there.
// What one's hands are busy with, for the view to show: tending a crop, a shop's chores, a phone held up at a scene.
// Not in the spec: the weapons of the police and of their armory. Soldiers carry rifles of their own.
export const GUN = { Pistol: 0, Shotgun: 1 } as const
// The share of the force's and of the armory's weapons that are shotguns, and what a shotgun is: its reach and
// its wait against a pistol's, and how many more zombies standing by its mark go down with it.
export const SHOTGUN_SHARE = 0.25
export const SHOTGUN_RANGE = 0.6
export const SHOTGUN_COOL = 1.8
export const SHOTGUN_SPREAD = 2
// Not in the spec: the prison opens with inmates in it. One to every so many residents and never fewer than the least;
// how many in a hundred are petty and petty-or-serious; the days each has left; and the odds a poll, once the police
// are drawing lines in an outbreak, that one tries the gate: the worse the inmate the likelier.
export const INMATES_PER = 400
export const INMATES_MIN = 3
export const MENACE_SHARE = [0.5, 0.85] as const
export const MENACE_DAYS = [0, 5, 15, 40] as const
export const MENACE_BREAK = [0, 0.002, 0.008, 0.02] as const
export const ACT = { None: 0, Seed: 1, Water: 2, Harvest: 3, Restock: 4, Clean: 5, Watch: 6, Cook: 7, Serve: 8, Dine: 9, Copy: 10, Vend: 11, Smash: 12, Dirt: 13, Plow: 14 } as const
// What a burnt cell of a farm's field is on its way back to being soil: black, then spread with new earth, then ploughed.
export const SOIL = { Good: 0, Burnt: 1, Dirt: 2, Plowed: 3 } as const
// A crop's stages: bare soil, seeded, sprouting, grown, ripe.
export const CROP_RIPE = 4
export const TRIP = { None: 0, Browse: 1, Stroll: 2, Food: 3, Deliver: 4, Gawk: 5, Coffee: 6, Dine: 7 } as const
// The spec's events, in its order; FEAR_W is indexed by them and must grow with them.
export const EV = {
  Scared: 0, Bitten: 1, Turned: 2, Cured: 3, Gawk: 4, Shop: 5, Called: 6, Shot: 7, Line: 8, Pickup: 9, Arrived: 10, Mood: 11,
  Breach: 12, Hungry: 13, Loot: 14, Looted: 15, Starving: 16, Arrested: 17, Callup: 18, Armed: 19, CallupOver: 20, BreakIn: 21,
  Raided: 22, RaidEmpty: 23, CivShot: 24, Paid: 25, Broke: 26, Crook: 27, Haul: 28, Break: 29, Witness: 30, Collapse: 31,
  Revived: 32, Lost: 33, Heist: 34, Murder: 35, Scavenged: 36, Dispatch: 37, Rescue: 38, Fired: 39, Executed: 40, Sterile: 41,
  ArmyLost: 42, Fire: 43, Burning: 44, Doused: 45, Blaze: 46, Rebuilt: 47, FireCall: 48,
} as const
export const FEAR_W = [
  0.5, 2, 3, -2, 0, 0, 1, 1, 0.5, 0.5, 0, 0, 3, 0, 0, 0, 1, 0, 1, 0, 0.5, 3, 0, 0.5, 1, 0, 0, 0, 0, 1, 0.5, 0.5, -1, 0.5, 1, 2, 0.5,
  1, -1, 3, 2, -3, 3, 1, 0.5, -0.5, 2, -0.5, 0.5,
] as const

export type Sim = {
  city: City
  route: Route
  rng: Rng
  tick: number
  // Slots in use; the arrays are longer by the spare.
  n: number
  // The people and the force as the city opened.
  start: number

  kind: Uint8Array
  // What a zombie or a body was before.
  was: Uint8Array
  pos: Int32Array
  target: Int32Array
  // Rooms; work is NONE for those without a job. An officer's home is a station room.
  home: Int32Array
  work: Int32Array
  state: Uint8Array
  // Polls wait for this tick: a stay somewhere, a line's end, or NEVER on the way to a trip.
  until: Int32Array
  // For one of the services: the home they live at off duty, or NONE.
  lodge: Int32Array
  // The ticks to stay at the end of the trip under way.
  stay: Uint16Array
  age: Uint8Array
  // Ticks into the day.
  wake: Uint16Array
  back: Uint16Array
  // The tick of the last sight of a zombie (or of prey), and the cell it was on.
  seen: Int32Array
  zpos: Int32Array
  // Countdowns: awareness, the infection (0 is clean), the next bite or shot.
  aware: Uint16Array
  infect: Uint16Array
  cool: Uint8Array
  bites: Uint8Array
  // Ticks blocked, and a zombie's last sidestep as a cell offset, so the next step does not undo it.
  stuck: Uint8Array
  side: Int16Array
  // A zombie's clock: ticks till it starves.
  food: Int32Array
  fright: Uint8Array
  // Ticks' worth of tiredness, rested off asleep.
  tired: Uint16Array
  // For a civilian `food` is the belly. Coins, the day last paid, and the trip under way (TRIP).
  money: Int32Array
  paid: Int16Array
  trip: Uint8Array
  act: Uint8Array
  // Ticks of coffee left in the cup in hand (0 is no cup).
  cup: Uint16Array
  // Meals carried: a farmer's harvest for a shop, or a looter's bag (which marks a criminal).
  haul: Uint16Array
  loot: Uint16Array
  // The charge (1 a shop looted, 2 a home, 3 the armory, 4 a murder) and the convictions.
  crime: Uint8Array
  record: Uint8Array
  // How dangerous an inmate the prison began with is: 0 not one of them, then petty, serious, dangerous.
  menace: Uint8Array
  // 0 honest, 1 turned by hunger, 2 born a criminal.
  crook: Uint8Array
  // The room one shops for, paying from its till: a nurse's errand. NONE for one's own.
  errand: Int32Array
  // 0 none, 1 a call-up rifle, 2 one taken in a break-in, 3 one off a body (and on a body: one lies there).
  armed: Uint8Array
  // Which weapon that is (GUN): a pistol, or a shotgun that is short of reach, slow to work and hits what stands beside its mark.
  gun: Uint8Array
  // Whom one carries and whom one is after, each a slot plus one.
  carry: Int32Array
  quarry: Int32Array
  // A ward patient's chance of recovery, fixed as they are admitted.
  cure: Float32Array
  // Ticks left alight; burnt and waiting for a medic; and whether an office worker is a builder.
  burn: Uint8Array
  hurt: Uint8Array
  // Till when each keeps back from a fire that is across their way, and does not try it again.
  trapped: Int32Array
  // The harm done to each, and how hard each is bleeding.
  harm: Uint16Array
  bleed: Uint8Array
  builder: Uint8Array
  // A soldier's squad, plus one; and what a resident makes of the army: 1 has run to it, 2 runs from it.
  squad: Uint8Array
  dread: Uint8Array
  // An officer's call: the building it came from, plus one. A zombie's: the cell it is biting at or pounding.
  mark: Int32Array
  cause: Uint8Array

  // Per cell: how many stand on it, how many of them zombies, whether an officer holds a
  // line on it, and the pounding a door or a wall has taken.
  crowd: Uint16Array
  zed: Uint16Array
  line: Uint8Array
  hp: Uint16Array
  // The crop on a field cell (0 bare to CROP_RIPE), and the cells of the farms that bear one.
  crop: Uint8Array
  fields: Int32Array
  // Fire: the fuel a burning cell has left (0 is cold), floors burnt out, and firefighters standing on the cell.
  fire: Uint8Array
  charred: Uint8Array
  // Per cell of a farm's field: how far a burnt one has been brought back (SOIL).
  soil: Uint8Array
  // What the debris on a cell was before it was broken (an O), for a builder to put back.
  broken: Uint8Array
  hose: Uint8Array
  // The body lying on the cell, a slot plus one, and the ground's colour before any stain.
  body: Int32Array
  ground: Uint32Array
  // Per room: its open doors, broken doors and holes. A room with none is seen neither into nor out of.
  ways: Uint16Array
  // Meals (a home's fridge, a shop's shelves), the household counted at the start, and coins in the till.
  stock: Int32Array
  heads: Uint16Array
  till: Int32Array
  // The tick a cook last stood at a kitchen's stove.
  tended: Int32Array
  // Burning floor cells in the room.
  roomFire: Uint16Array

  // Buckets of BUCKET by BUCKET cells, rebuilt each tick: bucket b lists its living from
  // bStart[b] and its zombies from bSplit[b] up to bStart[b + 1].
  bStart: Int32Array
  bSplit: Int32Array
  bList: Int32Array
  // Running totals over the buckets, for counting any block of them at once: entry y * (BW + 1) + x holds how many
  // of the living (of zombies) the buckets left of column x and above row y list. A search of an empty block stops there.
  bLive: Int32Array
  bDead: Int32Array
  // Per bucket, ticks: alarmed until, the last call, cordoned until.
  alarm: Int32Array
  called: Int32Array
  cordon: Int32Array
  // Per bucket: burning cells in it, and the tick of the last call to the brigade from it.
  bFire: Uint16Array
  fireCalled: Int32Array

  // Counted with the buckets.
  alive: number
  infected: number
  zombies: number
  police: number
  medics: number
  guards: number
  firefighters: number
  soldiers: number
  dead: number
  // The dead by cause (CAUSE), and how often each event has happened (EV).
  toll: Int32Array
  tally: Int32Array
  // Public fear, 0 to 1.
  fear: number
  // Events not yet read, as event, slot pairs.
  events: number[]
  // The middle of all the zombies, for the swarm.
  midX: number
  midY: number

  // Whether it is night, as of this tick.
  night: boolean
  rank: number
  locked: boolean
  ruin: boolean
  // Begun with the first bite or turn.
  outbreak: boolean
  // Open calls as cell, tick pairs, oldest first; shots as from, to, tick triples.
  calls: number[]
  flashes: number[]
  // The burning cells; the brigade's alarms as cell, tick pairs; damage to mend, as cells; sprays as from, to, tick.
  blaze: number[]
  alarms: number[]
  damage: number[]
  sprays: number[]
  // Cells whose tile changed since the view last looked, and whether a base colour did.
  changed: number[]
  repaint: boolean

  // The strains, for every zombie at once.
  runner: boolean
  instant: boolean
  swarm: boolean
  // The swarm's mind: the last prey any of it saw and when, and the heading it roams to.
  hivePrey: number
  hiveSeen: number
  heading: number
  headingAt: number

  // The collapsed waiting for a medic, the zombies strapped to ward beds, the bodies, and slots freed for reuse.
  downs: number[]
  restrained: number[]
  bodies: number[]
  free: number[]
  // The armory: the rack's cell, the weapons on it, whether the call-up is on, and the guards the prison opened with.
  rack: number
  // Not in the spec: the city's own purse. Wages, pensions and the dole are paid out of it; the shops' takings, rents
  // and the estates of the dead come back to it. Coins are neither made nor lost.
  treasury: number
  arms: number
  // How many of the weapons on the rack are shotguns; the rest are pistols.
  shotguns: number
  callup: boolean
  guards0: number
  police0: number
  breakOut: boolean

  // The army: 0 not called, 1 called, 2 in, 3 the zone sterilised, 4 lost. `trust` holds till a soldier shoots a person.
  army: number
  trust: boolean
  // The vehicles, CONVOY_N numbers each: kind (0 truck, 1 chopper), from, to, set out, lands, squad, landed.
  convoy: number[]
  // Per squad: the tick its grace ends. Per room: the tick till which a squad has claimed it for its sweep.
  grace: Int32Array
  swept: Int32Array

  shops: number[]
  parks: number[]
  // The café rooms; the restaurants' kitchens and dining rooms; and per building its kitchen, or NONE.
  cafes: number[]
  kitchens: number[]
  dining: number[]
  kitchen: Int32Array
  station: number[]
  // The hospital's ward rooms.
  hospital: number[]
  prison: number[]
  firehouse: number[]
}

export const hourOf = (tick: number): number => tick % DAY_TICKS / TICKS_PER_HOUR
export const dayOf = (tick: number): number => Math.floor(tick / DAY_TICKS) + 1
export const isNight = (hour: number): boolean => hour >= NIGHT_HOME || hour < DAY_START
export const isOld = (age: number): boolean => age >= OLD_AGE[0]
export const healthOf = (sim: Sim, i: number): number => (sim.kind[i] === A.Zombie ? ZOMBIE_HEALTH : HEALTH) - sim.harm[i]
export const bucketOf = (c: number): number => Math.floor(Math.floor(c / W) / BUCKET) * BW + Math.floor(c % W / BUCKET)
export const apart = (a: number, b: number): number => Math.abs(a % W - b % W) + Math.abs(Math.floor(a / W) - Math.floor(b / W))
export const inMap = (x: number, y: number): boolean => x >= 0 && x < W && y >= 0 && y < H

// 0 by day, 1 at dawn and dusk, 2 in the evening, 3 in the dead of night (spec §3).
export function lightLevel(hour: number): number {
  if (hour >= 7 && hour < 19) return 0
  if (hour >= 6 && hour < 21) return 1
  return hour >= 21 && hour < 23 ? 2 : 3
}
