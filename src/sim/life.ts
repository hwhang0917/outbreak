// Daily bread (docs/spec.md §7.3–7.6, §7.10): the belly and the fridge, the shops and
// the money, the crime that hunger and a few born to it bring, and the fright of seeing it.

import { K, NONE, O, T, W, pack } from './city.ts'
import { hash, int } from './rng.ts'
import { find, nearest, ray } from './sense.ts'
import { die, emit, go, shot, spot } from './sim.ts'
import {
  A, ACT, CROP_RIPE, TICKS_PER_HOUR, DAY_TICKS, BH, BUCKET, BW, CAUSE, EV, FOOD_FULL, HUNGRY, NEVER, S, SCAN, SCARE_HOME, SCARE_MAX, SOIL, STARVING, TRIP, WITNESS_R, apart, dayOf,
  hourOf, isOld, type Sim,
} from './state.ts'
import { call, reach, spread, wait } from './police.ts'

export const FRIDGE_START = 4
export const SHOP_STOCK = 200
export const SHOP_CAP = 2000
export const MEAL_PRICE = 3
// A day's wage by the kind of workplace (K); the force is outside the economy.
export const WAGE = [0, 12, 10, 10, 0, 0, 5, 10, 0, 0, 0, 0, 10, 10, 12] as const
export const PENSION = 4
export const DOLE = 3
// Not in the spec: money is neither made nor lost. The city's treasury starts with so much a resident and pays every
// wage, pension and dole; each dawn the shops', cafés' and restaurants' takings go back to it, with a rent from each
// resident by how well off their home is and a levy on what they have put by beyond a sum left free.
export const TREASURY_PER_HEAD = 250
export const RENT = [0, 1, 3] as const
export const WEALTH_WAGE = [0.8, 1, 1.5] as const
export const SAVINGS_FREE = 60
export const SAVINGS_LEVY = 0.03
// What the treasury can pay of a sum: all of it, or what is left.
function draw(sim: Sim, amount: number): number {
  const paid = Math.min(amount, sim.treasury)
  sim.treasury -= paid
  return paid
}
// Dawn, not in the spec: a room of the care home whose nurse has died, or never had one, is given the grown-up who
// lives nearest and is free to take it: without a nurse nobody shops for its residents, and they starve.
export function renurse(sim: Sim): void {
  const { rooms } = sim.city
  const nursed = new Uint8Array(rooms.length)
  const fit = (i: number): boolean => sim.kind[i] === A.Civ && sim.state[i] !== S.Jailed && sim.age[i] >= WORKING[0] && sim.age[i] <= WORKING[1] && sim.home[i] !== NONE && rooms[sim.home[i]].kind === K.Home
  for (let i = 0; i < sim.n; i++) if (sim.kind[i] === A.Civ && sim.work[i] !== NONE && rooms[sim.work[i]].kind === K.Senior) nursed[sim.work[i]] = 1
  for (let r = 0; r < rooms.length; r++) {
    if (rooms[r].kind !== K.Senior || nursed[r] || !sim.heads[r]) continue
    let best = NONE, least = Infinity
    for (const idle of [true, false]) {
      for (let i = 0; i < sim.n; i++) {
        if (!fit(i) || (sim.work[i] === NONE) !== idle || (sim.work[i] !== NONE && rooms[sim.work[i]].kind === K.Senior)) continue
        const h = rooms[sim.home[i]], far = Math.abs(h.x - rooms[r].x) + Math.abs(h.y - rooms[r].y)
        if (far < least) { least = far; best = i }
      }
      if (best !== NONE) break
    }
    if (best === NONE) return
    sim.work[best] = r
    // A day's hours, if they never had any.
    if (!sim.back[best]) { sim.wake[best] = NURSE_HOURS[0] * TICKS_PER_HOUR; sim.back[best] = NURSE_HOURS[1] * TICKS_PER_HOUR }
  }
}
const WORKING = [18, 64] as const
const NURSE_HOURS = [8, 17] as const

