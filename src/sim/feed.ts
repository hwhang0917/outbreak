// The feed (docs/spec.md §12.2): which events are posted about, by whom, and the words.

import { H, K, NONE, T, W } from './city.ts'
import { nearest, ray } from './sense.ts'
import { firstName, jobTitle } from './identity.ts'
import { roomAt } from './sim.ts'
import { streetAt } from './streets.ts'
import { A, CAUSE, EV, RANK_LOCKDOWN, hourOf, type Sim } from './state.ts'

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
  [EV.Scared]: ['there is something wrong with that person {where}', 'saw one. an actual one. {where}. running', 'do NOT go out {where} right now', 'that was not a person. that was NOT a person {where}', 'someone is eating someone {where}. I am not joking', 'running. do not ask. just run', 'its eyes. there was nothing in its eyes {where}', 'I dropped everything and ran {where}', 'it looked right at me {where} and started walking', 'heard the moan before I saw it {where}', 'I locked eyes with it {where}. it did not blink', 'whatever that was {where}, it was chewing', 'my legs moved before my brain did. it is {where}', 'tell everyone. they are real and one is {where}'],
  [EV.Bitten]: ['it bit me. it actually bit me', 'bitten {where}. it hurts. it really hurts', 'it got my arm. there is so much blood', 'I feel cold. is that normal after a bite?', 'wrapped it in a towel. the towel is red now', 'do not tell my mum. it bit me {where}', 'how long do I have. does anyone know'],
  [EV.Cured]: ['they say I am clear. I can go home', 'the ward let me out. I am still me', 'discharged. never biting my nails again', 'the doctors fixed me. hug your medics', 'the nurse said I was lucky. I believe her', 'walked out of the ward on my own two feet'],
  [EV.Gawk]: ['police everywhere {where}, going to look', 'what is going on {where}?', 'everyone is filming something {where}', 'big crowd {where}. cannot see a thing', 'half the street is out {where} with their phones up', 'something happened {where}. nobody will say what', 'went to look {where}. wish I had brought snacks'],
  [EV.Shop]: ['shopping done', 'queue at the shop was fine today', 'got the last loaf', 'prices are up again', 'fridge restocked. feeling like an adult', 'bought vegetables. will watch them rot as usual', 'the shopkeeper remembered my name. small win', 'went in for milk. came out with everything but milk'],
  [EV.Called]: ['called the police. they said someone is coming', 'on hold with the police at {hour}. great', 'the line was busy for ten minutes', 'told the police everything. now we wait', 'they asked me to describe it. how do you describe THAT', 'first time calling the police in my life', 'the operator sounded more scared than me'],
  [EV.Shot]: ['shots {where}. an officer put one down', 'they are shooting {where}', 'gunfire {where}. stay low', 'the police are not asking questions any more', 'three shots {where} then nothing. is nothing good?', 'an officer just fired {where}. I felt it in my chest'],
  [EV.Pickup]: ['the medics have me. going to the hospital', 'on a stretcher. the {job} thing can wait', 'in an ambulance. the siren is so loud from inside', 'they strapped me down. says it is procedure'],
  [EV.Arrived]: ['at work. {hour} and already tired', 'another day as a {job}', 'made it to work on time for once', 'coffee first. then {job} things', '{hour} and the inbox is already full', 'clocked in at {hour}. soul arrives later', 'new week same {job}', 'someone took my mug. this is war', 'first one in. the kettle is mine'],
  [EV.Breach]: ['THEY ARE THROUGH THE WALL', 'the wall just gave way. they are inside', 'they came through the wall like it was paper', 'nowhere is safe. not even behind walls'],
  [EV.Hungry]: ['nothing in the fridge. going out', 'hungry. the fridge is bare', 'stomach is louder than the sirens', 'off to find something to eat', 'the cupboard has one tin and it is beans again', 'dinner is whatever the shop has left'],
  [EV.Loot]: ['took what I needed. not proud', 'the shop was open. nobody there. I took food', 'I left money on the counter. I think that counts', 'nobody is coming to open the shop anyway', 'I will pay it back when this is over. I will', 'carried out what I could hold. sorry'],
  [EV.Looted]: ['someone broke in and cleared our fridge', 'we have been burgled. the food is gone', 'they even took the ketchup', 'came home to an empty fridge and a broken door'],
  [EV.Starving]: ['I have not eaten in two days', 'so hungry I cannot think', 'everything smells like food. nothing is', 'too weak to queue', 'drank water to feel full. it does not work', 'dreamt about bread. woke up worse'],
  [EV.Arrested]: ['arrested. for FOOD', 'in the back of a police car', 'they cuffed me in front of the neighbours', 'one phone call and I am posting instead'],
  [EV.Armed]: ['they gave me a rifle. me, a {job}', 'called up. armed. going home to guard the door', 'never held a gun before today', 'they showed me the safety catch and sent me home'],
  [EV.Raided]: ['got a rifle from the station. nobody stopped me', 'the armory is open to anyone now', 'the station door was wide open', 'took one for me and one for my neighbour'],
  [EV.RaidEmpty]: ['the rack is bare. nothing left', 'ran all the way to the station for nothing', 'too late. the armory is cleaned out', 'everyone had the same idea first'],
  [EV.CivShot]: ['I shot one. my hands will not stop shaking', 'one less {where}', 'it was them or me', 'I did not think I could do it. I did'],
  [EV.Paid]: ['payday', 'paid. rent is still rent', 'wages in. gone by friday', 'treating myself to something nice', 'paid and already negotiating with my landlord', 'the wage arrived. the bills arrived faster', 'rich until tuesday'],
  [EV.Broke]: ['card declined. cash gone. now what', 'cannot afford a meal', 'counting coins at the till', 'wallet is just for decoration now', 'checked the sofa for coins. found a button', 'the till said no. the till is right'],
  [EV.Crook]: ['if they will not sell it I will take it', 'done asking nicely', 'rules are for people who have eaten', 'nobody is watching the shops any more'],
  [EV.Haul]: ['harvest delivered to the shop', 'forty meals dropped at the shop. back aches', 'the crop came in well this time', 'loaded the shop shelves myself'],
  [EV.Break]: ['the guards are gone. walking out', 'out of the prison. heading home', 'the gate was just open', 'free. not how I pictured it'],
  [EV.Witness]: ['just saw a crime {where}. going home', 'heard it happen {where}. shaking', 'do not walk alone {where}', 'I saw everything. I wish I had not', 'someone just got robbed {where}. in daylight', 'keep your doors locked. I mean it. {where}'],
  [EV.Collapse]: ['chest... cannot breathe', 'something is wrong with my heart', 'everything went dark for a second', 'my arm has gone numb'],
  [EV.Revived]: ['a medic brought me back. I owe them everything', 'I was gone for a moment, they say', 'woke up to a stranger pounding on my chest', 'second chance. not wasting it'],
  [EV.Lost]: ['we lost a patient in the ward tonight', 'had to put one down. they were a person an hour ago', 'some shifts you do not forget', 'we did everything we could'],
  [EV.Scavenged]: ['took a rifle off a body. forgive me', 'there was a gun by the body. it is mine now', 'they did not need it any more', 'picked up a rifle and a bad feeling'],
  [EV.Rescue]: ['the army is here! going out to them', 'soldiers {where}. we are saved', 'trucks! real army trucks {where}', 'helicopters overhead. finally', 'never been so glad to see a uniform {where}', 'they came. they actually came'],
  [EV.Fired]: ['THE SOLDIERS ARE SHOOTING PEOPLE', 'they are not here to save us. they shot {first}', 'they are shooting at anything that moves', 'do not go to the soldiers. do NOT', 'they shot a man with his hands up {where}', 'the army is not checking who is bitten. run'],
  [EV.Fire]: ['fire {where}! smoke over the roofs', 'something is burning {where}', 'the whole street smells of smoke {where}', 'flames {where}. where is the brigade?', 'fire {where} and it is spreading fast', 'get out get out get out. fire {where}', 'my eyes are streaming. smoke everywhere {where}', 'the alarm did not even go off {where}', 'ash is falling like snow {where}', 'you can see the glow from here. it is {where}', 'everyone is just standing and watching it burn {where}'],
  [EV.Doused]: ['pulled someone out of the flames. they will live', 'put a person out. a person', 'my hands are still shaking from the heat', 'one more out alive'],
  [EV.Rebuilt]: ['wall mended. good as new', 'another repair done', 'bricks, mortar, done', 'you would never know there was a hole', 'measured twice, cut once, fixed', 'patched it up. someone will break it by friday'],
  [EV.FireCall]: ['called the fire brigade', 'the brigade says they are on the way', 'told them the address twice', 'I can hear the engine coming', 'never thought I would dial that number', 'they asked if anyone is inside. I do not know'],
}
export const MOOD = {
  calm: ['quiet day', 'nice weather for it', 'thinking about dinner', 'the {job} life', 'nothing ever happens here', 'coffee tastes better outside', 'the park is nice this time of day', 'early night tonight', 'someone tell me it is friday', 'walked the long way home', 'my neighbour is learning the trumpet. send help',
    // And the rest of what people post when nothing is wrong.
    'just saw a pigeon steal a whole sandwich. respect', 'my {job} era is going terribly, thanks for asking', 'normalise leaving work at {hour}', 'i am once again asking the fridge for a snack it does not have', 'made eye contact with a stranger {where}. moving cities', 'nobody: absolutely nobody: me: opening the fridge again', 'it is {hour} and i have done nothing. iconic', 'petition to make the park bigger and mondays smaller', 'the vending machine ate my coin. this is my villain origin story', 'not to be dramatic but this is the best sandwich of my life', 'sat on the sofa for five minutes. it is now three hours later', 'my bunk mate snores in a language i do not speak', 'rate my desk: one out of ten, it is just a desk', 'why is it called rush hour when nobody moves', 'waved at someone who was not waving at me. deleting myself', 'the copier knows when you are in a hurry. it KNOWS', 'day 400 of nothing happening in this town. love it here', 'i could survive a zombie apocalypse. anyway the shop is far so i am staying in', 'if a zombie showed up i would simply say no thank you', 'me explaining to my plant why i forgot to water it again', 'bought a plant. named it. it is already dying', 'the bus was on time and I do not know how to feel', '{hour} and I have achieved nothing. perfect', 'saw a dog {where}. best part of my day', 'my neighbour is learning the trumpet. pray for me', 'is it too early for lunch. asking as a {job}', 'cleaned the whole flat. will not happen again this year', 'someone left a sofa {where}. tempted', 'rain later, apparently. have not owned an umbrella since 2019', 'found money in an old coat. today I am a king', 'the queue at the cafe is a lifestyle now', 'overheard a great argument {where}. no context. ten out of ten'],
  worried: ['is it true about the bites?', 'keeping the door locked tonight', 'everyone looks nervous {where}', 'heard sirens again', 'my cousin says the hospital is full', 'not letting the kids out today', 'stocking up, just in case', 'the streets are emptier than usual {where}', 'did anyone else hear screaming?', 'the shop shelves look thinner than last week', 'nobody on my street is saying good morning any more', 'charged every battery in the house. just in case', 'they say it is nothing. they always say it is nothing', 'checked the locks three times. going for a fourth'],
  doom: ['is anyone still out there?', 'we are not going to make it', 'if you read this, stay inside', 'it is so quiet now', 'the lights are still on. for now', 'barricaded the door with the wardrobe', 'I can hear them outside', 'day whatever. still here', 'tell my family I tried', 'wrote my name on my arm. in case', 'the street lamps came on and nobody is under them', 'we take turns sleeping now', 'I miss being bored', 'counted the tins again. same number. smaller every time'],
  rifles: ['there are rifles in every other house now', 'heard shots all night. ours, I hope', 'my neighbour sleeps with a rifle on the porch', 'everyone is armed and nobody is calm', 'the bloke next door has never held a rifle and it shows', 'we nod at each other over our guns now. neighbours'],
} as const

