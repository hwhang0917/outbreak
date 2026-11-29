// A game put away and taken up again. What is saved is the simulation as it stands: every
// array and count, the city with its damage, the news desk and where the random run has got
// to. A save is poured back into a game newly made from the same settings, so everything
// built from the city as it opened (the routes, the view) is there to receive it.

import type { City } from './city.ts'
import type { Desk } from './news.ts'
import type { Seeded } from './rng.ts'
import type { Sim } from './state.ts'

// ponytail: one number for the whole shape, bumped by hand when the simulation's state changes; a save of another version is dropped, not migrated.
export const SAVE_VERSION = 2
// Made again from the city, never saved: the routes do not change, and the generator is a function.
const REMADE = ['city', 'route', 'rng'] as const

export type Save = { version: number; sim: Record<string, unknown>; city: City; desk: Desk; rng: number }

// The arrays are handed over as they are, not copied: whoever stores the save copies it (IndexedDB does, as it is put).
export function snapshot(sim: Sim, desk: Desk): Save {
  const state = (sim.rng as Partial<Seeded>).state
  if (state === undefined) throw new Error('This game runs on a random generator that cannot be saved.')
  const rest: Record<string, unknown> = { ...sim }
  for (const key of REMADE) delete rest[key]
  return { version: SAVE_VERSION, sim: rest, city: sim.city, desk, rng: state }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !ArrayBuffer.isView(v) && !(v instanceof Set) && !(v instanceof Map)
type Numbers = { length: number; set(from: ArrayLike<number>): void }

// Into what is there, so whoever holds one of the game's arrays or rooms still holds the live one.
function pour(to: Record<string, unknown> | unknown[], from: Record<string, unknown> | unknown[]): void {
  const into = to as Record<string, unknown>
  for (const [key, value] of Object.entries(from)) {
    const old = into[key]
    if (ArrayBuffer.isView(value) && ArrayBuffer.isView(old) && (old as unknown as Numbers).length === (value as unknown as Numbers).length) (old as unknown as Numbers).set(value as unknown as ArrayLike<number>)
    else if (Array.isArray(value) && Array.isArray(old)) {
      // A list of things of the same length is the same things, changed; any other list is put in whole.
      if (value.length === old.length && isRecord(value[0])) pour(old, value)
      else { old.length = 0; for (const v of value) old.push(v) }
    } else if (isRecord(value) && isRecord(old)) pour(old, value)
    else into[key] = value
  }
}

// The saved game into one newly made from the same seed and settings. Every cell that is not as the new
// city has it is listed as changed, so the view redraws it the way it follows any change.
export function restore(sim: Sim, desk: Desk, save: Save): void {
  if (save.version !== SAVE_VERSION) throw new Error(`This save is of version ${save.version}, not ${SAVE_VERSION}.`)
  const { city } = sim
  if (save.city.seed !== city.seed || save.city.tile.length !== city.tile.length) throw new Error('This save is of another city.')
  const tile = city.tile.slice(), obj = city.obj.slice(), base = city.base.slice()
  pour(city as unknown as Record<string, unknown>, save.city as unknown as Record<string, unknown>)
  pour(sim as unknown as Record<string, unknown>, save.sim)
  pour(desk as unknown as Record<string, unknown>, save.desk as unknown as Record<string, unknown>)
  ;(sim.rng as Seeded).state = save.rng
  for (let c = 0; c < tile.length; c++) {
    if (tile[c] !== city.tile[c] || obj[c] !== city.obj[c] || base[c] !== city.base[c] || sim.charred[c] || sim.soil[c] || sim.broken[c] || sim.hp[c]) sim.changed.push(c)
  }
  sim.repaint = true
}
