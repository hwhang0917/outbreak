// The armory (docs/spec.md §11): the rack, the call-up of the men who live near it,
// and the break-in when the city is overrun.

import { NONE, T, W, isDoor } from './city.ts'
import { hash } from './rng.ts'
import { emit, flee, goHome, roomAt } from './sim.ts'
import { A, EV, OLD_AGE, RANK_LOCKDOWN, RANK_OVERRUN, S, apart, type Sim, GUN } from './state.ts'
import { CRIME_HEIST, RAID_R, SCARE_LOOTING, scare } from './life.ts'

export const ARMS_PER_OFFICER = 3
// The call-up comes when the living, unbitten officers fall under this share of the force.
export const CALLUP_FORCE = 0.8
export const CALLUP_R = 90
export const MUSTER_FLEE = 6
export const RAID_FLEE = 3
export const RAID_HOLD = 300
const SEX_SALT = 1

// Sex is who someone is: a hash of the seed and the slot, never stored (spec §2.4).
export const isMale = (sim: Sim, i: number): boolean => hash(sim.city.seed, i, SEX_SALT) < 0.5

// On the dispatcher's beat: the call-up begins at exactly four stars with the force
// thinned, calls no more men than there are weapons, and ends with the rack bare or the rank changed.
export function callUp(sim: Sim): void {
  const on = sim.rank === RANK_LOCKDOWN && sim.arms > 0 && sim.rack !== NONE
  if (sim.callup && !on) {
    sim.callup = false
    emit(sim, EV.CallupOver, NONE)
    for (let i = 0; i < sim.n; i++) if (sim.kind[i] === A.Civ && sim.state[i] === S.Muster) goHome(sim, i)
    return
  }
  if (!on) return
  let fit = 0, spoken = 0
  for (let i = 0; i < sim.n; i++) {
    if (sim.kind[i] === A.Police && sim.infect[i] === 0) fit++
    else if (sim.kind[i] === A.Civ && sim.state[i] === S.Muster) spoken++
  }
  if (!sim.callup) {
    if (fit >= CALLUP_FORCE * sim.police0) return
    sim.callup = true
    emit(sim, EV.Callup, NONE)
  }
  for (let i = 0; i < sim.n && spoken < sim.arms; i++) {
    // Unhurt, unarmed men of working age, idle at home near the armory.
    if (sim.kind[i] !== A.Civ || sim.state[i] !== S.Idle || sim.armed[i] || sim.infect[i] > 0 || sim.age[i] >= OLD_AGE[0]) continue
    if (!isMale(sim, i) || roomAt(sim.city, sim.pos[i]) !== sim.home[i] || apart(sim.pos[i], sim.rack) > CALLUP_R) continue
    sim.state[i] = S.Muster
    sim.target[i] = sim.rack
    sim.until[i] = sim.stay[i] = sim.trip[i] = 0
    spoken++
  }
}

// Overrun, the scared who live near the rack go for it instead of hiding.
export function raids(sim: Sim, i: number): boolean {
  if (sim.rank < RANK_OVERRUN || sim.rack === NONE || sim.armed[i] || sim.tick < sim.until[i]) return false
  if (apart(sim.pos[i], sim.rack) > RAID_R) return false
  sim.state[i] = S.Raid
  sim.target[i] = sim.rack
  sim.stuck[i] = 0
  return true
}

// At the rack cell, beside it, or anywhere in the armory off a doorstep.
export function atRack(sim: Sim, c: number): boolean {
  const { tile, id } = sim.city
  if (apart(c, sim.rack) <= 1) return true
  if (tile[c] !== T.Floor || id[c] !== id[sim.rack]) return false
  return !(isDoor(tile[c - 1]) || isDoor(tile[c + 1]) || isDoor(tile[c - W]) || isDoor(tile[c + W]))
}

// A weapon off the rack, if one is left: a call-up rifle, a mob's, or a born criminal's heist.
export function armUp(sim: Sim, i: number): void {
  const mustered = sim.state[i] === S.Muster
  if (sim.arms <= 0) {
    if (!mustered) emit(sim, EV.RaidEmpty, i)
  } else {
    // Whichever comes to hand: a shotgun as often as there are shotguns among what is left.
    sim.gun[i] = sim.rng() * sim.arms < sim.shotguns ? GUN.Shotgun : GUN.Pistol
    if (sim.gun[i] === GUN.Shotgun) sim.shotguns--
    sim.arms--
    sim.armed[i] = mustered ? 1 : 2
    if (mustered) emit(sim, EV.Armed, i)
    else if (sim.rank >= RANK_OVERRUN) {
      if (!sim.tally[EV.BreakIn]) emit(sim, EV.BreakIn, i)
      emit(sim, EV.Raided, i)
      scare(sim, sim.pos[i], SCARE_LOOTING)
    } else {
      sim.crime[i] = CRIME_HEIST
      emit(sim, EV.Heist, i)
      scare(sim, sim.pos[i], SCARE_LOOTING)
    }
  }
  if (!mustered && sim.aware[i] > 0) {
    sim.until[i] = sim.tick + RAID_HOLD
    flee(sim, i)
    sim.until[i] = sim.tick + RAID_HOLD
  } else goHome(sim, i)
}
