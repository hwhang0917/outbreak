import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NONE, generate } from './city.ts'
import { postFor } from './feed.ts'
import { fullName, handle, jobTitle } from './identity.ts'
import { NEWS_EVERY, createDesk, look } from './news.ts'
import { A, CAUSE, DAY_TICKS, EV, POLICE, createSim, step, turn } from './sim.ts'
import { seedOutbreak } from './zombie.ts'
import { FORCE_AGE, isOld } from './state.ts'

test('identity is a function of the seed and the slot, and survives the turn', () => {
  const a = createSim(generate(1, 300)), b = createSim(generate(1, 300)), c = createSim(generate(2, 300))
  assert.equal(fullName(a, 5), fullName(b, 5))
  assert.equal(handle(a, 5), handle(b, 5))
  assert.notEqual([0, 1, 2, 3, 4, 5].map(i => fullName(a, i)).join(), [0, 1, 2, 3, 4, 5].map(i => fullName(c, i)).join())
  const cop = a.kind.indexOf(A.Police)
  assert.equal(jobTitle(a, cop), 'police officer')
  const name = fullName(a, cop)
  turn(a, cop)
  assert.equal(fullName(a, cop), name)
  assert.equal(jobTitle(a, cop), 'zombie, was a police officer')
  assert.ok(POLICE > 0)
})

test('a handle ends in the year of birth, and only the old are retired', () => {
  const sim = createSim(generate(1, 300))
  for (let i = 0; i < sim.n; i++) {
    assert.ok(handle(sim, i).endsWith(String(2026 - sim.age[i]).slice(-2)), handle(sim, i))
    if (sim.kind[i] === A.Police) assert.ok(sim.age[i] >= FORCE_AGE[0] && sim.age[i] <= FORCE_AGE[1])
    if (sim.work[i] === NONE && sim.kind[i] === A.Civ && !sim.builder[i]) assert.equal(jobTitle(sim, i) === 'retired', isOld(sim.age[i]))
  }
})

test('zombies and the dead never post, and the placeholders are all filled', () => {
  const sim = createSim(generate(1, 300))
  const always = (): number => 0
  for (let ev = 0; ev < sim.tally.length; ev++) {
    const post = postFor(sim, ev, 0, always)
    if (post) assert.ok(!/[{}]/.test(post.text), post.text)
  }
  assert.ok(postFor(sim, EV.Bitten, 0, always))
  assert.equal(postFor(sim, EV.Turned, 0, always), null, 'the turn is never posted')
  turn(sim, 0)
  assert.equal(postFor(sim, EV.Bitten, 0, always), null)
  assert.equal(postFor(sim, EV.Callup, -1, always), null, 'the station tells its own')
})

test('a quiet day gets its filler and no alarm; the first bite and the first turn are told once', () => {
  const sim = createSim(generate(1, 300), { firefighters: 0 })
  const desk = createDesk(sim)
  const day: string[] = []
  for (let k = 1; k <= DAY_TICKS; k++) { step(sim); if (k % NEWS_EVERY === 0) { const h = look(desk, sim); if (h) day.push(h) } }
  assert.equal(desk.samples.length, 24)
  assert.ok(!day.some(h => /\bbites?\b|\bturn(ing|ed)?\b|Danger|EMERGENCY/.test(h)), day.join(' | '))
  assert.ok(day.length >= 1 && day.length <= 12, day.join(' | '))

  seedOutbreak(sim, 2)
  const after: string[] = []
  for (let k = 1; k <= DAY_TICKS / 2; k++) { step(sim); if (k % NEWS_EVERY === 0) { const h = look(desk, sim); if (h) after.push(h) } }
  assert.equal(after.filter(h => h.startsWith('The bitten are turning')).length <= 1, true)
  assert.equal(after.filter(h => h.startsWith('First bite')).length <= 1, true)
  assert.ok(after.length > 0)
})

test('every post line, place and headline has its Korean', async () => {
  const { hasKorean } = await import('../i18n.ts')
  const { LINES, MOOD, SEEN } = await import('./feed.ts')
  const { FILLER } = await import('./news.ts')
  const { readFileSync } = await import('node:fs')
  // The headlines are written where they are chosen: read them out of the desk's own source.
  const source = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8')
  const headlines = [...source('./news.ts').split('export function look')[1].matchAll(/'([A-Z][^']{8,})'/g)].map(m => m[1])
  const places = [...source('./feed.ts').split('function whereOf')[1].split('\n}\n')[0].matchAll(/'([a-z ]{4,})'/g)].map(m => m[1])
  assert.ok(headlines.length > 30 && places.length === 7, `${headlines.length} headlines, ${places.length} places`)
  const all = [...Object.values(LINES).flat(), ...Object.values(MOOD).flat(), ...Object.values(SEEN).flat(), ...FILLER, ...headlines, ...places]
  assert.deepEqual(all.filter(line => !hasKorean(line as string)), [])
  // And every headline has its story, with its Korean.
  const { DETAIL } = await import('./news.ts')
  assert.deepEqual([...FILLER, ...headlines].filter(line => !DETAIL[line] || !hasKorean(DETAIL[line])), [])
})

test('someone idle posts of the body they can see, by how it died', async () => {
  const { SEEN } = await import('./feed.ts')
  const sim = createSim(generate(1, 300))
  const c = sim.pos[0]
  // A starved neighbour lies on the next cell.
  sim.kind[1] = A.None; sim.was[1] = A.Civ; sim.cause[1] = CAUSE.Starved; sim.pos[1] = c + 1; sim.body[c + 1] = 2
  const post = postFor(sim, EV.Mood, 0, () => 0)
  assert.ok(post && (SEEN.starved as readonly string[]).includes(post.line), String(post?.line))
})

test('the quiet-day stories come in an order of the city\'s own, none twice before all are told', async () => {
  const { FILLER, filler } = await import('./news.ts')
  const firsts = new Set<string>()
  for (let seed = 1; seed <= 40; seed++) {
    const run = Array.from({ length: FILLER.length }, (_, turn) => filler(seed, turn))
    assert.equal(new Set(run).size, FILLER.length, `seed ${seed} repeats a story`)
    firsts.add(run[0])
  }
  assert.ok(firsts.size > FILLER.length / 2, `only ${firsts.size} different openers over 40 cities`)
})

test('every street has a name, a post from the road says which, and only a street\'s name reads as one', async () => {
  const { streetAt, streetNames } = await import('./streets.ts')
  const { streetText } = await import('../i18n.ts')
  const sim = createSim(generate(1, 300))
  const names = streetNames(sim.city)
  assert.equal(names.length, sim.city.segs.length)
  // (But for a cottage's lane, which is of the street it leaves.)
  const { isLane } = await import('./city.ts')
  const streets = names.filter((_, k) => !isLane(sim.city.segs[k]))
  assert.equal(new Set(streets).size, streets.length, 'no two alike')
  const walker = Array.from({ length: sim.n }, (_, i) => i).find(i => sim.kind[i] === A.Civ)!
  const road = sim.city.buildings[0].anchor
  sim.crowd[sim.pos[walker]]--
  sim.pos[walker] = road
  sim.crowd[road]++
  const post = postFor(sim, EV.Scared, walker, () => 0)!
  assert.equal(post.where, `on ${streetAt(sim.city, road)}`)
  assert.equal(streetText(names[0]), names[0])
  assert.equal(streetText('at home'), null)
})
