// Daily bread (docs/spec.md §7.3–7.6, §7.10): the belly and the fridge, the shops and
// the money, the crime that hunger and a few born to it bring, and the fright of seeing it.

import { K, NONE, O, T, W } from './city.ts'
import { hash, int } from './rng.ts'
import { find, nearest, ray } from './sense.ts'
import { die, emit, go, spot } from './sim.ts'
import {
  A, BH, BUCKET, BW, CAUSE, EV, FOOD_FULL, HUNGRY, NEVER, S, SCAN, SCARE_HOME, SCARE_MAX, STARVING, TRIP, WITNESS_R, apart, dayOf,
  hourOf, isOld, type Sim,
} from './state.ts'
import { call } from './police.ts'

export const FRIDGE_START = 4
export const SHOP_STOCK = 200
export const SHOP_CAP = 2000
export const MEAL_PRICE = 3
// A day's wage by the kind of workplace (K); the force is outside the economy.
export const WAGE = [0, 12, 10, 10, 0, 0, 5, 10, 0, 0] as const
export const PENSION = 4
export const DOLE = 3
export const START_MONEY = [10, 40] as const
export const FARM_YIELD = 40
export const MEALS_A_HEAD = 2
export const CROOK_P = 0.1
export const BORN_CROOK_P = 0.003
export const BORN_CROOK_SALT = 7
export const JOB_P = 0.01
export const MURDER_P = 0.1
export const MURDER_EVERY = 30
export const CRIME_HEIST = 3
export const CRIME_MURDER = 4
export const FORAGE_STAY = 1200
export const SHOP_HOURS = [9, 16] as const
export const CIV_RANGE = 6
export const CIV_SHOT_COOL = 90
export const SCARE_LOOTING = 64
export const SCARE_BURGLED = 128
export const SCARE_SHOOTING = 160
export const RAID_R = 90

export const shopHours = (hour: number): boolean => hour >= SHOP_HOURS[0] && hour < SHOP_HOURS[1]
const inCare = (sim: Sim, i: number): boolean => sim.city.rooms[sim.home[i]].kind === K.Senior

// Spec §7.3 and §7.4 as the city opens: fridges and shelves stocked, purses filled,
// bellies somewhere between full and hungry, and the few born criminals marked.
export function provision(sim: Sim): void {
  const { rooms } = sim.city
  for (let i = 0; i < sim.n; i++) {
    if (sim.kind[i] !== A.Civ) continue
    sim.heads[sim.home[i]]++
    sim.food[i] = int(sim.rng, [HUNGRY, FOOD_FULL])
    if (inCare(sim, i)) continue
    sim.money[i] = int(sim.rng, START_MONEY)
    if (!isOld(sim.age[i]) && hash(sim.city.seed, i, BORN_CROOK_SALT) < BORN_CROOK_P) sim.crook[i] = 2
  }
  rooms.forEach((room, r) => {
    sim.stock[r] = room.kind === K.Shop ? SHOP_STOCK : sim.heads[r] * FRIDGE_START
  })
}

// A shop is staffed while its keeper stands at a counter (visitors keep to the bare floor).
export function staffed(sim: Sim, r: number): boolean {
  const room = sim.city.rooms[r]
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
    if (sim.city.obj[y * W + x] === O.Counter && sim.crowd[y * W + x] > 0) return true
  }
  return false
}

