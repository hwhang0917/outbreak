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
  [EV.Scared]: ['there is something wrong with that person {where}', 'saw one. an actual one. {where}. running', 'do NOT go out {where} right now', 'that was not a person. that was NOT a person {where}', 'someone is eating someone {where}. I am not joking', 'running. do not ask. just run'],
  [EV.Bitten]: ['it bit me. it actually bit me', 'bitten {where}. it hurts. it really hurts', 'it got my arm. there is so much blood', 'I feel cold. is that normal after a bite?'],
  [EV.Cured]: ['they say I am clear. I can go home', 'the ward let me out. I am still me', 'discharged. never biting my nails again', 'the doctors fixed me. hug your medics'],
  [EV.Gawk]: ['police everywhere {where}, going to look', 'what is going on {where}?', 'everyone is filming something {where}', 'big crowd {where}. cannot see a thing'],
  [EV.Shop]: ['shopping done', 'queue at the shop was fine today', 'got the last loaf', 'prices are up again', 'fridge restocked. feeling like an adult'],
  [EV.Called]: ['called the police. they said someone is coming', 'on hold with the police at {hour}. great', 'the line was busy for ten minutes', 'told the police everything. now we wait'],
  [EV.Shot]: ['shots {where}. an officer put one down', 'they are shooting {where}', 'gunfire {where}. stay low', 'the police are not asking questions any more'],
  [EV.Pickup]: ['the medics have me. going to the hospital', 'on a stretcher. the {job} thing can wait', 'in an ambulance. the siren is so loud from inside', 'they strapped me down. says it is procedure'],
  [EV.Arrived]: ['at work. {hour} and already tired', 'another day as a {job}', 'made it to work on time for once', 'coffee first. then {job} things', '{hour} and the inbox is already full'],
  [EV.Breach]: ['THEY ARE THROUGH THE WALL', 'the wall just gave way. they are inside', 'they came through the wall like it was paper', 'nowhere is safe. not even behind walls'],
  [EV.Hungry]: ['nothing in the fridge. going out', 'hungry. the fridge is bare', 'stomach is louder than the sirens', 'off to find something to eat'],
  [EV.Loot]: ['took what I needed. not proud', 'the shop was open. nobody there. I took food', 'I left money on the counter. I think that counts', 'nobody is coming to open the shop anyway'],
  [EV.Looted]: ['someone broke in and cleared our fridge', 'we have been burgled. the food is gone', 'they even took the ketchup', 'came home to an empty fridge and a broken door'],
  [EV.Starving]: ['I have not eaten in two days', 'so hungry I cannot think', 'everything smells like food. nothing is', 'too weak to queue'],
  [EV.Arrested]: ['arrested. for FOOD', 'in the back of a police car', 'they cuffed me in front of the neighbours', 'one phone call and I am posting instead'],
  [EV.Armed]: ['they gave me a rifle. me, a {job}', 'called up. armed. going home to guard the door', 'never held a gun before today', 'they showed me the safety catch and sent me home'],
  [EV.Raided]: ['got a rifle from the station. nobody stopped me', 'the armory is open to anyone now', 'the station door was wide open', 'took one for me and one for my neighbour'],
  [EV.RaidEmpty]: ['the rack is bare. nothing left', 'ran all the way to the station for nothing', 'too late. the armory is cleaned out', 'everyone had the same idea first'],
  [EV.CivShot]: ['I shot one. my hands will not stop shaking', 'one less {where}', 'it was them or me', 'I did not think I could do it. I did'],
  [EV.Paid]: ['payday', 'paid. rent is still rent', 'wages in. gone by friday', 'treating myself to something nice'],
  [EV.Broke]: ['card declined. cash gone. now what', 'cannot afford a meal', 'counting coins at the till', 'wallet is just for decoration now'],
  [EV.Crook]: ['if they will not sell it I will take it', 'done asking nicely', 'rules are for people who have eaten', 'nobody is watching the shops any more'],
  [EV.Haul]: ['harvest delivered to the shop', 'forty meals dropped at the shop. back aches', 'the crop came in well this time', 'loaded the shop shelves myself'],
  [EV.Break]: ['the guards are gone. walking out', 'out of the prison. heading home', 'the gate was just open', 'free. not how I pictured it'],
  [EV.Witness]: ['just saw a crime {where}. going home', 'heard it happen {where}. shaking', 'do not walk alone {where}', 'I saw everything. I wish I had not'],
  [EV.Collapse]: ['chest... cannot breathe', 'something is wrong with my heart', 'everything went dark for a second', 'my arm has gone numb'],
  [EV.Revived]: ['a medic brought me back. I owe them everything', 'I was gone for a moment, they say', 'woke up to a stranger pounding on my chest', 'second chance. not wasting it'],
  [EV.Lost]: ['we lost a patient in the ward tonight', 'had to put one down. they were a person an hour ago', 'some shifts you do not forget', 'we did everything we could'],
  [EV.Scavenged]: ['took a rifle off a body. forgive me', 'there was a gun by the body. it is mine now', 'they did not need it any more', 'picked up a rifle and a bad feeling'],
  [EV.Rescue]: ['the army is here! going out to them', 'soldiers {where}. we are saved', 'trucks! real army trucks {where}', 'helicopters overhead. finally'],
  [EV.Fired]: ['THE SOLDIERS ARE SHOOTING PEOPLE', 'they are not here to save us. they shot {first}', 'they are shooting at anything that moves', 'do not go to the soldiers. do NOT'],
  [EV.Fire]: ['fire {where}! smoke over the roofs', 'something is burning {where}', 'the whole street smells of smoke {where}', 'flames {where}. where is the brigade?'],
  [EV.Doused]: ['pulled someone out of the flames. they will live', 'put a person out. a person', 'my hands are still shaking from the heat', 'one more out alive'],
  [EV.Rebuilt]: ['wall mended. good as new', 'another repair done', 'bricks, mortar, done', 'you would never know there was a hole'],
  [EV.FireCall]: ['called the fire brigade', 'the brigade says they are on the way', 'told them the address twice', 'I can hear the engine coming'],
}
export const MOOD = {
  calm: ['quiet day', 'nice weather for it', 'thinking about dinner', 'the {job} life', 'nothing ever happens here', 'coffee tastes better outside', 'the park is nice this time of day', 'early night tonight', 'someone tell me it is friday', 'walked the long way home', 'my neighbour is learning the trumpet. send help'],
  worried: ['is it true about the bites?', 'keeping the door locked tonight', 'everyone looks nervous {where}', 'heard sirens again', 'my cousin says the hospital is full', 'not letting the kids out today', 'stocking up, just in case', 'the streets are emptier than usual {where}', 'did anyone else hear screaming?'],
  doom: ['is anyone still out there?', 'we are not going to make it', 'if you read this, stay inside', 'it is so quiet now', 'the lights are still on. for now', 'barricaded the door with the wardrobe', 'I can hear them outside', 'day whatever. still here', 'tell my family I tried'],
  rifles: ['there are rifles in every other house now', 'heard shots all night. ours, I hope', 'my neighbour sleeps with a rifle on the porch', 'everyone is armed and nobody is calm'],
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
