// Who someone is (docs/spec.md §2.4): name, handle, sex and job title, all derived from
// (seed, slot) and never stored, so nothing is lost when a slot changes kind.

import { K, NONE } from './city.ts'
import { hash } from './rng.ts'
import { isMale } from './armory.ts'
import { isCook } from './life.ts'
import { A, isOld, type Sim } from './state.ts'

const NAME_SALT = 2
const LAST_SALT = 3
const JOB_SALT = 4
const MEN = [
  'Adam', 'Ben', 'Carl', 'Dan', 'Eli', 'Finn', 'Gus', 'Hugo', 'Ivan', 'Jack', 'Karl', 'Leo', 'Max', 'Ned', 'Otto',
  'Paul', 'Quin', 'Ray', 'Sam', 'Tom', 'Ugo', 'Vic', 'Will', 'Xan', 'Yuri', 'Zack', 'Abe', 'Cole', 'Dean', 'Earl',
] as const
const WOMEN = [
  'Ada', 'Bea', 'Cleo', 'Dora', 'Eva', 'Faye', 'Gwen', 'Hana', 'Ivy', 'June', 'Kay', 'Lia', 'Mae', 'Nora', 'Olga',
  'Pia', 'Quinn', 'Rose', 'Sue', 'Tess', 'Una', 'Vera', 'Wren', 'Xena', 'Yoko', 'Zoe', 'Amy', 'Cara', 'Dee', 'Elle',
] as const
const LAST = [
  'Abbott', 'Baker', 'Carter', 'Dale', 'Ellis', 'Ford', 'Grant', 'Hale', 'Irwin', 'Jones', 'Keane', 'Lowe', 'Marsh', 'Nash',
  'Orr', 'Price', 'Quill', 'Reed', 'Stone', 'Tate', 'Usher', 'Vance', 'Ward', 'Yates', 'Zane', 'Ash', 'Bell', 'Cross',
  'Drake', 'Eaves', 'Frost', 'Gale', 'Hart', 'Ives', 'Judd', 'Kerr', 'Lake', 'Moss', 'North', 'Oakes',
] as const
const JOBS: Partial<Record<number, readonly string[]>> = {
  [K.Office]: ['accountant', 'clerk', 'analyst', 'manager', 'designer'],
  [K.Shop]: ['shopkeeper', 'baker', 'cashier'],
  [K.Cafe]: ['barista'],
  [K.Farm]: ['farmer', 'farmhand', 'grower'],
  [K.College]: ['student'],
  [K.Senior]: ['care nurse'],
}
const NO_JOB = ['homemaker', 'writer', 'between jobs'] as const
const RETIRED = 'retired'
// The year the city is in: a handle ends in the two digits of the year its owner was born.
const STORY_YEAR = 2026
const FORCE: Partial<Record<number, string>> = {
  [A.Police]: 'police officer', [A.Medic]: 'paramedic', [A.Guard]: 'prison guard', [A.Fire]: 'firefighter', [A.Soldier]: 'soldier',
}

const draw = <V>(list: readonly V[], seed: number, slot: number, salt: number): V => list[Math.floor(hash(seed, slot, salt) * list.length)]

export const firstName = (sim: Sim, i: number): string => draw(isMale(sim, i) ? MEN : WOMEN, sim.city.seed, i, NAME_SALT)
export const lastName = (sim: Sim, i: number): string => draw(LAST, sim.city.seed, i, LAST_SALT)
export const fullName = (sim: Sim, i: number): string => `${firstName(sim, i)} ${lastName(sim, i)}`
export const handle = (sim: Sim, i: number): string => `@${firstName(sim, i).toLowerCase()}_${lastName(sim, i).toLowerCase()}${String((STORY_YEAR - sim.age[i]) % 100).padStart(2, '0')}`
export const sexOf = (sim: Sim, i: number): string => isMale(sim, i) ? 'man' : 'woman'

// The job as it reads on a card: by the workplace, or the force; a zombie's is what they were.
export function jobTitle(sim: Sim, i: number): string {
  const kind = sim.kind[i] === A.Zombie || sim.kind[i] === A.None ? sim.was[i] : sim.kind[i]
  let job = FORCE[kind]
  if (!job) {
    const work = sim.work[i]
    if (sim.builder[i]) job = 'builder'
    else if (work !== NONE && sim.city.rooms[work].kind === K.Restaurant) job = isCook(sim, i) ? 'cook' : 'waiter'
    // With no work, the old are retired and nobody younger is.
    else if (work === NONE && isOld(sim.age[i])) job = RETIRED
    else job = draw(work === NONE ? NO_JOB : JOBS[sim.city.rooms[work].kind] ?? NO_JOB, sim.city.seed, i, JOB_SALT)
  }
  return sim.kind[i] === A.Zombie ? `zombie, was a ${job}` : job
}