// Dawn: the day's takings out of every till but the care home's, and what each resident owes.
export function dues(sim: Sim): void {
  const { rooms, wealth } = sim.city
  for (let r = 0; r < rooms.length; r++) {
    if (!sim.till[r] || rooms[r].kind === K.Senior) continue
    sim.treasury += sim.till[r]
    sim.till[r] = 0
  }
  for (let i = 0; i < sim.n; i++) {
    if (sim.kind[i] !== A.Civ || sim.home[i] === NONE || rooms[sim.home[i]].kind !== K.Home) continue
    const due = Math.min(sim.money[i], RENT[wealth[sim.home[i]]] + Math.floor(Math.max(0, sim.money[i] - SAVINGS_FREE) * SAVINGS_LEVY))
    sim.money[i] -= due
    sim.treasury += due
  }
}
export const START_MONEY = [10, 40] as const
// Not in the spec: how much of that a poor, a middling and a rich home's people start with.
export const WEALTH_MONEY = [0.5, 1, 2] as const
export const FARM_YIELD = 40
// Choosing a shop for a harvest: what a cell of the walk counts as in stock, and how much the dice can add.
const DELIVER_FAR = 1
const DELIVER_SHARE = SHOP_CAP / 4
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
    // A purse to match the home: thin in a poor one, fat in a rich one.
    sim.money[i] = Math.round(int(sim.rng, START_MONEY) * (sim.home[i] === NONE ? 1 : WEALTH_MONEY[sim.city.wealth[sim.home[i]]]))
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
  const amount = draw(sim, isOld(sim.age[i]) ? PENSION : DOLE)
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
  // The better-off are better paid for the same day: it is why they are better off, and what pays their rent.
  const home = sim.home[i]
  sim.money[i] += draw(sim, Math.round(WAGE[kind] * (home !== NONE && sim.city.rooms[home].kind === K.Home ? WEALTH_WAGE[sim.city.wealth[home]] : 1)))
  emit(sim, EV.Arrived, i)
  if (kind === K.Farm) sim.haul[i] = FARM_YIELD
}

// The shop for the harvest: the one that wants it most, an emptier shelf weighed against a longer walk (a cell of the
// way as so much stock), with a throw of the dice a farmer so that a morning's harvests are shared among the shops
// about as empty as each other, and do not all go to whichever is a tin short of the rest.
export function deliver(sim: Sim, i: number): boolean {
  const { rooms } = sim.city
  const c = sim.pos[i]
  let shop = NONE, least = Infinity
  // A restaurant's kitchen takes a harvest as a shop does.
  for (const r of [...sim.shops, ...sim.kitchens]) {
    const far = Math.abs(rooms[r].x - c % W) + Math.abs(rooms[r].y - Math.floor(c / W))
    const want = sim.stock[r] + far * DELIVER_FAR + sim.rng() * DELIVER_SHARE
    if (want < least) { least = want; shop = r }
  }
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
    const room = rooms[home]
    let fridge = NONE
    for (let y = room.y; y < room.y + room.h && fridge === NONE; y++) for (let x = room.x; x < room.x + room.w; x++) {
      if (obj[y * W + x] === O.Fridge) { fridge = y * W + x; break }
    }
    // Beside the fridge one eats; from across the room one walks to a bare cell beside it.
    // Nobody stands in the fridge's own cell: it is a fridge, and they would never step off it.
    if (fridge === NONE || apart(c, fridge) <= 1) { eat(sim, i); return false }
    let beside = NONE, least = Infinity
    for (const side of [1, -1, W, -W]) {
      const n = fridge + side
      // Not a cell someone lies dead on: nobody steps over a body, and a household would starve waiting to.
      if (sim.city.tile[n] !== T.Floor || obj[n] !== O.None || sim.city.id[n] !== home || sim.body[n]) continue
      const far = apart(n, c) + sim.crowd[n]
      if (far < least) { least = far; beside = n }
    }
    if (beside === NONE) { eat(sim, i); return false }
    go(sim, i, beside)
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

// Not in the spec, asked for since. Crops stand on every other column of a farm's field.
export const isCropCell = (c: number): boolean => c % W % 2 === 0
// A farm hand looks this far for the next plant to tend; a shop hand moves on to another chore this often a poll.
export const TEND_R = 4
// How far round where a hand stands a stage of bringing burnt ground back reaches.
export const SOIL_PATCH = 2

// Not in the spec: each dawn, half the hands of the farms with nothing burnt go to work on the farms that have. Many a
// farm has few hands or none (the jobs go where the people live), and its burnt fields would lie black for good.
export function relieve(sim: Sim): void {
  const { city } = sim
  const burnt = new Set<number>()
  for (const c of sim.fields) if (sim.soil[c]) burnt.add(city.id[c])
  if (!burnt.size) return
  const hands = new Map<number, number[]>()
  for (let i = 0; i < sim.n; i++) {
    const w = sim.work[i]
    if (sim.kind[i] !== A.Civ || w === NONE || city.rooms[w].kind !== K.Farm) continue
    if (!hands.has(w)) hands.set(w, [])
    hands.get(w)!.push(i)
  }
  const manned = (farm: number): number => hands.get(farm)?.length ?? 0
  const send = (i: number, farm: number): void => {
    sim.work[i] = farm
    if (!hands.has(farm)) hands.set(farm, [])
    hands.get(farm)!.push(i)
  }
  // The burnt farms with the fewest hands are sent to first.
  const needy = [...burnt].sort((a, b) => manned(a) - manned(b))
  let k = 0
  for (const [farm, list] of [...hands]) {
    if (burnt.has(farm)) continue
    for (const i of list.splice(0, list.length >> 1)) send(i, needy[k++ % needy.length])
  }
  // With every farm burnt there is nobody spare: a farm with no one takes a hand from the best manned.
  for (const farm of needy) {
    if (manned(farm)) continue
    const donor = [...hands.keys()].reduce((a, b) => manned(a) >= manned(b) ? a : b, farm)
    if (manned(donor) >= 2) send(hands.get(donor)!.pop()!, farm)
  }
}
// The colours of a burnt field on its way back: new earth spread on it, and that earth ploughed.
const NEW_EARTH = pack('#8a6a44'), PLOUGHED = pack('#4d3823')
export const CHORE_P = 0.15
// Not in the spec: the odds a poll that a clerk gets up for the copier or a drink, and that one there goes back; and how long the cup lasts.
export const BREAK_P = 0.03
export const BREAK_END_P = 0.25
export const BREAK_CUP = 200
// How readily a shop hand picks the shelves over the broom: tried at each of a few draws for a shelf.
export const RESTOCK_P = 0.9
const TEND_TRIES = 6
const CROP_SALT = 6
// The share of a new field's plants at each stage, from bare soil to ripe.
const CROP_START = [0.1, 0.15, 0.2, 0.3, 0.25] as const

// The fields as the city opens: every plant somewhere on its way, by its cell.
export function sow(sim: Sim): void {
  const { city } = sim
  const cells: number[] = []
  for (const room of city.rooms) {
    if (room.kind !== K.Farm) continue
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      const c = y * W + x
      if (!isCropCell(c)) continue
      cells.push(c)
      let roll = hash(city.seed, c, CROP_SALT), stage = 0
      while (stage < CROP_START.length - 1 && roll >= CROP_START[stage]) roll -= CROP_START[stage++]
      sim.crop[c] = stage
    }
  }
  sim.fields = Int32Array.from(cells)
}

