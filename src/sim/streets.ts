// The streets' names (not in the spec). A street is one of the city's stretches of road, and its name, like a
// person's, is drawn from the seed and never stored: a word off the list, and by the way it runs a Street (east to
// west) or an Avenue (north to south). With more streets than words the list goes round again as New and then Old.

import { T, isLane, type City, type Rect } from './city.ts'
import { hash } from './rng.ts'

const STREET_SALT = 41
export const STREET_WORDS = [
  'Oak', 'Elm', 'Maple', 'Pine', 'Cedar', 'Birch', 'Willow', 'Cherry', 'River', 'Hill', 'Lake', 'Mill', 'Church', 'Market',
  'Bridge', 'Garden', 'Spring', 'Meadow', 'Orchard', 'Harbour', 'King', 'Queen', 'School', 'Chapel', 'Forge', 'Canal',
  'Quarry', 'Abbey', 'Sunset', 'Sunrise', 'Stone', 'Clay', 'Amber', 'Silver', 'Copper', 'Iron', 'Fox', 'Heron', 'Lark',
  'Swan', 'Crane', 'Otter', 'Rose', 'Ivy', 'Hazel', 'Linden', 'Ferry', 'Tanner',
  'Mulberry', 'Poplar', 'Aspen', 'Juniper', 'Holly', 'Laurel', 'Chestnut', 'Walnut', 'Granite', 'Marble', 'Falcon',
  'Robin', 'Badger', 'Beacon', 'Windmill', 'Lantern', 'Brook', 'Valley', 'Ridge', 'Harvest', 'Baker', 'Weaver',
  'Cooper', 'Miller', 'Potter', 'Mason', 'Fisher', 'Shepherd', 'Glass', 'Lime', 'Plum', 'Pear', 'Apple',
] as const
export const STREET_ROUNDS = ['', 'New ', 'Old '] as const
export const STREET_WAYS = ['Street', 'Avenue'] as const

const named = new WeakMap<City, string[]>()

// Every street's name, by its place in the city's list of them.
export function streetNames(city: City): string[] {
  let names = named.get(city)
  if (names) return names
  // The words in an order of the seed's, dealt out to the streets in turn: no two alike till the list has gone round.
  const words = STREET_WORDS.map((word, k) => [hash(city.seed, k, STREET_SALT), word] as const).sort((a, b) => a[0] - b[0]).map(([, word]) => word)
  const all = city.segs.map((seg, k) => {
    const round = STREET_ROUNDS[Math.floor(k / words.length) % STREET_ROUNDS.length]
    return `${round}${words[k % words.length]} ${STREET_WAYS[seg.w >= seg.h ? 0 : 1]}`
  })
  // A cottage's lane has no name of its own: it is of the street it leaves (the stretch of road it touches).
  const touch = (a: Rect, b: Rect): boolean => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h
  names = city.segs.map((seg, k) => {
    if (!isLane(seg)) return all[k]
    const main = city.segs.findIndex(other => !isLane(other) && touch(seg, other))
    return main < 0 ? all[k] : all[main]
  })
  named.set(city, names)
  return names
}

// The street a cell of road is on, or null off the road.
export const streetAt = (city: City, c: number): string | null => city.tile[c] === T.Street ? streetNames(city)[city.id[c]] ?? null : null
