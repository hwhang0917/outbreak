// What the page keeps in the browser between loads. A new game's settings go through a
// reload (the map's size is fixed as the simulation loads) and are used once, so a plain
// visit always opens on the New Game window. The options stay.

import { DEFAULT_SIZE, MAP_SIZES, type MapSize } from './sim/sizes.ts'

const START_KEY = 'outbreak.start'
const OPTIONS_KEY = 'outbreak.options'

export type Start = { seed: number; size: MapSize; people: number; police: number }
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
export { DEFAULT_SIZE }