// Each tick a few plants, drawn at random, grow a stage: about one stage a plant a day.
// Bare soil waits to be seeded, and a ripe plant to be picked.
export function grow(sim: Sim): void {
  const { fields } = sim
  for (let k = Math.ceil(fields.length / DAY_TICKS); k > 0; k--) {
    const c = fields[Math.floor(sim.rng() * fields.length)]
    if (sim.crop[c] > 0 && sim.crop[c] < CROP_RIPE) sim.crop[c]++
  }
}

// On the poll, at work with nothing else to do. In a shop one keeps the counter and the
// rest restock the shelves or sweep; in the fields each plant come to is seeded, watered
// or picked, and then the next one near. True when it has set them walking.
export function chores(sim: Sim, i: number): boolean {
  const { tile, obj, id, rooms } = sim.city
  const c = sim.pos[i], work = sim.work[i], room = rooms[work]
  if (room.kind === K.Restaurant) {
    if (isCook(sim, i)) {
      // The cook keeps to a stove, and the kitchen is tended while they are at it.
      if (obj[c] === O.Stove) { sim.tended[sim.kitchen[room.building]] = sim.tick; sim.act[i] = ACT.Cook; return false }
      const stove = spot(sim, sim.kitchen[room.building], O.Stove)
      if (obj[stove] !== O.Stove) return false
      go(sim, i, stove)
      return true
    }
    // A waiter goes from table to table, in whichever of the dining rooms.
    if (sim.act[i] && sim.rng() >= CHORE_P) return false
    const rooms2 = sim.city.buildings[room.building].rooms.filter(r => sim.dining.includes(r))
    go(sim, i, spot(sim, rooms2.length ? rooms2[Math.floor(sim.rng() * rooms2.length)] : work, O.None))
    sim.act[i] = ACT.Serve
    return true
  }
  if (room.kind === K.Cafe) {
    // One keeps the counter; the rest wipe the tables.
    if (obj[c] === O.Counter && (sim.crowd[c] === 1 || sim.rng() < 0.5)) return false
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      const n = y * W + x
      if (obj[n] === O.Counter && sim.crowd[n] === 0) { go(sim, i, n); return true }
    }
    if (sim.act[i] && obj[c] !== O.Counter && sim.rng() >= CHORE_P) return false
    go(sim, i, spot(sim, work, O.None))
    sim.act[i] = ACT.Clean
    return true
  }
  if (room.kind === K.Shop) {
    // One keeps the counter: of two who got there together, one or the other moves on.
    if (obj[c] === O.Counter && (sim.crowd[c] === 1 || sim.rng() < 0.5)) return false
    // The counter, if nobody keeps it.
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      const n = y * W + x
      if (obj[n] === O.Counter && sim.crowd[n] === 0) { go(sim, i, n); return true }
    }
    if (sim.act[i] && obj[c] !== O.Counter && sim.rng() >= CHORE_P) return false
    // To a shelf, most of the time: a bare cell beside one drawn at random.
    for (let k = 0; k < TEND_TRIES && sim.rng() < RESTOCK_P; k++) {
      const x = room.x + Math.floor(sim.rng() * room.w), y = room.y + Math.floor(sim.rng() * room.h), shelf = y * W + x
      if (obj[shelf] === O.Shelf) for (const side of [1, -1, W, -W]) {
        const n = shelf + side
        if (tile[n] !== T.Floor || id[n] !== work || obj[n] !== O.None) continue
        go(sim, i, n)
        sim.act[i] = ACT.Restock
        return true
      }
    }
    // Else the broom, somewhere on the floor.
    go(sim, i, spot(sim, work, O.None))
    sim.act[i] = ACT.Clean
    return true
  }
  if (room.kind === K.Office) {
    // At a machine: back to the desk before long.
    if (sim.act[i] === ACT.Copy || sim.act[i] === ACT.Vend) {
      if (sim.rng() >= BREAK_END_P) return false
      go(sim, i, spot(sim, work, O.Desk))
      return true
    }
    if (sim.rng() >= BREAK_P) return false
    // Up from the desk now and then: to the copier with a sheaf, or to the cooler or the vending machine for a drink.
    let machine = NONE, found = 0
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      const n = y * W + x
      if ((obj[n] === O.Copier || obj[n] === O.Cooler || obj[n] === O.Vending) && sim.rng() * ++found < 1) machine = n
    }
    if (machine === NONE) return false
    for (const side of [1, -1, W, -W]) {
      const n = machine + side
      if (tile[n] !== T.Floor || id[n] !== work || obj[n] !== O.None || sim.crowd[n]) continue
      go(sim, i, n)
      if (obj[machine] === O.Copier) sim.act[i] = ACT.Copy
      else { sim.act[i] = ACT.Vend; sim.cup[i] = BREAK_CUP }
      return true
    }
    return false
  }
  if (room.kind !== K.Farm || tile[c] !== T.Field || id[c] !== work) return false
  if (sim.soil[c] && sim.act[i] === ACT.None) {
    // A burnt cell is brought back a stage a visit: new earth spread over the ash, the earth ploughed, and then
    // it is soil again, sown at once where a row runs (the watering is the crop's own, as ever).
    // The work reaches the cells round the one stood on that are at the same stage: a patch a visit, not a cell.
    const stage = sim.soil[c]
    sim.act[i] = stage === SOIL.Burnt ? ACT.Dirt : stage === SOIL.Dirt || !isCropCell(c) ? ACT.Plow : ACT.Seed
    for (let dy = -SOIL_PATCH; dy <= SOIL_PATCH; dy++) for (let dx = -SOIL_PATCH; dx <= SOIL_PATCH; dx++) {
      const n = c + dy * W + dx
      if (sim.soil[n] !== stage || tile[n] !== T.Field || id[n] !== work) continue
      if (stage === SOIL.Burnt) { sim.soil[n] = SOIL.Dirt; sim.city.base[n] = NEW_EARTH }
      else if (stage === SOIL.Dirt) { sim.soil[n] = SOIL.Plowed; sim.city.base[n] = PLOUGHED }
      else {
        sim.soil[n] = SOIL.Good
        sim.city.base[n] = sim.ground[n]
        if (isCropCell(n)) sim.crop[n] = 1
      }
      sim.changed.push(n)
    }
    sim.repaint = true
    return false
  }
  if (isCropCell(c) && sim.act[i] === ACT.None) {
    const stage = sim.crop[c]
    if (stage === 0) { sim.crop[c] = 1; sim.act[i] = ACT.Seed }
    else if (stage === CROP_RIPE) { sim.crop[c] = 0; sim.act[i] = ACT.Harvest }
    else { sim.crop[c]++; sim.act[i] = ACT.Water }
    return false
  }
  // Burnt ground near by comes first, between the rows as well as on them.
  for (let k = 0; k < TEND_TRIES; k++) {
    const x = c % W + int(sim.rng, [-TEND_R, TEND_R]), y = Math.floor(c / W) + int(sim.rng, [-TEND_R, TEND_R]), n = y * W + x
    if (n === c || x < room.x || x >= room.x + room.w || y < room.y || y >= room.y + room.h || !sim.soil[n]) continue
    go(sim, i, n)
    return true
  }
  // And burnt ground anywhere on the farm before any healthy plant: found only by chance within a few cells, a big
  // burn was worked at its edges and its middle left black for days. The nearest, give or take, so the hands spread out.
  let burnt = NONE, least = Infinity
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
    const n = y * W + x
    if (!sim.soil[n] || n === c) continue
    const far = apart(n, c) + sim.rng() * TEND_R
    if (far < least) { least = far; burnt = n }
  }
  if (burnt !== NONE) { go(sim, i, burnt); return true }
  for (let k = 0; k < TEND_TRIES; k++) {
    const x = (c % W + int(sim.rng, [-TEND_R, TEND_R])) & ~1, y = Math.floor(c / W) + int(sim.rng, [-TEND_R, TEND_R]), n = y * W + x
    if (n === c || x < room.x || x >= room.x + room.w || y < room.y || y >= room.y + room.h) continue
    go(sim, i, n)
    return true
  }
  return false
}