// `text` is the post in English; the line it was made from and what filled it are kept so the page can say it in another language.
// Not in the spec: a post ends in an emoji this often, drawn from those that suit how it feels.
export const EMOJI_P = 0.4
export const EMOJI = {
  plain: ['🙂', '👍', '✨', '😌', '🙃'], glad: ['😊', '🎉', '🙌', '💪', '😁', '🥳'], afraid: ['😱', '😨', '😰', '🏃', '💀', '🧟'],
  sad: ['😢', '😞', '💔', '🥺', '😔'], hungry: ['🍞', '😩', '🥫', '😫'], angry: ['😠', '😤', '🤬', '👊'], fire: ['🔥', '🚒', '😱', '💨'],
  hurt: ['🚑', '😵', '🩹', '💉'], armed: ['🔫', '😬', '🛡️'], work: ['☕', '💼', '😴', '🥱'], money: ['💸', '💰', '🤑'], watch: ['👀', '📸', '😮'],
} as const
const EV_FEEL: Partial<Record<number, keyof typeof EMOJI>> = {
  [EV.Scared]: 'afraid', [EV.Bitten]: 'hurt', [EV.Cured]: 'glad', [EV.Gawk]: 'watch', [EV.Shop]: 'plain', [EV.Called]: 'afraid', [EV.Shot]: 'afraid',
  [EV.Pickup]: 'hurt', [EV.Arrived]: 'work', [EV.Breach]: 'afraid', [EV.Hungry]: 'hungry', [EV.Loot]: 'sad', [EV.Looted]: 'angry', [EV.Starving]: 'hungry',
  [EV.Arrested]: 'angry', [EV.Armed]: 'armed', [EV.Raided]: 'armed', [EV.RaidEmpty]: 'sad', [EV.CivShot]: 'armed', [EV.Paid]: 'money', [EV.Broke]: 'sad',
  [EV.Crook]: 'angry', [EV.Haul]: 'glad', [EV.Break]: 'glad', [EV.Witness]: 'afraid', [EV.Collapse]: 'hurt', [EV.Revived]: 'glad', [EV.Lost]: 'sad',
  [EV.Scavenged]: 'armed', [EV.Rescue]: 'glad', [EV.Fired]: 'afraid', [EV.Fire]: 'fire', [EV.Doused]: 'glad', [EV.Rebuilt]: 'glad', [EV.FireCall]: 'fire',
}
const MOOD_FEEL = { calm: 'plain', worried: 'afraid', doom: 'sad', rifles: 'armed' } as const
const SEEN_FEEL = {
  zombieShot: 'watch', zombieStarved: 'watch', shot: 'afraid', gunned: 'angry', murdered: 'afraid', starved: 'sad', heart: 'sad', eaten: 'afraid',
  burned: 'fire', body: 'sad', fire: 'fire', fieldFire: 'fire', parkFire: 'fire', zombie: 'afraid',
} as const

