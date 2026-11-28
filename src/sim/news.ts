// The news desk (docs/spec.md §12.3): once an hour it tallies the hour's events and may
// issue one headline, the first that applies in the order below. It also keeps the hourly
// counts the report draws.

import { DANGER_NAME } from './police.ts'
import { CAUSE, EV, TICKS_PER_HOUR, type Sim } from './state.ts'

export const NEWS_EVERY = TICKS_PER_HOUR
export const FILLER_HOURS = 24
export const HARVEST_HOURS = 24
export const DRY_HOURS = 6
export const EMERGENCY_HOURS = 3
// The hour's counts that make a story.
export const WORTH = { shots: 10, loots: 20, arrests: 5, hungry: 100, armed: 10, civShots: 10, crooks: 5, broke: 20, hauls: 30, breaks: 3, frights: 20, dryPerShop: 10 } as const
export const FILLER = [
  'Council votes to repaint the benches', 'Mild and dry, say forecasters', 'Local eleven draw nil-nil again', 'Market stall wins prize for largest marrow',
  'Roadworks on the ring road to last "a little longer"', 'Library extends opening hours',
  'Bake sale raises record sum for the care home', 'Missing cat found asleep in the fire station', 'Park benches "more popular than ever", council says', 'College announces new evening classes', 'Farmers predict a bumper crop', 'Cafe queue named longest in the district', 'Street lamps to be repainted next spring', 'Local restaurant adds a third soup', 'Police remind residents to lock their doors', 'Quiet week expected, says everyone',
] as const

export type Sample = { tick: number; alive: number; bitten: number; zombies: number; dead: number }
export type Headline = { tick: number; text: string; line: string; values: (string | number)[] }
export type Desk = {
  // The tallies and tolls as of the last look, to tell what the hour brought.
  tally: Int32Array
  toll: Int32Array
  rank: number
  // Things told once.
  told: Set<string>
  // The hour of the last of each story that is rationed.
  last: Record<string, number>
  turn: number
  // `text` is the headline in English; its line and the figures that filled it are kept for another language.
  headlines: Headline[]
  samples: Sample[]
}

export function createDesk(sim: Sim): Desk {
  return { tally: sim.tally.slice(), toll: sim.toll.slice(), rank: sim.rank, told: new Set(), last: {}, turn: 0, headlines: [], samples: [] }
}

