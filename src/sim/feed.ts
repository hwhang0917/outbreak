// The feed (docs/spec.md §12.2): which events are posted about, by whom, and the words.

import { K, T } from './city.ts'
import { firstName, jobTitle } from './identity.ts'
import { roomAt } from './sim.ts'
import { A, EV, RANK_LOCKDOWN, hourOf, type Sim } from './state.ts'

export const MAX_POSTS = 40
// Frames between posts shown, by rank.
export const POST_EVERY = [480, 180, 90, 45, 30, 30] as const
// From this rank or this much public fear, idle thoughts are of the end.
export const DOOM_RANK = RANK_LOCKDOWN
export const DOOM_FEAR = 0.8
// The chance an event is posted about, by event (EV). Zombies, the turned and the dead never
// post, a criminal does not brag, and the station's own events are the news desk's to tell.
export const POST_P = [
  0.08, 1, 0, 1, 0.3, 0.01, 0.5, 0.4, 0, 0.5, 0.005, 1, 1, 0.05, 0.3, 1, 1, 1, 0, 0.6, 0, 0, 0.6, 0.5, 0.4, 0.03, 0.6, 0.8, 0.15,
  0.9, 0.5, 1, 1, 0.6, 0, 0, 0.5, 0, 0.8, 1, 0, 0, 0, 0.6, 0, 0.8, 0, 0.5, 0.6,
] as const
// How likely an urgent post is SHOUTED, by rank.
export const SHOUT_P = [0, 0, 0.15, 0.4, 0.7, 0.9] as const
const URGENT = new Set<number>([EV.Scared, EV.Bitten, EV.Called, EV.Breach, EV.Starving, EV.Fired, EV.Fire, EV.Witness])

// A line or more an event; {where}, {job}, {first} and {hour} are filled from the moment.
export const LINES: Partial<Record<number, readonly string[]>> = {
  [EV.Scared]: ['there is something wrong with that person {where}', 'saw one. an actual one. {where}. running', 'do NOT go out {where} right now'],
  [EV.Bitten]: ['it bit me. it actually bit me', 'bitten {where}. it hurts. it really hurts'],
  [EV.Cured]: ['they say I am clear. I can go home', 'the ward let me out. I am still me'],
  [EV.Gawk]: ['police everywhere {where}, going to look', 'what is going on {where}?'],
  [EV.Shop]: ['shopping done', 'queue at the shop was fine today'],
  [EV.Called]: ['called the police. they said someone is coming', 'on hold with the police at {hour}. great'],
  [EV.Shot]: ['shots {where}. an officer put one down', 'they are shooting {where}'],
  [EV.Pickup]: ['the medics have me. going to the hospital', 'on a stretcher. the {job} thing can wait'],
  [EV.Arrived]: ['at work. {hour} and already tired', 'another day as a {job}'],
  [EV.Breach]: ['THEY ARE THROUGH THE WALL', 'the wall just gave way. they are inside'],
  [EV.Hungry]: ['nothing in the fridge. going out', 'hungry. the fridge is bare'],
  [EV.Loot]: ['took what I needed. not proud', 'the shop was open. nobody there. I took food'],
  [EV.Looted]: ['someone broke in and cleared our fridge', 'we have been burgled. the food is gone'],
  [EV.Starving]: ['I have not eaten in two days', 'so hungry I cannot think'],
  [EV.Arrested]: ['arrested. for FOOD', 'in the back of a police car'],
  [EV.Armed]: ['they gave me a rifle. me, a {job}', 'called up. armed. going home to guard the door'],
  [EV.Raided]: ['got a rifle from the station. nobody stopped me', 'the armory is open to anyone now'],
  [EV.RaidEmpty]: ['the rack is bare. nothing left', 'ran all the way to the station for nothing'],
  [EV.CivShot]: ['I shot one. my hands will not stop shaking', 'one less {where}'],
  [EV.Paid]: ['payday', 'paid. rent is still rent'],
  [EV.Broke]: ['card declined. cash gone. now what', 'cannot afford a meal'],
  [EV.Crook]: ['if they will not sell it I will take it', 'done asking nicely'],
  [EV.Haul]: ['harvest delivered to the shop', 'forty meals dropped at the shop. back aches'],
  [EV.Break]: ['the guards are gone. walking out', 'out of the prison. heading home'],
  [EV.Witness]: ['just saw a crime {where}. going home', 'heard it happen {where}. shaking'],
  [EV.Collapse]: ['chest... cannot breathe', 'something is wrong with my heart'],
  [EV.Revived]: ['a medic brought me back. I owe them everything', 'I was gone for a moment, they say'],
  [EV.Lost]: ['we lost a patient in the ward tonight', 'had to put one down. they were a person an hour ago'],
  [EV.Scavenged]: ['took a rifle off a body. forgive me', 'there was a gun by the body. it is mine now'],
  [EV.Rescue]: ['the army is here! going out to them', 'soldiers {where}. we are saved'],
  [EV.Fired]: ['THE SOLDIERS ARE SHOOTING PEOPLE', 'they are not here to save us. they shot {first}'],
  [EV.Fire]: ['fire {where}! smoke over the roofs', 'something is burning {where}'],
  [EV.Doused]: ['pulled someone out of the flames. they will live', 'put a person out. a person'],
  [EV.Rebuilt]: ['wall mended. good as new', 'another repair done'],
  [EV.FireCall]: ['called the fire brigade', 'the brigade says they are on the way'],
}
export const MOOD = {
  calm: ['quiet day', 'nice weather for it', 'thinking about dinner', 'the {job} life', 'nothing ever happens here'],
  worried: ['is it true about the bites?', 'keeping the door locked tonight', 'everyone looks nervous {where}', 'heard sirens again'],
  doom: ['is anyone still out there?', 'we are not going to make it', 'if you read this, stay inside', 'it is so quiet now'],
  rifles: ['there are rifles in every other house now', 'heard shots all night. ours, I hope'],
} as const