// What someone idle says of what they can see from where they stand: a body (by how it died), a fire, a zombie.
export const SEEN = {
  zombieShot: ['one of those things is lying dead {where}. shot through', 'stepped around a dead one {where}. it still looks angry', 'someone put one down {where}. good', 'do they stay dead? this one {where} has not moved. I checked twice', 'a dead one {where}. it used to be somebody', 'a dead one {where} with a hole in its head. clean shot'],
  zombieStarved: ['found one {where} just... withered. nothing left of it', 'they starve too. there is a dried-up one {where}', 'a thin dead one {where}. so they do run out'],
  shot: ['there is a body {where}. bullet wounds', 'someone was shot {where}. nobody has covered them', 'walked past a body {where}. I did not look at the face', 'a person, shot, just left {where}', 'there is a shoe next to the body {where}. just one'],
  gunned: ['the soldiers left bodies {where}. people. not those things', 'they were shot by the army {where}. hands still up', 'uniforms did this. bodies {where}'],
  murdered: ['a murder {where}. the body is still warm', 'someone killed a neighbour {where}. over food, they say', 'there is a body {where} and it was not the dead that did it', 'police tape and a sheet {where}. I knew them'],
  starved: ['someone starved to death {where}. in this town', 'a body {where}, thin as paper. nobody brought food', 'they died hungry {where}. the shop is two streets away', 'found my neighbour {where}. they had not eaten in days', 'they were alone in there {where}. for days'],
  heart: ['someone collapsed {where} and the medics came too late', 'an old man died {where}. his heart, they think', 'a body {where}, no wounds. just gone'],
  eaten: ['what is left of someone {where}. do not look', 'they ate them. there is a body {where} and it is not whole', 'I am going to be sick. the body {where}', 'bite marks everywhere on the body {where}', 'I recognised the coat. that is all {where}'],
  burned: ['a burnt body {where}. I can still smell it', 'someone did not get out of the fire {where}', 'all black. you cannot tell who it was {where}', 'the fire took someone {where}. the brigade was too late'],
  body: ['there is a body {where}. just lying there', 'nobody is collecting the dead {where}', 'saw my first body today {where}', 'someone put a blanket over the body {where}. it is too short'],
  fire: ['standing {where} watching a building burn', 'the heat {where} is unreal. stay back', 'windows popping {where}. the roof will go next', 'filmed the fire {where}. my hands smell of smoke', 'whose place is that burning {where}?', 'ash falling like snow {where}', 'the fire {where} is eating the whole block', 'you can feel it on your face from across the road {where}'],
  // A fire in the open: a farm's crop, and a park.
  fieldFire: ['the crop is on fire {where}. the whole field', 'a year of work going up in smoke {where}', 'the field is burning {where} and the wind is not helping', 'even the scarecrow is on fire {where}', 'fire running through the rows {where} faster than I can'],
  parkFire: ['the park is on fire {where}. the trees are going up like matches', 'someone tell me why the park is burning {where}', 'our bench. the fire got our bench {where}', 'smoke over the green {where}. the grass is just gone'],
  zombie: ['one of them is right there {where}. it has not seen me', 'it walks wrong. you can tell from far off {where}', 'hiding {where}. I can hear it breathing. do they breathe?', 'watched one bump into a door for a minute {where}', 'they are slower than I thought and worse than I thought {where}', 'that was my bus driver {where}. it is not him any more', 'it is just standing {where}. swaying. waiting', 'it used to be the postman. I know that walk {where}'],
} as const
// How far off a body or a fire is noticed, how far a zombie, and how often what is seen is what gets posted.
export const SEE_R = 6
export const SEE_ZOMBIE_R = 10
export const SEEN_P = 0.75

