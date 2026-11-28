// The size of the map for this run. The simulation's sizes are constants, fixed as its
// modules load, so the page names the size (a key of MAP_SIZES, in a global) before it
// loads them. With nothing named, as under the tests, it is the spec's.

import { DEFAULT_SIZE, MAP_SIZES, SIZE_GLOBAL, type MapSize } from './sizes.ts'

const named = (globalThis as Record<string, unknown>)[SIZE_GLOBAL]
if (named !== undefined && !(typeof named === 'string' && named in MAP_SIZES)) throw new Error(`no map size called ${String(named)}`)
export const SIZE: MapSize = (named as MapSize | undefined) ?? DEFAULT_SIZE
export const MAP = MAP_SIZES[SIZE]
