// A seeded random generator: the same seed gives the same city (spec §1.2).

export type Rng = () => number

// mulberry32: the spec asks only that a seed reproduces its run.
// Where it has got to can be read and set, so a saved game picks its run up where it left off.
export type Seeded = Rng & { state: number }
export function seeded(seed: number): Seeded {
  let a = seed >>> 0
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return Object.defineProperty(next, 'state', { get: () => a, set: (to: number) => { a = to >>> 0 } }) as Seeded
}

// A number from 0 up to 1 fixed by (seed, slot, salt): who someone is, never stored (spec §2.4).
export function hash(seed: number, slot: number, salt: number): number {
  let t = Math.imul(seed ^ Math.imul(slot + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b), 0xc2b2ae35)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// A whole number from lo to hi, both included.
export function int(rng: Rng, [lo, hi]: readonly [number, number]): number {
  return lo + Math.floor(rng() * (hi - lo + 1))
}