// Not in the spec, asked for since: cafés and restaurants.
// A coffee costs this, lasts this many ticks in the hand, and takes this much tiredness off.
export const COFFEE_PRICE = 2
export const COFFEE_TICKS = 300
export const COFFEE_REST = 600
// The chance of a coffee on the way to work, and the hours cafés are gone to.
export const COFFEE_P = 0.3
export const COFFEE_HOURS = [6.5, 11] as const
// A meal out costs this and takes this long; it is thought of at mealtimes, by those who
// last ate this long ago or more, with this chance a poll.
export const DINE_PRICE = 5
export const DINE_STAY = 200
export const DINE_P = 1 / 200
export const DINE_AFTER = 1800
export const MEALTIMES = [[7, 9], [12, 14], [18, 20]] as const
export const RESTAURANT_STOCK = 300
// A kitchen no cook has stood in for this long is likelier to catch fire, by this much.
export const KITCHEN_LEFT = 600
export const KITCHEN_MULT = 1.5
// The share of a restaurant's staff who cook; the rest wait at table.
const COOK_SHARE = 0.4
const COOK_SALT = 9

export const isCook = (sim: Sim, i: number): boolean => hash(sim.city.seed, i, COOK_SALT) < COOK_SHARE

// As the city opens: each restaurant's kitchen (its room with a stove) and dining rooms
// are found, its larder stocked, and its cooks and waiters sent to the right rooms.
export function openVenues(sim: Sim): void {
  const { rooms, buildings, obj } = sim.city
  const holds = (r: number, o: number): boolean => {
    const room = rooms[r]
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (obj[y * W + x] === o) return true
    return false
  }
  buildings.forEach((b, k) => {
    if (b.kind !== K.Restaurant) return
    const kitchen = b.rooms.find(r => holds(r, O.Stove))
    if (kitchen === undefined) return
    sim.kitchen[k] = kitchen
    sim.kitchens.push(kitchen)
    sim.stock[kitchen] = RESTAURANT_STOCK
    for (const r of b.rooms) if (holds(r, O.Table)) sim.dining.push(r)
  })
  for (let i = 0; i < sim.n; i++) {
    const work = sim.work[i]
    if (work === NONE || rooms[work].kind !== K.Restaurant) continue
    const kitchen = sim.kitchen[rooms[work].building]
    if (kitchen === NONE) continue
    const tables = buildings[rooms[work].building].rooms.filter(r => sim.dining.includes(r))
    sim.work[i] = isCook(sim, i) || !tables.length ? kitchen : tables[i % tables.length]
  }
}

