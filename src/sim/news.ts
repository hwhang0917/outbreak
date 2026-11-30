// The news desk (docs/spec.md §12.3): once an hour it tallies the hour's events and may
// issue one headline, the first that applies in the order below. It also keeps the hourly
// counts the report draws.

import { K, NONE, T } from './city.ts'
import { buildingOf } from './fire.ts'
import { streetAt } from './streets.ts'
import { DANGER_NAME } from './police.ts'
import { hash } from './rng.ts'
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
  'Stray dog adopted by the police station', 'Record turnout at the allotment show', 'Bus timetable to change again', 'Care home choir wins regional prize', 'Fire brigade rescues kite from tree', 'Pothole on the high street turns one year old', 'Hospital opens a new waiting room', 'Shopkeepers report a run on umbrellas', 'Prison garden yields its first carrots', 'Office workers vote on the best vending machine', 'Town clock found to be four minutes fast', 'Students campaign for longer lunch', 'Farmers hold annual scarecrow contest', 'New bench unveiled in the park',
  'Man loses argument with self-checkout, vows return', 'Local goose appoints itself traffic warden', 'Office microwave queue reaches the stairs', 'Resident wins nothing in raffle for ninth year', 'Cafe introduces a larger size of small coffee', 'Survey finds most residents "fine, thanks"', 'Man who said he would be five minutes still not back', 'Pigeon enters library, borrows nothing', 'Neighbours agree hedge is "about the right height"', 'Council installs sign warning of other sign', 'Queue forms for no clear reason, grows', 'Expert confirms it is "a bit chilly for the time of year"',
  'Town clock found to be four minutes fast since 1987', 'Allotment society splits over the correct way to grow leeks', 'Lost glove on railing enters third week', 'Shop sells out of umbrellas minutes after rain begins', 'Care home residents beat college team at quiz night', 'Pigeon rides bus three stops, alights at park', 'Office declares printer "haunted", requests new one', 'Restaurant adds soup of the day; it is the same soup', 'Farmer reports scarecrow missing, crows unbothered', 'Police reunite toddler with balloon', 'Fire station open day ends with everyone slightly wet', 'Street named tidiest in district for second year', 'College study finds mornings "too early"', 'Hospital canteen pudding voted best in town',
] as const

