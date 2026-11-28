// The page's first script. The map's size is fixed as the simulation's modules load, so
// the size of the game asked for is named before they are; then the game itself is loaded.

import { SIZE_GLOBAL } from './sim/sizes.ts'
import { pendingStart } from './store.ts'

const start = pendingStart(false)
if (start) (globalThis as Record<string, unknown>)[SIZE_GLOBAL] = start.size
await import('./game.ts')