// `text` is the post in English; the line it was made from and what filled it are kept so the page can say it in another language.
export type Post = { slot: number; text: string; tick: number; line: string; where: string; job: string; first: string; hour: number; shout: boolean }

function whereOf(sim: Sim, i: number): string {
  const { tile, rooms } = sim.city
  const c = sim.pos[i], r = roomAt(sim.city, c)
  if (tile[c] === T.Street || tile[c] === T.Ground) return 'in the street'
  if (r < 0) return 'at the door'
  if (r === sim.home[i]) return 'at home'
  const kind = rooms[r].kind
  return kind === K.Shop ? 'in a shop' : kind === K.Farm ? 'in the fields' : kind === K.Hospital ? 'in the hospital' : 'at work'
}

// The post an event makes, or null: by the dice, and never from a zombie, the dead or a criminal.
export function postFor(sim: Sim, ev: number, slot: number, roll: () => number): Post | null {
  if (slot < 0 || roll() >= POST_P[ev]) return null
  const kind = sim.kind[slot]
  if (kind === A.Zombie || kind === A.None || (sim.crook[slot] === 2 && (ev === EV.Loot || ev === EV.Scavenged))) return null
  let lines = LINES[ev]
  if (ev === EV.Mood) {
    const doom = sim.rank >= DOOM_RANK || sim.fear >= DOOM_FEAR
    lines = doom ? (sim.tally[EV.Armed] + sim.tally[EV.Raided] > 0 && roll() < 0.5 ? MOOD.rifles : MOOD.doom) : sim.outbreak ? MOOD.worried : MOOD.calm
  }
  if (!lines) return null
  const hour = Math.floor(hourOf(sim.tick))
  const line = lines[Math.floor(roll() * lines.length)]
  const where = whereOf(sim, slot), job = jobTitle(sim, slot), first = firstName(sim, slot)
  let text = line.replace('{where}', where).replace('{job}', job).replace('{first}', first).replace('{hour}', `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`)
  const shout = URGENT.has(ev) && roll() < SHOUT_P[sim.rank]
  if (shout) text = `${text.toUpperCase()}!!!`
  return { slot, text, tick: sim.tick, line, where, job, first, hour, shout }
}