// What a place in the road begins with, before the street's name.
export const ON_STREET = 'on '
export type Post = { slot: number; text: string; tick: number; line: string; where: string; job: string; first: string; hour: number; shout: boolean; emoji: string }

function whereOf(sim: Sim, i: number): string {
  const { tile, rooms } = sim.city
  const c = sim.pos[i], r = roomAt(sim.city, c)
  // In the road, by its name: "on Oak Street".
  const street = streetAt(sim.city, c)
  if (street) return `${ON_STREET}${street}`
  if (tile[c] === T.Ground) return 'in the street'
  if (r < 0) return 'at the door'
  if (r === sim.home[i]) return 'at home'
  const kind = rooms[r].kind
  return kind === K.Shop ? 'in a shop' : kind === K.Farm ? 'in the fields' : kind === K.Hospital ? 'in the hospital' : 'at work'
}

// The nearest thing in sight worth a post, as a key of SEEN, or null.
function witness(sim: Sim, slot: number): keyof typeof SEEN | null {
  const { tile, id, rooms } = sim.city
  const c = sim.pos[slot], cx = c % W, cy = Math.floor(c / W)
  let seen: keyof typeof SEEN | null = null, least = Infinity
  for (let y = Math.max(0, cy - SEE_R); y <= Math.min(H - 1, cy + SEE_R); y++) for (let x = Math.max(0, cx - SEE_R); x <= Math.min(W - 1, cx + SEE_R); x++) {
    const n = y * W + x, far = (x - cx) ** 2 + (y - cy) ** 2
    if (far >= least || (!sim.body[n] && !sim.fire[n]) || !ray(sim, c, n, false)) continue
    least = far
    if (!sim.body[n]) { seen = tile[n] !== T.Field ? 'fire' : rooms[id[n]].kind === K.Park ? 'parkFire' : 'fieldFire'; continue }
    const b = sim.body[n] - 1, cause = sim.cause[b], shot = cause === CAUSE.Shot || cause === CAUSE.Executed
    if (cause === CAUSE.Burned) seen = 'burned'
    else if (sim.was[b] === A.Zombie) seen = cause === CAUSE.ZombieStarved ? 'zombieStarved' : 'zombieShot'
    else seen = shot ? 'shot' : cause === CAUSE.Gunned ? 'gunned' : cause === CAUSE.Murdered ? 'murdered' : cause === CAUSE.Starved ? 'starved'
      : cause === CAUSE.Heart ? 'heart' : cause === CAUSE.Eaten ? 'eaten' : 'body'
  }
  return seen ?? (nearest(sim, c, SEE_ZOMBIE_R, true) !== NONE ? 'zombie' : null)
}

