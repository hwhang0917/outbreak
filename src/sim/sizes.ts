// The map sizes a game can be played on, in cells. "large" is the spec's 480 by 270.
// Plain data, with nothing read from anywhere: the page's first script imports it to
// name the choices before the simulation is loaded.

export const MAP_SIZES = { small: [240, 135], medium: [360, 202], large: [480, 270], xlarge: [640, 360], huge: [800, 450] } as const
export type MapSize = keyof typeof MAP_SIZES
export const DEFAULT_SIZE: MapSize = 'large'
// Where the page leaves the chosen size for the simulation to find as it loads.
export const SIZE_GLOBAL = '__outbreakMapSize'