// A crime frightens those within WITNESS_R, walls or no: it is heard as well as seen.
export function scare(sim: Sim, c: number, fright: number): void {
  const bx = Math.floor(c % W / BUCKET), by = Math.floor(Math.floor(c / W) / BUCKET)
  for (let y = Math.max(0, by - 1); y <= Math.min(BH - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(BW - 1, bx + 1); x++) {
    for (let k = sim.bStart[y * BW + x]; k < sim.bSplit[y * BW + x]; k++) {
      const j = sim.bList[k]
      if (sim.kind[j] !== A.Civ || apart(sim.pos[j], c) > WITNESS_R) continue
      const before = sim.fright[j]
      sim.fright[j] = Math.min(SCARE_MAX, before + fright)
      if (before <= SCARE_HOME && sim.fright[j] > SCARE_HOME) emit(sim, EV.Witness, j)
    }
  }
}

// Off for food: the nearest stocked shop; with every shelf bare, the nearest stocked
// home that is not one's own. False when there is nowhere to go.
export function forage(sim: Sim, i: number, shopsOnly = false): boolean {
  const { rooms } = sim.city
  const c = sim.pos[i]
  let best = NONE, least = Infinity
  const consider = (r: number): void => {
    if (sim.stock[r] <= 0 || r === sim.home[i]) return
    const far = Math.abs(rooms[r].x - c % W) + Math.abs(rooms[r].y - Math.floor(c / W))
    if (far < least) { least = far; best = r }
  }
  // Not in the spec: one who means to pay goes to a shop with its keeper in, if there is
  // one; a shop nobody works in would otherwise send the honest home hungry for ever.
  const paying = !sim.crook[i] && !sim.ruin
  if (paying) for (const r of sim.shops) if (staffed(sim, r)) consider(r)
  if (best === NONE) for (const r of sim.shops) consider(r)
  if (best === NONE && !shopsOnly) for (let r = 0; r < rooms.length; r++) if (rooms[r].kind === K.Home) consider(r)
  if (best === NONE) return false
  sim.trip[i] = TRIP.Food
  // Given up and tried again when this runs out.
  sim.until[i] = sim.tick + FORAGE_STAY
  go(sim, i, spot(sim, best, O.None))
  return true
}

// At the shop, or in the home one has broken into (spec §7.3, `take`): bought at a staffed
// shop by the honest, looted otherwise, two meals a head of the household.
export function take(sim: Sim, i: number, r: number): void {
  const { rooms } = sim.city
  const errand = sim.errand[i]
  sim.errand[i] = NONE
  const dest = errand === NONE ? sim.home[i] : errand
  const shop = rooms[r].kind === K.Shop
  const wanted = Math.min(sim.stock[r], MEALS_A_HEAD * Math.max(1, sim.heads[dest]))
  if (wanted <= 0) return
  const open = shop && staffed(sim, r)
  // (On an errand even a crook pays: the coins are the care home's.)
  if (open && !sim.ruin && (!sim.crook[i] || errand !== NONE)) {
    // Someone of the household got here first: nothing to buy.
    if (sim.stock[dest] >= sim.heads[dest] && sim.food[i] >= HUNGRY) return
    const purse = errand === NONE ? sim.money[i] : sim.till[errand]
    const meals = Math.min(wanted, Math.floor(purse / MEAL_PRICE))
    if (meals <= 0) { emit(sim, EV.Broke, i); return }
    if (errand === NONE) sim.money[i] -= meals * MEAL_PRICE
    else sim.till[errand] -= meals * MEAL_PRICE
    sim.till[r] += meals * MEAL_PRICE
    sim.stock[r] -= meals
    sim.stock[dest] += meals
    sim.food[i] = FOOD_FULL
    emit(sim, EV.Shop, i)
    return
  }
  // A shut shop is left alone by the honest till they are starving.
  if (shop && !sim.crook[i] && !sim.ruin && sim.food[i] >= STARVING) return
  sim.stock[r] -= wanted
  sim.loot[i] += wanted
  sim.crime[i] = Math.max(sim.crime[i], shop ? 1 : 2)
  emit(sim, EV.Loot, i)
  scare(sim, sim.pos[i], shop ? SCARE_LOOTING : SCARE_BURGLED)
  if (shop) return
  // The household is told, wherever they are: a fright each, and a call to the police.
  let told = false
  for (let j = 0; j < sim.n; j++) {
    if (sim.kind[j] !== A.Civ || sim.home[j] !== r) continue
    sim.fright[j] = Math.min(SCARE_MAX, sim.fright[j] + SCARE_BURGLED)
    if (!told) { emit(sim, EV.Looted, j); told = true }
  }
  if (told && !sim.ruin) call(sim, sim.pos[i])
}

function eat(sim: Sim, i: number): void {
  sim.stock[sim.home[i]]--
  sim.food[i] = FOOD_FULL
}

// The pay a day brings to those without a job: a pension to the old, the dole to the rest.
export function dawnPay(sim: Sim, i: number): void {
  sim.paid[i] = dayOf(sim.tick)
  const amount = isOld(sim.age[i]) ? PENSION : DOLE
  if (inCare(sim, i)) sim.till[sim.home[i]] += amount
  else sim.money[i] += amount
  emit(sim, EV.Paid, i)
}

// Home, bag down: the loot goes in the fridge and the charge with it, unless one was born to it.
export function unload(sim: Sim, i: number): void {
  sim.stock[sim.home[i]] += sim.loot[i]
  sim.loot[i] = 0
  if (sim.crook[i] !== 2) sim.crime[i] = 0
}

// Arrived at work: the day's wage, once; and for a farm hand the day's harvest to carry off later.
export function clockIn(sim: Sim, i: number): void {
  const day = dayOf(sim.tick), kind = sim.city.rooms[sim.work[i]].kind
  if (sim.paid[i] === day || sim.ruin) return
  sim.paid[i] = day
  sim.money[i] += WAGE[kind]
  emit(sim, EV.Arrived, i)
  if (kind === K.Farm) sim.haul[i] = FARM_YIELD
}

// The shop for the harvest: the nearest under half full, else the emptiest anywhere.
export function deliver(sim: Sim, i: number): boolean {
  const { rooms } = sim.city
  const c = sim.pos[i]
  let near = NONE, least = Infinity, emptiest = NONE
  for (const r of sim.shops) {
    if (emptiest === NONE || sim.stock[r] < sim.stock[emptiest]) emptiest = r
    const far = Math.abs(rooms[r].x - c % W) + Math.abs(rooms[r].y - Math.floor(c / W))
    if (sim.stock[r] < SHOP_CAP / 2 && far < least) { least = far; near = r }
  }
  const shop = near === NONE ? emptiest : near
  if (shop === NONE) { sim.haul[i] = 0; return false }
  // The shop is chosen once and kept: no poll changes it on the way.
  sim.trip[i] = TRIP.Deliver
  sim.until[i] = NEVER
  go(sim, i, spot(sim, shop, O.None))
  return true
}

export function unloadHaul(sim: Sim, i: number, shop: number): void {
  sim.stock[shop] = Math.min(SHOP_CAP, sim.stock[shop] + sim.haul[i])
  sim.haul[i] = 0
  emit(sim, EV.Haul, i)
}

// Idle at home, on the poll: eat, or go for food, or shop for the household, or (the born
// criminal, at night) go on a job. True when it has set them going.
export function provide(sim: Sim, i: number, night: boolean, indoors: boolean): boolean {
  const { obj, rooms } = sim.city
  const c = sim.pos[i], home = sim.home[i]
  const hungry = sim.food[i] < HUNGRY
  const hours = shopHours(hourOf(sim.tick))
  if (hungry && sim.stock[home] > 0) {
    // To the fridge; or eat on the spot when standing at it, or when someone else is.
    const room = rooms[home]
    let fridge = NONE
    for (let y = room.y; y < room.y + room.h && fridge === NONE; y++) for (let x = room.x; x < room.x + room.w; x++) {
      if (obj[y * W + x] === O.Fridge) { fridge = y * W + x; break }
    }
    if (fridge === NONE || fridge === c || sim.crowd[fridge] > 0) { eat(sim, i); return false }
    go(sim, i, fridge)
    return true
  }
  if (inCare(sim, i)) return false
  if (hungry) {
    if (sim.money[i] < MEAL_PRICE && !sim.crook[i] && sim.rng() < CROOK_P) { sim.crook[i] = 1; emit(sim, EV.Crook, i) }
    if (!hours && sim.food[i] >= STARVING) return false
    emit(sim, EV.Hungry, i)
    return forage(sim, i)
  }
  if (night && !sim.locked && sim.crook[i] === 2 && sim.rng() < JOB_P) {
    // A night job: the armory for a rifle if it is near, else somebody's shop or home.
    const near = sim.rack !== NONE && apart(c, sim.rack) <= RAID_R
    if (!sim.armed[i] && sim.arms > 0 && near) {
      sim.state[i] = S.Raid
      sim.target[i] = sim.rack
      return true
    }
    return forage(sim, i)
  }
  if (hours && !indoors && sim.money[i] >= MEAL_PRICE && sim.stock[home] < sim.heads[home]) return forage(sim, i, true)
  return false
}

// A nurse at work with the care home's fridge low and coins in its till shops for it.
export function nurse(sim: Sim, i: number): boolean {
  const work = sim.work[i]
  if (sim.city.rooms[work].kind !== K.Senior || sim.stock[work] >= sim.heads[work] || sim.till[work] < MEAL_PRICE) return false
  if (!shopHours(hourOf(sim.tick))) return false
  sim.errand[i] = work
  if (forage(sim, i, true)) return true
  sim.errand[i] = NONE
  return false
}

// Not in the spec: someone at work in shop hours, with money and the fridge at home low,
// shops for the household and comes back, as the nurse does for the care home. Without
// it nobody with a job is ever home while the shops are open, and their coins buy nothing.
export function lunch(sim: Sim, i: number): boolean {
  const home = sim.home[i]
  if (sim.money[i] < MEAL_PRICE || sim.stock[home] >= sim.heads[home] || !shopHours(hourOf(sim.tick))) return false
  return forage(sim, i, true)
}

// The scan of someone with a rifle (spec §7.10), and of anyone near one lying by a body.
export function arms(sim: Sim, i: number): void {
  const { tile } = sim.city
  const c = sim.pos[i]
  if (!sim.armed[i]) {
    // The gun on a body is taken from the cell under or any of the four beside.
    if (!sim.outbreak || sim.infect[i] > 0) return
    for (const n of [c, c + 1, c - 1, c + W, c - W]) {
      const b = sim.body[n] - 1
      if (b < 0 || sim.armed[b] !== 3) continue
      sim.armed[b] = 0
      sim.armed[i] = 3
      emit(sim, EV.Scavenged, i)
      return
    }
    return
  }
  if (sim.cool[i] > 0) return
  const z = sim.zombies ? nearest(sim, c, CIV_RANGE, true) : NONE
  if (z !== NONE && ray(sim, c, sim.pos[z], true)) {
    sim.flashes.push(c, sim.pos[z], sim.tick)
    sim.cool[i] = CIV_SHOT_COOL
    die(sim, z, CAUSE.Shot)
    emit(sim, EV.CivShot, i)
    scare(sim, c, SCARE_SHOOTING)
    return
  }
  // The hold-up: an armed born criminal in the street shoots someone near for the purse
  // (the spec's one chance in ten every MURDER_EVERY ticks, spread over the scans).
  if (sim.crook[i] !== 2 || tile[c] !== T.Street || sim.rng() >= MURDER_P * SCAN / MURDER_EVERY) return
  const v = find(sim, c, CIV_RANGE, j => j !== i && sim.kind[j] === A.Civ && ray(sim, c, sim.pos[j], true))
  if (v === NONE) return
  sim.flashes.push(c, sim.pos[v], sim.tick)
  sim.money[i] += sim.money[v]
  sim.money[v] = 0
  sim.crime[i] = CRIME_MURDER
  sim.cool[i] = CIV_SHOT_COOL
  const at = sim.pos[v]
  die(sim, v, CAUSE.Murdered)
  emit(sim, EV.Murder, i)
  scare(sim, at, SCARE_SHOOTING)
  if (!sim.ruin) call(sim, at)
}