// What the news window prints under a headline: a line or two of the story, the same for every wording of it.
const STORIES: [string[], string][] = [
  [['QUARANTINE'], 'The army has sealed the city. No one goes in, no one comes out. This station is going off the air.'],
  [['No survivors'], 'There is no one left to read this.'],
  [['EMERGENCY BROADCAST: stay indoors, bar your doors, help is not coming'], 'The dead outnumber the living. Do not open your door to anyone. Keep quiet and keep the lights off.'],
  [['Danger rises: {0}'], 'The police have raised the alert after the latest reports. Residents are asked to stay where they are.'],
  [['Danger eases: {0}'], 'The police have lowered the alert. Officers remain on the streets for now.'],
  [['Horde breaks through a wall', 'Wall falls: the dead pour through'], 'A crowd of the infected wore down a wall by weight of numbers. Walls can no longer be counted on.'],
  [['Prison break: inmates walk out as the guards fall'], 'With too few guards left on the block, the cells stand open. The public is warned not to approach anyone in prison clothes.'],
  [['Mob breaks into the police armory'], 'Residents forced the armory door and took rifles from the racks. The station could not hold them back.'],
  [['Police call up the men of the district: report to the station'], 'Every able man is to collect a rifle at the station and return home to guard his door.'],
  [['The call-up is over'], 'The racks are empty or the danger has passed. No more rifles will be handed out.'],
  [['First bite reported: victim "attacked by a stranger"'], 'The victim says the attacker did not speak and did not stop. Police are treating it as an assault.'],
  [['The bitten are turning, doctors confirm'], 'Patients with bite wounds become violent within minutes. Anyone bitten should go to the hospital at once.'],
  [['Starvation toll reaches {0}'], 'Shops are bare and fridges are empty. The council has no food left to give out.'],
  [['Murder in the street: toll now {0}'], 'A resident was killed in the open. Police are looking for an armed suspect.'],
  [['Rifle stolen from the police armory overnight'], 'A thief slipped past the desk while the station slept. The weapon has not been recovered.'],
  [['Heart attack toll reaches {0}'], 'Medics say they are reaching collapses too late. Call as soon as someone falls.'],
  [['Fire claims a life: toll now {0}'], 'The brigade could not reach everyone in time. Leave a burning building at once.'],
  [['Park on fire: trees go up in flames', 'Fire sweeps the park; brigade called to the green'], 'The grass and the trees caught within minutes. Residents are asked to keep off the green until the brigade has it out.'],
  [['Fields ablaze: fire sweeps through a farm', 'Crop fire: smoke rises over the farmland'], 'The fire ran from row to row through the standing crop. Farm hands got out to the road; the field will have to be dug over and sown again.'],
  [['Fire breaks out; brigade called', 'Blaze reported: engines on their way', 'Smoke over the rooftops as fire takes hold', 'Fire on {0}; brigade called', 'Blaze on {0}: engines on their way', 'Smoke over {0} as fire takes hold'], 'Firefighters are on their way. Neighbours have gathered outside to watch.'],
  [['Police make {0} arrests in an hour'], 'The holding cells are filling up. Those caught face days in the prison.'],
  [['Looting spreads across the city', 'Shops stripped as looters roam', 'Break-ins reported in every district'], 'Unstaffed shops and empty homes are being emptied. Police say they cannot be everywhere.'],
  [['Police fire {0} shots in an hour'], 'Officers are shooting the infected on sight. Keep away from police lines.'],
  [['Residents take up rifles', 'Armed residents guard their doors'], 'Rifles from the station are now in private hands across the district.'],
  [['Residents open fire in the streets', 'Gunfire between the houses as residents fight back'], 'Armed residents are shooting the infected from their doorsteps. Stray rounds are a danger to everyone.'],
  [['Hunger: hundreds leave home for food', 'Empty fridges drive hundreds into the streets'], 'Families with nothing at home are heading for the shops, whatever the danger outside.'],
  [['Crime wave as the hungry turn to theft', 'Theft soars as food runs short'], 'People who have never broken the law are breaking into shops and homes for a meal.'],
  [['Fright grips the city after a spate of crime', 'Residents afraid to walk the streets'], 'Witnesses are hurrying home and staying there. Streets empty early.'],
  [['Purses empty: many cannot buy a meal', 'No money, no meal: residents go without'], 'With workplaces shut there are no wages. Shops are turning customers away.'],
  [['Shop shelves bare across the city', 'Nothing left to buy: shops run dry'], 'Deliveries from the farms have not kept up. Shopkeepers ask customers to take only what they need.'],
  [['Bite victim recovers in hospital', 'Ward discharges a bite patient, cured'], 'Doctors say early treatment makes the difference. The patient has gone home.'],
  [['Medics revive a collapsed pensioner', 'Heart stopped, then started: medics save a life'], 'A crew reached the patient within minutes and restarted the heart at the scene.'],
  [['The last zombie has fallen'], 'No infected remain in the city. Residents are coming out of their homes.'],
  [['Good harvest reaches the shops', 'Farm carts fill the shop shelves', 'Fresh produce arrives from the fields'], 'Farm workers have been hauling food into town all day. Shelves are full again.'],
  [['Council votes to repaint the benches'], 'The vote was seven to two. The colour is still to be decided.'],
  [['Mild and dry, say forecasters'], 'A good day to be outdoors, with light winds expected into the evening.'],
  [['Local eleven draw nil-nil again'], 'It is the fourth goalless game in a row. The manager called it "solid".'],
  [['Market stall wins prize for largest marrow'], 'The winning vegetable weighed more than the judge.'],
  [['Roadworks on the ring road to last "a little longer"'], 'No end date was given. Drivers are advised to be patient.'],
  [['Library extends opening hours'], 'Readers can now stay until eight in the evening on weekdays.'],
  [['Bake sale raises record sum for the care home'], 'Organisers thank everyone who baked, bought or simply ate.'],
  [['Missing cat found asleep in the fire station'], 'The cat had been living on the crew sofa for three days. Nobody minded.'],
  [['Park benches "more popular than ever", council says'], 'A count last week found most benches taken by noon.'],
  [['College announces new evening classes'], 'Courses begin next month. Places are limited.'],
  [['Farmers predict a bumper crop'], 'Good weather has the fields well ahead of last year.'],
  [['Cafe queue named longest in the district'], 'Regulars say the coffee is worth the wait.'],
  [['Street lamps to be repainted next spring'], 'The council promises the lights will stay on throughout.'],
  [['Local restaurant adds a third soup'], 'The cook describes it as "like the other two, but different".'],
  [['Police remind residents to lock their doors'], 'Officers say most break-ins come through an unlocked door.'],
  [['Quiet week expected, says everyone'], 'Nothing is planned and nothing is expected to happen.'],
  [['Stray dog adopted by the police station'], 'The dog has been given a desk and, staff say, a rank.'],
  [['Record turnout at the allotment show'], 'Forty kinds of tomato were entered. One was disqualified for being a pepper.'],
  [['Bus timetable to change again'], 'The council calls the changes "minor". Passengers call them something else.'],
  [['Care home choir wins regional prize'], 'The judges praised the volume in particular.'],
  [['Fire brigade rescues kite from tree'], 'The owner, aged six, described the crew as "very tall".'],
  [['Pothole on the high street turns one year old'], 'Residents marked the day with a small cake.'],
  [['Hospital opens a new waiting room'], 'It has more chairs than the old one and a plant.'],
  [['Shopkeepers report a run on umbrellas'], 'No rain is forecast. Nobody can explain it.'],
  [['Prison garden yields its first carrots'], 'The governor says they will be served on Sunday.'],
  [['Office workers vote on the best vending machine'], 'The one on the second floor won by a single can.'],
  [['Town clock found to be four minutes fast'], 'It has been for eleven years. It will be left as it is.'],
  [['Students campaign for longer lunch'], 'The college says it will think about it after lunch.'],
  [['Farmers hold annual scarecrow contest'], 'This year the winning entry scared two of the judges.'],
  [['New bench unveiled in the park'], 'It faces the old bench. Both were occupied by noon.'],
  [['Man loses argument with self-checkout, vows return'], 'The machine declined to comment. A human assistant was called twice.'],
  [['Local goose appoints itself traffic warden'], 'Three cars and one cyclist were held for several minutes without charge.'],
  [['Office microwave queue reaches the stairs'], 'Witnesses say one man reheated soup for a full six minutes.'],
  [['Resident wins nothing in raffle for ninth year'], 'He says he remains "quietly confident" about the tenth.'],
  [['Cafe introduces a larger size of small coffee'], 'It is the same size as the medium. The price is not.'],
  [['Survey finds most residents "fine, thanks"'], 'A minority described themselves as "not bad" and one as "can not complain".'],
  [['Man who said he would be five minutes still not back'], 'His tea has been described as "stone cold" by those at the scene.'],
  [['Pigeon enters library, borrows nothing'], 'Staff say it stayed for an hour in the quiet section and left without a word.'],
  [['Neighbours agree hedge is "about the right height"'], 'The dispute had run for eleven years. Both sides are said to be exhausted.'],
  [['Council installs sign warning of other sign'], 'A third sign is under consideration.'],
  [['Queue forms for no clear reason, grows'], 'By midday forty people had joined. Nobody at the front could say what it was for.'],
  [['Expert confirms it is "a bit chilly for the time of year"'], 'The finding is based on standing outside briefly.'],
  [['Town clock found to be four minutes fast since 1987'], 'Nobody had noticed. The council says it will be corrected "in due course".'],
  [['Allotment society splits over the correct way to grow leeks'], 'Two rival newsletters are now in circulation.'],
  [['Lost glove on railing enters third week'], 'Passers-by have started saying good morning to it.'],
  [['Shop sells out of umbrellas minutes after rain begins'], 'The shopkeeper described the day as "the best of the year".'],
  [['Care home residents beat college team at quiz night'], 'The deciding question was about a song from 1962.'],
  [['Pigeon rides bus three stops, alights at park'], 'The driver said it was "better behaved than most".'],
  [['Office declares printer "haunted", requests new one'], 'It has printed the same page forty times without being asked.'],
  [['Restaurant adds soup of the day; it is the same soup'], 'Regulars say they would not have it any other way.'],
  [['Farmer reports scarecrow missing, crows unbothered'], 'Police are not treating the disappearance as suspicious.'],
  [['Police reunite toddler with balloon'], 'An officer climbed a lamp post to reach it. Applause was reported.'],
  [['Fire station open day ends with everyone slightly wet'], 'The hose demonstration was described as "enthusiastic".'],
  [['Street named tidiest in district for second year'], 'Residents credit one man with a broom and strong opinions.'],
  [['College study finds mornings "too early"'], 'The researchers presented their findings at two in the afternoon.'],
  [['Hospital canteen pudding voted best in town'], 'Visitors have been seen arriving without anyone to visit.'],
]
export const DETAIL: Record<string, string> = {}
for (const [lines, detail] of STORIES) for (const line of lines) DETAIL[line] = detail

