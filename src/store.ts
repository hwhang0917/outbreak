// What the page keeps in the browser between loads. A new game's settings go through a
// reload (the map's size is fixed as the simulation loads) and are used once, so a plain
// visit always opens on the New Game window. The options stay.

import { DEFAULT_SIZE, MAP_SIZES, type MapSize } from './sim/sizes.ts'

const START_KEY = 'outbreak.start'
const OPTIONS_KEY = 'outbreak.options'
const SMALL_KEY = 'outbreak.small'
// The game put away: a note of what it is, small enough to read before anything loads, and the game itself in a
// database of its own, since a big city's arrays are more than local storage will hold.
const KEPT_KEY = 'outbreak.kept'
const KEPT_DB = 'outbreak', KEPT_STORE = 'games', KEPT_SLOT = 'auto'

// `resume` asks for the game put away with these settings, not a new one.
export type Start = { seed: number; size: MapSize; people: number; police: number; resume?: boolean }
export type Kept = { start: Start; tick: number; alive: number }
export type Options = { labels: boolean; roofs: boolean; quality: 'low' | 'mid' | 'high' | 'ultra'; language: 'en' | 'ko' }
const DEFAULT_OPTIONS: Options = { labels: true, roofs: true, quality: 'high', language: 'en' }

// Storage may be shut to the page (private windows, blocked site data): then nothing is kept.
function read<V>(store: () => Storage, key: string): V | null {
  try { return JSON.parse(store().getItem(key) ?? 'null') as V | null } catch { return null }
}
function write(store: () => Storage, key: string, value: unknown): void {
  try { store().setItem(key, JSON.stringify(value)) } catch { /* not kept */ }
}

// The game asked for before this load, if any. `take` uses it up.
export function pendingStart(take: boolean): Start | null {
  const start = read<Start>(() => sessionStorage, START_KEY)
  if (take) try { sessionStorage.removeItem(START_KEY) } catch { /* nothing to remove */ }
  return start && start.size in MAP_SIZES ? start : null
}
export function requestStart(start: Start): void {
  write(() => sessionStorage, START_KEY, start)
  location.reload()
}

export const loadOptions = (): Options => ({ ...DEFAULT_OPTIONS, ...read<Partial<Options>>(() => localStorage, OPTIONS_KEY) })
export const saveOptions = (options: Options): void => write(() => localStorage, OPTIONS_KEY, options)

function games(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const opening = indexedDB.open(KEPT_DB, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore(KEPT_STORE)
    opening.onsuccess = () => done(opening.result)
    opening.onerror = () => fail(opening.error)
  })
}
async function slot<V>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<V>): Promise<V> {
  const db = await games()
  try {
    return await new Promise<V>((done, fail) => {
      const asking = use(db.transaction(KEPT_STORE, mode).objectStore(KEPT_STORE))
      asking.transaction!.oncomplete = () => done(asking.result)
      asking.transaction!.onerror = asking.transaction!.onabort = () => fail(asking.transaction!.error)
    })
  } finally { db.close() }
}
// One game is kept, the last one played. The note is written after the game, so a note always has a game behind it.
export async function keepGame(note: Kept, game: unknown): Promise<void> {
  await slot('readwrite', store => store.put(game, KEPT_SLOT))
  write(() => localStorage, KEPT_KEY, note)
}
export const keptGame = (): Promise<unknown> => slot('readonly', store => store.get(KEPT_SLOT))
export function keptNote(): Kept | null {
  const note = read<Kept>(() => localStorage, KEPT_KEY)
  return note && note.start && note.start.size in MAP_SIZES ? note : null
}
export function dropGame(): void {
  try { localStorage.removeItem(KEPT_KEY) } catch { /* nothing to remove */ }
  slot('readwrite', store => store.delete(KEPT_SLOT)).catch(() => { /* nothing to remove */ })
}
// Whether the player has been told the game is made for a PC and chose to go on: asked once, not at every load.
export const smallAllowed = (): boolean => read<boolean>(() => localStorage, SMALL_KEY) === true
export const allowSmall = (): void => write(() => localStorage, SMALL_KEY, true)
export { DEFAULT_SIZE }