const within = (hour: number, [from, to]: readonly [number, number]): boolean => hour >= from && hour < to

// To the nearest café with someone at its counter, in the morning, with the price of a cup and no cup in hand.
export function coffeeRun(sim: Sim, i: number): boolean {
  const { rooms } = sim.city
  if (sim.cup[i] || sim.money[i] < COFFEE_PRICE || !sim.cafes.length || !within(hourOf(sim.tick), COFFEE_HOURS) || sim.rng() >= COFFEE_P) return false
  const c = sim.pos[i]
  let best = NONE, least = Infinity
  for (const r of sim.cafes) {
    const far = Math.abs(rooms[r].x - c % W) + Math.abs(rooms[r].y - Math.floor(c / W))
    if (far < least && staffed(sim, r)) { least = far; best = r }
  }
  if (best === NONE) return false
  sim.trip[i] = TRIP.Coffee
  sim.until[i] = NEVER
  go(sim, i, spot(sim, best, O.None))
  return true
}

// At the café: a cup, if there is someone to sell it. It wakes one up a little.
export function buyCoffee(sim: Sim, i: number, r: number): void {
  if (sim.money[i] < COFFEE_PRICE || !staffed(sim, r) || sim.ruin) return
  sim.money[i] -= COFFEE_PRICE
  sim.till[r] += COFFEE_PRICE
  sim.cup[i] = COFFEE_TICKS
  sim.tired[i] = Math.max(0, sim.tired[i] - COFFEE_REST)
}

