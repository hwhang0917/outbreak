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
export const POLICE = 60
export const MAX_POLICE = 200
// Free slots kept for the zombies the player places.
export const SPARE = 2048

export const BUCKET = 8
export const BW = Math.ceil(W / BUCKET)
export const BH = Math.ceil(H / BUCKET)

// Sight in cells, by kind (A).
export const SIGHT = [12, 16, 14, 0, 12, 16] as const
// Ticks without a sight before a chase or an engagement is given up, by kind.
export const LOSE = [0, 60, 150, 0, 0, 60] as const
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
// A shot is kept this many ticks for the view to draw.
export const FLASH_TICKS = 6

export const A = { Civ: 0, Police: 1, Zombie: 2, None: 3, Medic: 4, Guard: 5, Soldier: 6 } as const
// The spec's states by its numbers; the ones not here yet come with their slices.
export const S = { Idle: 0, Going: 1, Flee: 2, Hide: 3, Wander: 4, Chase: 5, Patrol: 6, Engage: 7, Standby: 8, Respond: 9, Hold: 14 } as const
export const CAUSE = { None: 0, Shot: 1, ZombieStarved: 2 } as const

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
  // An officer's call: the building it came from, plus one.
  mark: Int32Array
  cause: Uint8Array

  // Per cell: how many stand on it, how many of them zombies, whether an officer holds a
  // line on it, and the pounding a door or a wall has taken.
  crowd: Uint16Array
  zed: Uint16Array
  line: Uint8Array
  hp: Uint16Array
  // Per room: its open doors, broken doors and holes. A room with none is seen neither into nor out of.
  ways: Uint16Array

  // Buckets of BUCKET by BUCKET cells, rebuilt each tick: bucket b lists its living from
  // bStart[b] and its zombies from bSplit[b] up to bStart[b + 1].
  bStart: Int32Array
  bSplit: Int32Array
  bList: Int32Array
  // Per bucket, ticks: alarmed until, the last call, cordoned until.
  alarm: Int32Array
  called: Int32Array
  cordon: Int32Array

  // Counted with the buckets.
  alive: number
  infected: number
  zombies: number
  police: number
  dead: number
  // The middle of all the zombies, for the swarm.
  midX: number
  midY: number

  rank: number
  locked: boolean
  ruin: boolean
  // Begun with the first bite or turn.
  outbreak: boolean
  // Open calls as cell, tick pairs, oldest first; shots as from, to, tick triples.
  calls: number[]
  flashes: number[]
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

  shops: number[]
  station: number[]
}

export const hourOf = (tick: number): number => tick % DAY_TICKS / TICKS_PER_HOUR
export const dayOf = (tick: number): number => Math.floor(tick / DAY_TICKS) + 1
export const isNight = (hour: number): boolean => hour >= NIGHT_HOME || hour < DAY_START
export const isOld = (age: number): boolean => age >= OLD_AGE[0]
export const bucketOf = (c: number): number => Math.floor(Math.floor(c / W) / BUCKET) * BW + Math.floor(c % W / BUCKET)
export const apart = (a: number, b: number): number => Math.abs(a % W - b % W) + Math.abs(Math.floor(a / W) - Math.floor(b / W))
export const inMap = (x: number, y: number): boolean => x >= 0 && x < W && y >= 0 && y < H

// 0 by day, 1 at dawn and dusk, 2 in the evening, 3 in the dead of night (spec §3).
export function lightLevel(hour: number): number {
  if (hour >= 7 && hour < 19) return 0
  if (hour >= 6 && hour < 21) return 1
  return hour >= 21 && hour < 23 ? 2 : 3
}