// One look, an hour after the last: the headline issued, or null.
export function look(desk: Desk, sim: Sim): string | null {
  const hour = Math.floor(sim.tick / NEWS_EVERY)
  const d = (ev: number): number => sim.tally[ev] - desk.tally[ev]
  const died = (cause: number): boolean => sim.toll[cause] > desk.toll[cause]
  const once = (key: string): boolean => !desk.told.has(key) && !!desk.told.add(key)
  const every = (key: string, hours: number): boolean => {
    if (hour - (desk.last[key] ?? -Infinity) < hours) return false
    desk.last[key] = hour
    return true
  }
  desk.samples.push({ tick: sim.tick, alive: sim.alive, bitten: sim.infected, zombies: sim.zombies, dead: sim.dead })

  const shelves = sim.shops.reduce((sum, r) => sum + sim.stock[r], 0)
  const overrun = sim.zombies > sim.alive || sim.ruin
  // The headline's line, with {0}, {1} where its figures go.
  let text: string | null = null, values: (string | number)[] = []
  // One of several ways to say the same thing, by the hour, so a story that recurs is not told in the same words.
  const pick = (...lines: string[]): string => lines[hour % lines.length]
  const set = (line: string, ...figures: (string | number)[]): string => { values = figures; return line }
  // The desk falls silent for good when the army is called.
  if (sim.army) text = once('quarantine') ? 'QUARANTINE' : null
  else if (sim.outbreak && sim.alive === 0) text = once('none') ? 'No survivors' : null
  else if (overrun) text = every('emergency', EMERGENCY_HOURS) ? 'EMERGENCY BROADCAST: stay indoors, bar your doors, help is not coming' : null
  else if (sim.rank !== desk.rank) text = sim.rank > desk.rank ? set('Danger rises: {0}', DANGER_NAME[sim.rank]) : set('Danger eases: {0}', DANGER_NAME[sim.rank])
  else if (d(EV.Breach)) text = pick('Horde breaks through a wall', 'Wall falls: the dead pour through')
  else if (d(EV.Break) >= WORTH.breaks) text = 'Prison break: inmates walk out as the guards fall'
  else if (d(EV.BreakIn)) text = 'Mob breaks into the police armory'
  else if (d(EV.Callup)) text = 'Police call up the men of the district: report to the station'
  else if (d(EV.CallupOver)) text = 'The call-up is over'
  else if (d(EV.Bitten) && once('bite')) text = 'First bite reported: victim "attacked by a stranger"'
  else if (d(EV.Turned) && once('turn')) text = 'The bitten are turning, doctors confirm'
  else if (died(CAUSE.Starved)) text = set('Starvation toll reaches {0}', sim.toll[CAUSE.Starved])
  else if (died(CAUSE.Murdered)) text = set('Murder in the street: toll now {0}', sim.toll[CAUSE.Murdered])
  else if (d(EV.Heist)) text = 'Rifle stolen from the police armory overnight'
  else if (died(CAUSE.Heart)) text = set('Heart attack toll reaches {0}', sim.toll[CAUSE.Heart])
  else if (died(CAUSE.Burned)) text = set('Fire claims a life: toll now {0}', sim.toll[CAUSE.Burned])
  else if (d(EV.Blaze)) text = pick('Fire breaks out; brigade called', 'Blaze reported: engines on their way', 'Smoke over the rooftops as fire takes hold')
  else if (d(EV.Arrested) >= WORTH.arrests) text = set('Police make {0} arrests in an hour', d(EV.Arrested))
  else if (d(EV.Loot) + d(EV.Looted) >= WORTH.loots) text = pick('Looting spreads across the city', 'Shops stripped as looters roam', 'Break-ins reported in every district')
  else if (d(EV.Shot) >= WORTH.shots) text = set('Police fire {0} shots in an hour', d(EV.Shot))
  else if (d(EV.Armed) + d(EV.Raided) >= WORTH.armed) text = pick('Residents take up rifles', 'Armed residents guard their doors')
  else if (d(EV.CivShot) >= WORTH.civShots) text = pick('Residents open fire in the streets', 'Gunfire between the houses as residents fight back')
  else if (d(EV.Hungry) >= WORTH.hungry) text = pick('Hunger: hundreds leave home for food', 'Empty fridges drive hundreds into the streets')
  else if (d(EV.Crook) >= WORTH.crooks) text = pick('Crime wave as the hungry turn to theft', 'Theft soars as food runs short')
  else if (d(EV.Witness) >= WORTH.frights) text = pick('Fright grips the city after a spate of crime', 'Residents afraid to walk the streets')
  else if (sim.outbreak && d(EV.Broke) >= WORTH.broke) text = pick('Purses empty: many cannot buy a meal', 'No money, no meal: residents go without')
  else if (shelves < WORTH.dryPerShop * sim.shops.length && every('dry', DRY_HOURS)) text = pick('Shop shelves bare across the city', 'Nothing left to buy: shops run dry')
  else if (d(EV.Cured)) text = pick('Bite victim recovers in hospital', 'Ward discharges a bite patient, cured')
  else if (d(EV.Revived)) text = pick('Medics revive a collapsed pensioner', 'Heart stopped, then started: medics save a life')
  else if (sim.outbreak && sim.zombies === 0 && sim.infected === 0 && once('last')) text = 'The last zombie has fallen'
  else if (d(EV.Haul) >= WORTH.hauls && every('harvest', HARVEST_HOURS)) text = pick('Good harvest reaches the shops', 'Farm carts fill the shop shelves', 'Fresh produce arrives from the fields')
  else if (!sim.outbreak && every('filler', FILLER_HOURS)) text = FILLER[desk.turn++ % FILLER.length]

  desk.tally.set(sim.tally)
  desk.toll.set(sim.toll)
  desk.rank = sim.rank
  if (!text) return null
  const filled = text.replace(/\{(\d)\}/g, (_, k) => String(values[Number(k)]))
  desk.headlines.push({ tick: sim.tick, text: filled, line: text, values })
  return filled
}