// A meal out, at a mealtime: to the nearest restaurant whose kitchen has a cook in it and food in its larder.
export function dineOut(sim: Sim, i: number): boolean {
  const { rooms } = sim.city
  if (sim.money[i] < DINE_PRICE || sim.food[i] > FOOD_FULL - DINE_AFTER || !sim.dining.length || sim.ruin || sim.locked) return false
  const hour = hourOf(sim.tick)
  if (!MEALTIMES.some(meal => within(hour, meal)) || sim.rng() >= DINE_P) return false
  const c = sim.pos[i]
  let best = NONE, least = Infinity
  for (const r of sim.dining) {
    const kitchen = sim.kitchen[rooms[r].building]
    if (sim.stock[kitchen] <= 0 || sim.tick - sim.tended[kitchen] > KITCHEN_LEFT) continue
    const far = Math.abs(rooms[r].x - c % W) + Math.abs(rooms[r].y - Math.floor(c / W))
    if (far < least) { least = far; best = r }
  }
  if (best === NONE) return false
  sim.trip[i] = TRIP.Dine
  sim.until[i] = NEVER
  go(sim, i, spot(sim, best, O.Table))
  return true
}

// At the table: the meal paid for into the kitchen's till, eaten over DINE_STAY ticks.
export function sitDown(sim: Sim, i: number, r: number): void {
  const kitchen = sim.kitchen[sim.city.rooms[r].building]
  if (kitchen === NONE || sim.stock[kitchen] <= 0 || sim.money[i] < DINE_PRICE) return
  sim.money[i] -= DINE_PRICE
  sim.till[kitchen] += DINE_PRICE
  sim.stock[kitchen]--
  sim.food[i] = FOOD_FULL
  sim.act[i] = ACT.Dine
  sim.until[i] = sim.tick + DINE_STAY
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
      sim.gun[i] = sim.gun[b]
      emit(sim, EV.Scavenged, i)
      return
    }
    return
  }
  if (sim.cool[i] > 0) return
  const z = sim.zombies ? nearest(sim, c, CIV_RANGE * reach(sim, i), true) : NONE
  if (z !== NONE && ray(sim, c, sim.pos[z], true)) {
    const at = sim.pos[z]
    sim.flashes.push(c, at, sim.tick)
    sim.cool[i] = Math.round(CIV_SHOT_COOL * wait(sim, i))
    shot(sim, i, z, CAUSE.Shot)
    spread(sim, i, at)
    emit(sim, EV.CivShot, i)
    scare(sim, c, SCARE_SHOOTING)
    return
  }
  if (!sim.trust && sim.soldiers) {
    // The trust gone, a resident with a rifle shoots a soldier near.
    const s = find(sim, c, CIV_RANGE, j => sim.kind[j] === A.Soldier && ray(sim, c, sim.pos[j], true))
    if (s !== NONE) {
      sim.flashes.push(c, sim.pos[s], sim.tick)
      sim.cool[i] = CIV_SHOT_COOL
      shot(sim, i, s, CAUSE.Gunned)
      emit(sim, EV.CivShot, i)
      return
    }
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
  shot(sim, i, v, CAUSE.Murdered)
  emit(sim, EV.Murder, i)
  scare(sim, at, SCARE_SHOOTING)
  if (!sim.ruin) call(sim, at)
}