// The post an event makes, or null: by the dice, and never from a zombie, the dead or a criminal.
export function postFor(sim: Sim, ev: number, slot: number, roll: () => number): Post | null {
  if (slot < 0 || roll() >= POST_P[ev]) return null
  const kind = sim.kind[slot]
  if (kind === A.Zombie || kind === A.None || (sim.crook[slot] === 2 && (ev === EV.Loot || ev === EV.Scavenged))) return null
  let lines = LINES[ev], feel: keyof typeof EMOJI = EV_FEEL[ev] ?? 'plain'
  if (ev === EV.Mood) {
    const doom = sim.rank >= DOOM_RANK || sim.fear >= DOOM_FEAR
    const seen = roll() < SEEN_P ? witness(sim, slot) : null
    const mood = doom ? (sim.tally[EV.Armed] + sim.tally[EV.Raided] > 0 && roll() < 0.5 ? 'rifles' : 'doom') : sim.outbreak ? 'worried' : 'calm'
    lines = seen ? SEEN[seen] : MOOD[mood]
    feel = seen ? SEEN_FEEL[seen] : MOOD_FEEL[mood]
  }
  if (!lines) return null
  const hour = Math.floor(hourOf(sim.tick))
  const line = lines[Math.floor(roll() * lines.length)]
  const where = whereOf(sim, slot), job = jobTitle(sim, slot), first = firstName(sim, slot)
  let text = line.replace('{where}', where).replace('{job}', job).replace('{first}', first).replace('{hour}', `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`)
  const shout = URGENT.has(ev) && roll() < SHOUT_P[sim.rank]
  if (shout) text = `${text.toUpperCase()}!!!`
  // An emoji on the end, now and then, to suit what is said.
  const emoji = roll() < EMOJI_P ? EMOJI[feel][Math.floor(roll() * EMOJI[feel].length)] : ''
  if (emoji) text = `${text} ${emoji}`
  return { slot, text, tick: sim.tick, line, where, job, first, hour, shout, emoji }
}