// The quiet-day story for a city's nth quiet day: the stories in an order of the city's own, by its seed, each told
// once before any comes round again. (The order is the list stepped through from a start by a stride with no
// factor in common with its length.)
const FILLER_SALT = 11
export function filler(seed: number, turn: number): string {
  const n = FILLER.length
  const start = Math.floor(hash(seed, 0, FILLER_SALT) * n)
  let stride = 1 + 2 * Math.floor(hash(seed, 1, FILLER_SALT) * (n >> 1))
  const shares = (a: number, b: number): boolean => { while (b) [a, b] = [b, a % b]; return a !== 1 }
  while (shares(stride, n)) stride = (stride + 2) % n || 1
  return FILLER[(start + turn * stride) % n]
}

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
  else if (d(EV.Blaze)) {
    // By where it still burns: a farm's crop and a park are stories of their own.
    const { tile, id, rooms } = sim.city
    const open = sim.blaze.find(c => tile[c] === T.Field)
    // A building's fire is told by the street it stands on, where it has one.
    const b = open === undefined && sim.blaze.length ? buildingOf(sim.city, sim.blaze[0]) : NONE
    const street = b === NONE ? null : streetAt(sim.city, sim.city.buildings[b].anchor)
    text = open === undefined ? street ? set(pick('Fire on {0}; brigade called', 'Blaze on {0}: engines on their way', 'Smoke over {0} as fire takes hold'), street)
      : pick('Fire breaks out; brigade called', 'Blaze reported: engines on their way', 'Smoke over the rooftops as fire takes hold')
      : rooms[id[open]].kind === K.Park ? pick('Park on fire: trees go up in flames', 'Fire sweeps the park; brigade called to the green')
        : pick('Fields ablaze: fire sweeps through a farm', 'Crop fire: smoke rises over the farmland')
  }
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
  else if (!sim.outbreak && every('filler', FILLER_HOURS)) text = filler(sim.city.seed, desk.turn++)

  desk.tally.set(sim.tally)
  desk.toll.set(sim.toll)
  desk.rank = sim.rank
  if (!text) return null
  const filled = text.replace(/\{(\d)\}/g, (_, k) => String(values[Number(k)]))
  desk.headlines.push({ tick: sim.tick, text: filled, line: text, values })
  return filled
}
