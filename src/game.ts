// The game's page: the New Game window, the clock and its speed, the tools, the feed and the news, the person
// card and the reports, and a paint only when a tick ran or the view changed.

import { H, K, NONE, O, PALETTE, PEOPLE, T, W, generate, isLane } from './sim/city.ts'
import {
  A, ACT, AWARE_TICKS, CAUSE, GUN, DAY_TICKS, FOOD_FULL, HEALTH, HUNGRY, MAX_POLICE, ZOMBIE_HEALTH, healthOf, POLICE, S, SCARE_MAX, STARVING,
  START_HOUR, TICKS_PER_HOUR, TICK_HZ, TIRED, TIRED_MAX, HIT, asleep, createSim, dayOf, demolish, hourOf, roomAt, step, turn as zombify, type Sim,
} from './sim/sim.ts'
import { MAX_SQUADS, SQUAD, SQUADS, dispatchArmy } from './sim/army.ts'
import { MAX_POSTS, POST_EVERY, postFor, type Post } from './sim/feed.ts'
import { ignite } from './sim/fire.ts'
import { firstName, fullName, handle, jobTitle, sexOf } from './sim/identity.ts'
import { FRIDGE_START, KITCHEN_LEFT, MEAL_PRICE, SHOP_CAP, staffed } from './sim/life.ts'
import { ARMS_PER_OFFICER } from './sim/armory.ts'
import { NEWS_EVERY, createDesk, look, type Headline, type Sample } from './sim/news.ts'
import { DANGER_NAME, MAX_CALLS } from './sim/police.ts'
import { place, seedOutbreak } from './sim/zombie.ts'
import { SIZE } from './sim/size.ts'
import { DEFAULT_SIZE, MAP_SIZES, type MapSize } from './sim/sizes.ts'
import { pendingStart, requestStart, type Start } from './store.ts'
import { dropGame, keepGame, keptGame, keptNote, loadOptions, saveOptions } from './store.ts'
import { restore, snapshot, type Save } from './sim/save.ts'
import { getLanguage, setLanguage, t, translatePage, type Language, detailText, headlineText, postText, streetText } from './i18n.ts'
import { streetNames } from './sim/streets.ts'
import license from '../LICENSE?raw'
import { ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, Heart, BatteryMedium, ChevronLeft, ChevronRight, Circle, Signal, Wifi, CircleQuestionMark, Dna, FastForward, Ghost, Newspaper, Pause, Play, RefreshCw, Skull, Smartphone, Star, Swords, Users, createElement, createIcons } from 'lucide'
import boring from 'boring-avatars-vanilla'
import { createScene } from './view/scene.ts'
import { preload } from './view/props.ts'
import { groundAt, pan, rotate, zoomAt, type View } from './view/iso.ts'

const SEED_MAX = 1e6
// Wheel travel that doubles or halves the zoom.
const WHEEL_DOUBLE = 300
// At 1x the city runs at an eighth of real time: a day in sixteen minutes. (The spec's 1x was four times that; it has
// twice been asked to be halved, a slower speed put in under the rest and all of them named one up, so this page's 4x is the spec's 1x.)
const PACE = 0.125
const SPEEDS = [0, 1, 2, 4, 8, 16, 32, 64] as const
// The speeds with a button and a digit key of their own (after the pause); the rest are in the row's menu.
const SPEEDS_SHOWN = 4
const SPEED_START = 1
// The keys that move the camera while held (how far across and down the screen), and how fast, in pixels a second.
const MOVE_KEY: Record<string, readonly [number, number]> = { w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] }
const MOVE_SPEED = 900
// The keys that open a modal window, and so shut it.
const MODAL_KEY: Record<string, string> = { k: 'deaths', m: 'army' }
const MAX_STEPS_PER_FRAME = 8
// A press that moves less than this many pixels is a click, not a drag.
const CLICK_SLOP = 4
// A click picks the person nearest it within this many cells.
const PICK_R = 1.5
// The zombie tool turns whoever is drawn within this many cells of the click; with nobody that near, it puts one down.
const TURN_R = 0.75
const FOLLOW_ZOOM = 4
// The furniture a click shows the stock of; and what the stock window's bars for a till and a household are full at.
const STOCKED = new Set<number>([O.Rack, O.RackShot, O.Fridge, O.Shelf, O.Counter, O.Stove])
const TILL_BAR = 500
// The feed: how far it is scrolled before the button back to the top shows, and how long a risen heart may last.
const FEED_TOP_AFTER = 120
const HEART_MS = 1000
// The bottom bar's line: how long a letter takes to appear, and how long the line stays before it fades.
const TYPE_MS = 28
const TICKER_MS = 14000
// How long a line on the bar is left, once typed, before what people are saying may replace it.
const READ_MS = 3500
// What the prison's own inmates are, by how dangerous.
const MENACE_NAME = ['', 'A petty offender.', 'A serious offender.', 'A dangerous offender.'] as const
// For the card's record: an inmate's rank, what a charge is for (by the sim's CRIME codes), and how a rifle was come by.
const MENACE_RANK = ['', 'petty', 'serious', 'dangerous'] as const
const CRIME_NAME = ['', 'looting a shop', 'burgling a home', 'raiding the armory', 'murder'] as const
const ARMED_HOW = ['', 'a call-up rifle', 'a rifle from the armory', 'a rifle off a body'] as const
// The armory's two weapons, in the colours of their racks.
const PISTOL_COLOUR = '#5f86c8'
const SHOTGUN_COLOUR = '#d77a2f'
const HOUSEHOLD_BAR = 10
// How long a warning stays on the screen.
const TOAST_MS = 3000
// Under this width the bottom bar drops the news and every speed goes into the row's menu.
const NARROW = '(max-width: 760px)'
// How often the game is put away while it runs; it is also put away as the page is hidden or left.
const AUTOSAVE_MS = 30_000
// How long a loading stage waits for the page to draw its notice before getting on with the work, frame or no frame.
const STAGE_WAIT_MS = 150
// The zoom a new game opens at, and the step of the population slider.
const ZOOM_START = 2
const POP_STEP = 100
// What a building is called on the map, by its kind; a home has no name.
const KIND_NAME: Partial<Record<number, string>> = {
  [K.Office]: 'Offices', [K.Shop]: 'Shop', [K.Farm]: 'Farm', [K.Station]: 'Police station', [K.Hospital]: 'Hospital', [K.College]: 'College',
  [K.Senior]: 'Care home', [K.Prison]: 'Prison', [K.FireStation]: 'Fire station', [K.Works]: 'Public works', [K.Park]: 'Park', [K.Cafe]: 'Cafe', [K.Restaurant]: 'Restaurant',
}
const SIZE_NAME: Record<MapSize, string> = { small: 'Small', medium: 'Medium', large: 'Large', xlarge: 'Extra large', huge: 'Huge' }
// A window opens this far from the screen's edges, the bars and the other windows.
const WIN_GAP = 8
const WIN_STEP = 12
const STARS = 5
// The card's coin bar is full at this many coins.
const COINS_FULL = 60
// A headline is dimmed when it is this many hours old.
const NEWS_OLD_HOURS = 3
// The jobs tab of the people window: the lines of work, each with its colour and the job titles that are of it (as
// the simulation names them), and how many ticks pass between one count and the next.
const JOB_LINES: [string, string, string[]][] = [
  ['Offices', '#6f9bd8', ['accountant', 'clerk', 'analyst', 'manager', 'designer']],
  ['Shops', PALETTE.stock, ['shopkeeper', 'baker', 'cashier']],
  ['Food and drink', '#d98a4a', ['barista', 'cook', 'waiter']],
  ['Farms', '#c9b24a', ['farmer', 'farmhand', 'grower']],
  ['Care and study', PALETTE.senior, ['care nurse', 'student']],
  ['Public services', PALETTE.police, ['police officer', 'paramedic', 'prison guard', 'firefighter', 'soldier', 'builder']],
  ['Not working', '#8a8a92', ['homemaker', 'writer', 'between jobs', 'retired']],
]
const JOBS_EVERY = 30
// A street's name is written along it every so many cells, and only from this zoom in: further out the roads are too thin to letter.
const STREET_NAME_EVERY = 60
const STREET_NAME_ZOOM = 1.5
// A card's health bar: its colour, and the share of health under which someone is badly hurt.
const HEALTH_COLOUR = '#e0524a'
const HEALTH_BAD = 0.4
// What the people window's bars for the wards and the fires are full at.
const WARD_BAR = 100
const FIRE_BAR = 200
const CHART = [600, 200] as const
// How far a chart's note stands from the pointer, in pixels.
const CHART_TIP_GAP = 8
// The people window's history, in its own viewBox units.
const HISTORY = [600, 120] as const
const STRAINS = ['runner', 'instant', 'swarm'] as const
// The dispatch dialog: how many bars show the force's strength, how tall the first is (a
// percentage of the tallest), and what a force of up to so many squads is called.
const FORCE_BARS = 16
const FORCE_BAR_MIN = 12
const FORCE_TIER: [number, string][] = [[2, 'Patrol'], [8, 'Platoon'], [20, 'Company'], [40, 'Battalion'], [MAX_SQUADS, 'Full mobilisation']]
// The strains window: each mutation's name, what it does, the trait it raises and that trait's bar before it.
const STRAIN_INFO = {
  runner: { name: 'Runner', text: 'The leg muscles no longer tire. Zombies run at a person\'s pace instead of shambling.', trait: 'Speed', base: 50, colour: PALETTE.runner },
  instant: { name: 'Instant infection', text: 'The infection takes at once. A bite turns its victim on the spot: no clock, no ward, no cure.', trait: 'Infectivity', base: 45, colour: PALETTE.instant },
  swarm: { name: 'Swarm', text: 'One mind. The horde shares what any of it sees and roams together; the starving break away to hunt alone.', trait: 'Coordination', base: 20, colour: PALETTE.swarm },
} as const
// A colour a cause, for the death report's bars.
const CAUSE_COLOUR: Record<number, string> = {
  [CAUSE.Shot]: '#ff2a2a', [CAUSE.ZombieStarved]: '#8a2a2a', [CAUSE.Sedated]: '#3ddc6a', [CAUSE.Starved]: '#c8a06a', [CAUSE.Heart]: '#7fd0ff',
  [CAUSE.Murdered]: '#9b5cff', [CAUSE.Eaten]: '#ff8a1f', [CAUSE.Burned]: '#ff7a1a', [CAUSE.Executed]: '#7d8f3a', [CAUSE.Gunned]: '#e8c547',
}
const CAUSE_NAME: Record<number, string> = {
  [CAUSE.Shot]: 'shot as a zombie', [CAUSE.ZombieStarved]: 'starved as a zombie', [CAUSE.Sedated]: 'put down in the ward',
  [CAUSE.Starved]: 'starved', [CAUSE.Heart]: 'a heart attack', [CAUSE.Murdered]: 'murdered', [CAUSE.Eaten]: 'eaten while carried',
  [CAUSE.Burned]: 'burned', [CAUSE.Executed]: 'executed by the army', [CAUSE.Gunned]: 'shot by a resident',
}
const LEGEND: [string, string][] = [
  [PALETTE.person, 'person'], [PALETTE.scared, 'person, scared'], [PALETTE.bitten, 'person, bitten'], [PALETTE.criminal, 'criminal, with loot'],
  [PALETTE.zombie, 'zombie'], [PALETTE.runner, 'runner strain'], [PALETTE.instant, 'instant strain'], [PALETTE.swarm, 'swarm strain'],
  [PALETTE.police, 'police'], [PALETTE.line, 'police line'], [PALETTE.medic, 'medic'], [PALETTE.guard, 'prison guard'],
  [PALETTE.firefighter, 'firefighter'], [PALETTE.soldier, 'soldier'], [PALETTE.fire, 'fire, burning'], [PALETTE.char, 'burnt'],
  [PALETTE.stain, 'dead zombie'], [PALETTE.starved, 'dead'], [PALETTE.flash, 'shot'], [PALETTE.ring, 'chosen person'],
  [PALETTE.station, 'police station'], [PALETTE.hospital, 'hospital'], [PALETTE.senior, 'care home'], [PALETTE.prison, 'prison'],
  [PALETTE.fireStation, 'fire station'], [PALETTE.works, 'public works'], [PALETTE.field, 'farm'],
]
const DEAD_COLOUR = '#8a8a92'
// The well are most of every chart: a quiet green, where the map's off-white would blank it out.
const HEALTHY_COLOUR = '#4fae7c'
const SERIES: [Exclude<keyof Sample, 'tick'>, string][] = [['alive', HEALTHY_COLOUR], ['bitten', PALETTE.bitten], ['zombies', PALETTE.zombie], ['dead', DEAD_COLOUR]]
// What each line of a chart is called, where it is spelt out.
const SERIES_NAME: Record<Exclude<keyof Sample, 'tick'>, string> = { alive: 'alive', bitten: 'bitten', zombies: 'zombies', dead: 'dead' }
const FORCE_COLOUR: Partial<Record<number, string>> = {
  [A.Police]: PALETTE.police, [A.Medic]: PALETTE.medic, [A.Guard]: PALETTE.guard, [A.Fire]: PALETTE.firefighter, [A.Soldier]: PALETTE.soldier,
}
// The avatar colours of the feed, by slot.
// The size of a profile picture in the feed, in pixels.
const AVATAR = 30
const FACES = ['#ffd23f', '#7fd0ff', '#8ee04a', '#ff8a8a', '#c8a06a', '#d8a0ff'] as const
const FEAR_WORD = ['calm', 'uneasy', 'shaken', 'frightened', 'terrified'] as const

declare global {
  interface Window { __sim?: Sim; __paints?: number; __step?: (ticks: number) => void; __look?: (x: number, z: number, zoom: number) => void }
}

const $ = <E extends HTMLElement>(id: string): E => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`index.html has no #${id}`)
  return el as E
}
// Text set only when it changes, so a selection on the page is not thrown away.
// The page's icons: each <i data-lucide> becomes its drawing. The stars are made here, one for each rank there is.
createIcons({ icons: { ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, BatteryMedium, ChevronLeft, ChevronRight, Circle, Signal, Wifi, CircleQuestionMark, Dna, FastForward, Ghost, Newspaper, Pause, Play, RefreshCw, Skull, Smartphone, Swords, Users } })
for (let k = 0; k < STARS; k++) $('stars').append(createElement(Star))
const say = (el: Element, text: string): void => { if (el.textContent !== text) el.textContent = text }
// Text that depends on the language: said now, and again by `retell` when the language changes.
// Weakly held and found by a mark, so a post that scrolls off the feed is forgotten with its element.
const telling = new WeakMap<Element, () => string>()
const tell = (el: HTMLElement, text: () => string): void => { telling.set(el, text); el.dataset.told = ''; say(el, text()) }
const retell = (): void => { for (const el of document.querySelectorAll('[data-told]')) say(el, telling.get(el)!()) }
const make = <N extends keyof HTMLElementTagNameMap>(tag: N, text = '', cls = ''): HTMLElementTagNameMap[N] => {
  const el = document.createElement(tag)
  el.textContent = text
  if (cls) el.className = cls
  return el
}

const canvas = $<HTMLCanvasElement>('view')
const setup = $<HTMLDialogElement>('setup')
const seedBox = $<HTMLInputElement>('seed')
const speedBox = $<HTMLSelectElement>('speed')
const reroll = (): number => Math.floor(Math.random() * SEED_MAX)

// "Day 2 · 6:30 am"
function clock(tick: number): string {
  const hour = hourOf(tick), h = Math.floor(hour)
  const minutes = String(Math.floor(hour % 1 * 60)).padStart(2, '0')
  const hours = `${h % 12 || 12}:${minutes}`, half = t(h < 12 ? 'am' : 'pm')
  // Korean puts the day's count and the half of the day before the figures.
  return getLanguage() === 'ko' ? `${dayOf(tick)}${t('Day')} · ${half} ${hours}` : `Day ${dayOf(tick)} · ${hours} ${half}`
}

// The page is marked while it is narrow, for its styles; and the stars are hung under the top bar however many rows it wraps to.
const narrow = matchMedia(NARROW)
const mark = (): void => { document.documentElement.toggleAttribute('data-narrow', narrow.matches) }
narrow.addEventListener('change', mark)
mark()
new ResizeObserver(() => document.documentElement.style.setProperty('--top-height', `${$('top').offsetHeight}px`)).observe($('top'))

// A phone or a small tablet has an interface of its own (the page marks itself as one, in its head, for its styles): the tools along the
// bottom, everything else in the menu, windows as drawers up from the bottom, two fingers to zoom, no turning the
// view. It starts on the lowest quality and the smallest map, which is what such a machine draws well.
const mobile = document.documentElement.hasAttribute('data-mobile')
const MOBILE_QUALITY = 'low', MOBILE_SIZE: MapSize = 'small'
// A drawer's handle moved less than this many pixels was tapped, not pulled.
const DRAWER_PULL = 24
// Let go, a drawer settles in this long (as its style has it); it goes to the whole screen, or away, once pulled this
// share of the way there; and one opened already full is taken to stand this much of the screen high.
const DRAWER_SETTLE_MS = 220
const DRAWER_SNAP = 0.35
const DRAWER_OWN = 0.6
// The windows that stay live as drawers: the rest stop the clock while they are up.
const LIVE_DRAWERS = new Set(['person', 'stock', 'social'])

const options = loadOptions(mobile ? { quality: MOBILE_QUALITY } : {})
setLanguage(options.language)
translatePage()

// A warning comes up as a toast and goes away by itself.
let toastTimer = 0
function toast(text: string): void {
  const box = $('toast')
  box.textContent = text
  box.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => box.classList.remove('show'), TOAST_MS)
}

// A choice of a few things is shown as a row of buttons, not a drop-down: the select stays
// in the page, hidden, as the thing the rest of the script reads and sets; its buttons
// are drawn from its options, and drawn again when those or its choice change.
const segments = new Map<HTMLSelectElement, () => void>()
function segment(select: HTMLSelectElement): void {
  const group = make('div', '', 'seg')
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', select.getAttribute('aria-label') ?? select.title)
  select.hidden = true
  select.after(group)
  const draw = (): void => group.replaceChildren(...[...select.options].map((option, k) => {
    const button = make('button', option.text)
    button.type = 'button'
    // An option written in a language of its own keeps it, and with it that language's face.
    if (option.lang) button.lang = option.lang
    button.setAttribute('aria-pressed', String(k === select.selectedIndex))
    button.onclick = () => { select.selectedIndex = k; select.dispatchEvent(new Event('change')); draw() }
    return button
  }))
  segments.set(select, draw)
  draw()
}
const redraw = (select: HTMLSelectElement): void => segments.get(select)?.()

// The New Game window: a seed, a map size, and how many people and police. The size is
// fixed as the simulation loads, so a new game is a reload with its settings kept across it.
let running = false
const sizeBox = $<HTMLSelectElement>('size'), popBox = $<HTMLInputElement>('pop'), policeBox = $<HTMLInputElement>('police')
// The most people a map of a size can be asked to hold: the spec's ten thousand, by its area.
const peopleFor = (size: MapSize): number => {
  const [w, h] = MAP_SIZES[size], [w0, h0] = MAP_SIZES[DEFAULT_SIZE]
  return Math.round(PEOPLE * w * h / (w0 * h0) / POP_STEP) * POP_STEP
}
for (const size of Object.keys(MAP_SIZES) as MapSize[]) {
  sizeBox.add(new Option(t(SIZE_NAME[size]), size))
}
// The size in cells, beside the label: the buttons carry only the names.
const sized = (): void => { const [w, h] = MAP_SIZES[sizeBox.value as MapSize]; $('size-cells').textContent = `${w} × ${h}` }
const slide = (box: HTMLInputElement, value: number, most: number): void => {
  const out = $<HTMLOutputElement>(`${box.id}-out`)
  box.max = String(most)
  box.value = String(Math.min(value, most))
  out.value = Number(box.value).toLocaleString()
  box.oninput = () => { out.value = Number(box.value).toLocaleString() }
}
segment(sizeBox)
segment($<HTMLSelectElement>('opt-language'))
segment($<HTMLSelectElement>('opt-quality'))
// The language can be picked in the options and in the New Game window, which is the first thing a visitor sees:
// either changes both, the page's fixed text at once, and the game's own labels if one is running.
const languageBoxes = [$<HTMLSelectElement>('opt-language'), $<HTMLSelectElement>('setup-language')]
segment(languageBoxes[1])
let relabelGame: (() => void) | null = null
function speak(to: Language): void {
  options.language = to
  saveOptions(options)
  setLanguage(to)
  translatePage()
  ;[...sizeBox.options].forEach(option => { option.text = t(SIZE_NAME[option.value as MapSize]) })
  for (const box of languageBoxes) box.value = to
  for (const select of segments.keys()) redraw(select)
  relabelGame?.()
}
for (const box of languageBoxes) { box.value = options.language; redraw(box); box.onchange = () => speak(box.value as Language) }
sizeBox.onchange = () => { sized(); slide(popBox, peopleFor(sizeBox.value as MapSize), peopleFor(sizeBox.value as MapSize)) }
$('reroll').onclick = () => { seedBox.value = String(reroll()) }
function newGame(): void {
  seedBox.value = String(reroll())
  // The size of the game running; on a phone with none yet, the size that suits one.
  const size = mobile && !running ? MOBILE_SIZE : SIZE
  sizeBox.value = size
  redraw(sizeBox)
  sized()
  slide(popBox, peopleFor(size), peopleFor(size))
  slide(policeBox, POLICE, MAX_POLICE)
  // With no game behind it there is nothing to go back to.
  $('setup-cancel').hidden = !running
  // A game put away earlier can be taken up again; with one running, that one is the game kept.
  const kept = running ? null : keptNote()
  const resume = $('setup-resume')
  resume.hidden = !kept
  if (kept) {
    tell(resume, () => `${t('Resume')} · ${clock(kept.tick)} · ${kept.alive.toLocaleString()} ${t('alive')}`)
    resume.onclick = () => requestStart({ ...kept.start, resume: true })
  }
  setup.showModal()
}
setup.oncancel = e => { if (!running) e.preventDefault() }
setup.onclose = () => {
  if (setup.returnValue !== 'start') return
  requestStart({ seed: Number(seedBox.value), size: sizeBox.value as MapSize, people: Number(popBox.value), police: Number(policeBox.value) })
}
// The menu: opened from its button or by Escape, shut by a choice, a click elsewhere or Escape again.
// The browser's own right-click menu has no business in a game: its Select All swept up every label on the map.
// It is kept only where there is something to type in.
addEventListener('contextmenu', e => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault() })
const menu = $('menu'), menuButton = $('menu-open')
const showMenu = (open: boolean): void => { menu.hidden = !open; menuButton.setAttribute('aria-expanded', String(open)) }
menuButton.onclick = () => showMenu(menu.hasAttribute('hidden'))
addEventListener('pointerdown', e => { if (!menu.hasAttribute('hidden') && !menu.contains(e.target as Node) && !menuButton.contains(e.target as Node)) showMenu(false) })
$('menu-new').onclick = () => { showMenu(false); newGame() }

const asked = pendingStart(true)
if (asked) start(asked)
else { newGame(); preload() }

async function start(asked: Start): Promise<void> {
  const { seed, people, police } = asked
  running = true
  // What the wait is for, shown before each long piece of work: the page is given a frame to draw it, since
  // building a city holds the page still.
  const loading = $('loading')
  const stage = (text: string): Promise<void> => {
    say($('loading-text'), t(text))
    loading.hidden = false
    // A frame, or as long as one would take: a page that is not being shown is given no frames, and would wait for ever.
    return new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(() => done())); setTimeout(done, STAGE_WAIT_MS) })
  }
  await stage('Building the city…')
  const sim = createSim(generate(seed, Math.max(0, Math.floor(people))), { police: Math.min(Math.max(0, Math.floor(police)), MAX_POLICE) })
  const desk = createDesk(sim)
  // The force as the city opened: what the people window's bars are out of.
  const opened = { police: sim.police, medics: sim.medics, guards: sim.guards, firefighters: sim.firefighters }
  // And the most soldiers the army has had in the city at once: what its losses are out of.
  let sent = 0
  // The lab: what each mutation does, and three traits it raises, shown as bars.
  const traits = $('dna-traits')
  traits.replaceChildren(...STRAINS.map(strain => {
    const row = make('div', '', 'stat'), track = make('div', '', 'track')
    row.style.setProperty('--c', STRAIN_INFO[strain].colour)
    track.append(make('div', '', 'fill'))
    row.append(make('span', t(STRAIN_INFO[strain].trait), 'name'), make('span', '', 'val'), track)
    return row
  }))
  const lab = (shown: typeof STRAINS[number] | null): void => {
    say($('dna-name'), t(shown ? STRAIN_INFO[shown].name : 'The strain'))
    say($('dna-text'), t(shown ? STRAIN_INFO[shown].text : 'Pick a mutation to switch it on or off. It changes every zombie at once.'))
    STRAINS.forEach((strain, k) => {
      const row = traits.children[k] as HTMLElement
      say(row.children[0], t(STRAIN_INFO[strain].trait))
      say(row.children[1], t(sim[strain] ? 'mutated' : 'base'))
      row.querySelector<HTMLElement>('.fill')!.style.width = sim[strain] ? '100%' : `${STRAIN_INFO[strain].base}%`
    })
  }
  for (const strain of STRAINS) {
    const box = $<HTMLInputElement>(`dna-${strain}`)
    box.checked = sim[strain]
    box.onchange = () => { sim[strain] = box.checked; lab(strain); paint() }
    box.parentElement!.onpointerenter = box.onfocus = () => lab(strain)
  }
  lab(null)
  await stage('Loading the models…')
  const scene = await createScene(canvas, sim)
  const view: View = { tx: W / 2, tz: H / 2, zoom: 1, turn: 0 }
  zoomAt(view, ZOOM_START, 0, 0, 0, 0)
  // The select holds the speed; its row is the pause button, a button for each of the first speeds, and a menu of the rest.
  speedBox.replaceChildren(...SPEEDS.map(speed => new Option(`${speed}×`)))
  speedBox.selectedIndex = SPEED_START
  speedBox.hidden = true
  const moreButton = $('speed-more-open'), more = $('speed-more')
  const showMore = (open: boolean): void => { more.hidden = !open; moreButton.setAttribute('aria-expanded', String(open)) }
  const speedButtons = SPEEDS.map((speed, k) => {
    const button = make('button', `${speed}×`)
    button.type = 'button'
    button.onclick = () => { showMore(false); speedBox.selectedIndex = k; speedBox.dispatchEvent(new Event('change')) }
    return button
  })
  more.append(...speedButtons.slice(SPEEDS_SHOWN + 1))
  // The first speeds have buttons in the row, or on a narrow window lead the menu with the rest.
  const tuck = (): void => {
    if (narrow.matches && !mobile) more.prepend(...speedButtons.slice(1, SPEEDS_SHOWN + 1))
    else moreButton.before(...speedButtons.slice(1, SPEEDS_SHOWN + 1))
  }
  tuck()
  narrow.addEventListener('change', () => { tuck(); pace() })
  moreButton.onclick = () => showMore(more.hasAttribute('hidden'))
  addEventListener('pointerdown', e => { if (!more.hasAttribute('hidden') && !more.contains(e.target as Node) && !moreButton.contains(e.target as Node)) showMore(false) })
  $('seed-label').textContent = `${t('seed')} ${seed}`
  const legend = (): void => $('legend').replaceChildren(...LEGEND.map(([colour, name]) => {
    const li = make('li', t(name)), dot = make('i')
    dot.style.background = colour
    li.prepend(dot)
    return li
  }))
  legend()

  // The windows: opened and shut from the bars, dragged by the title, the last touched on top.
  let top = 10
  const wins = new Map<string, HTMLDialogElement>()
  for (const win of document.querySelectorAll<HTMLDialogElement>('dialog.win')) {
    wins.set(win.id, win)
    const raise = (): void => { win.style.zIndex = String(++top) }
    win.addEventListener('pointerdown', raise)
    win.querySelector('[data-close]')!.addEventListener('click', () => win.close())
    if (mobile) {
      // A drawer has a handle along its top: pulled up (or tapped) the drawer fills the screen, which stops the clock
      // whichever drawer it is; pulled down it goes back to its size, and from there, away.
      const grip = make('div', '', 'grip')
      grip.setAttribute('role', 'button')
      grip.setAttribute('aria-label', t('Make this fill the screen'))
      // The drawer follows the finger on its handle, and let go it settles: high up, to the whole screen; low
      // down, away; between, back to its own size. A tap is a pull up, or back down from full.
      let from = 0, began = 0, own = 0, held = false
      const settle = (to: 'full' | 'own' | 'shut'): void => {
        win.classList.remove('dragging')
        win.classList.add('settling')
        win.style.height = `${to === 'full' ? innerHeight : to === 'own' ? own : 0}px`
        setTimeout(() => {
          win.classList.remove('settling')
          win.style.height = ''
          win.classList.toggle('full', to === 'full')
          if (to === 'shut') win.close()
        }, DRAWER_SETTLE_MS)
      }
      grip.onpointerdown = e => {
        from = e.clientY
        began = win.getBoundingClientRect().height
        // Its own size is what it stands at when it is not filling the screen.
        if (!win.classList.contains('full')) own = began
        else if (!own) own = innerHeight * DRAWER_OWN
        held = true
        win.classList.add('dragging')
        grip.setPointerCapture(e.pointerId)
      }
      grip.onpointermove = e => { if (held) win.style.height = `${Math.min(innerHeight, Math.max(0, began - (e.clientY - from)))}px` }
      grip.onpointerup = grip.onpointercancel = e => {
        if (!held) return
        held = false
        const pulled = e.clientY - from, height = began - pulled, full = win.classList.contains('full')
        // By the way it was pulled and how far it has come of the way between its own size and the whole screen.
        const rise = (height - own) / Math.max(1, innerHeight - own)
        if (Math.abs(pulled) < DRAWER_PULL) settle(full ? 'own' : 'full')
        else if (pulled < 0) settle(full || rise > DRAWER_SNAP ? 'full' : 'own')
        else if (full && rise > 1 - DRAWER_SNAP) settle('full')
        else settle(height < own * (1 - DRAWER_SNAP) ? 'shut' : 'own')
      }
      win.prepend(grip)
      win.addEventListener('close', () => win.classList.remove('full'))
    }
    // A drawer over everything is put away by a tap on the map behind it.
    win.addEventListener('click', e => { if (mobile && e.target === win && win.matches(':modal')) win.close() })
    // Dragged by its title, and the phone by its status strip as well.
    for (const title of win.querySelectorAll<HTMLElement>('.title, .statusbar')) title.onpointerdown = e => {
      // A press on a button in the title is the button's, wherever on it: on its icon too, which is not the button itself.
      if ((e.target as Element).closest('button') || win.matches(':modal') || mobile) return
      title.setPointerCapture(e.pointerId)
      const box = win.getBoundingClientRect()
      const dx = e.clientX - box.left, dy = e.clientY - box.top
      title.onpointermove = m => {
        win.style.left = `${Math.min(innerWidth - 40, Math.max(0, m.clientX - dx))}px`
        win.style.top = `${Math.min(innerHeight - 40, Math.max(0, m.clientY - dy))}px`
        win.style.right = win.style.bottom = 'auto'
        // Where the user puts a window is where it stays.
        win.dataset.moved = '1'
      }
      title.onpointerup = () => { title.onpointermove = null }
    }
  }
  // A window opens where it covers no other: down the right edge first, then the columns
  // leftwards. With no room anywhere it opens at the right, on top.
  const open = (win: HTMLDialogElement): void => {
    if (mobile) {
      // A drawer up from the bottom, one at a time; all but the live ones are shown over everything, which stops the clock.
      for (const other of wins.values()) if (other !== win && other.open) other.close()
      if (LIVE_DRAWERS.has(win.id)) win.show()
      else win.showModal()
      // Filled as it opens: a drawer that stops the clock would wait for ever for the next tick to fill it.
      hud()
      return
    }
    win.show()
    // And on a desktop, with the game paused.
    hud()
    win.style.zIndex = String(++top)
    if (win.dataset.moved) return
    const { width, height } = win.getBoundingClientRect()
    // Kept clear of the other windows, and of the danger stars under the top right corner.
    const others = [...[...wins.values()].filter(w => w.open && w !== win), $('wanted')].map(w => w.getBoundingClientRect())
    const y0 = $('top').getBoundingClientRect().bottom + WIN_GAP, y1 = $('bottom').getBoundingClientRect().top - WIN_GAP - height
    const clear = (x: number, y: number): boolean => others.every(o =>
      x >= o.right + WIN_GAP || x + width + WIN_GAP <= o.left || y >= o.bottom + WIN_GAP || y + height + WIN_GAP <= o.top)
    let px = innerWidth - width - WIN_GAP, py = y0
    search: for (let x = px; x >= WIN_GAP; x -= WIN_STEP) {
      for (let y = y0; y <= Math.max(y0, y1); y += WIN_STEP) if (clear(x, y)) { px = x; py = y; break search }
    }
    win.style.left = `${px}px`
    win.style.top = `${py}px`
    win.style.right = win.style.bottom = 'auto'
  }
  const toggle = (id: string): void => {
    const win = wins.get(id)!
    if (win.open) win.close()
    else open(win)
  }
  // The strains are for an outbreak that has begun: before the first bite there is nothing to mutate, and the button says so.
  $('dna-open').onclick = () => { if (sim.outbreak || wins.get('dna')!.open) toggle('dna'); else toast(t('No outbreak yet: there is nothing to mutate.')) }
  $('social-open').onclick = () => toggle('social')
  $('phone-back').onclick = () => wins.get('social')!.close()
  $('phone-home').onclick = () => $('feed').scrollTo({ top: 0, behavior: 'smooth' })
  $('news-open').onclick = () => toggle('newswin')
  $('legend-open').onclick = () => toggle('legendwin')
  $('status').onclick = () => toggle('population')
  // Options come up in the middle over everything, like the New Game window, and the clock stops behind them.
  $('menu-options').onclick = () => { showMenu(false); if (mobile) open(wins.get('options')!); else wins.get('options')!.showModal() }
  // About: the licence as it is in the repository, and the open source the game stands on, a tab each.
  $('menu-about').onclick = () => { showMenu(false); if (mobile) open(wins.get('about')!); else wins.get('about')!.showModal() }
  // And the clock and the people's counts head it, off the map: a touch on the counts opens the people, and shuts the menu.
  if (mobile) {
    // With no pointer to hover and read what a tool is, picking one says so: its label, without the key it has on a keyboard.
    for (const tool of document.querySelectorAll<HTMLInputElement>('#tools input')) {
      tool.addEventListener('change', () => toast(tool.closest('label')!.title.replace(/\s*\(\w\)$/, '')))
    }
    const strip = make('div')
    strip.id = 'menu-hud'
    strip.append($('when'), $('status'))
    menu.prepend(strip)
    $('status').addEventListener('click', () => showMenu(false))
  }
  // On a phone the top bar's buttons are entries in the menu: each presses the button it stands for.
  for (const item of menu.querySelectorAll<HTMLElement>('[data-for]')) item.onclick = () => { showMenu(false); $(item.dataset.for!).click() }
  $('about-license').textContent = license
  for (const win of ['about', 'population']) {
    const tabs = document.querySelectorAll<HTMLElement>(`#${win} [data-tab]`)
    for (const tab of tabs) tab.onclick = () => {
      for (const each of tabs) { each.setAttribute('aria-pressed', String(each === tab)); $(each.dataset.tab!).hidden = each !== tab }
      if (win === 'population') hud()
    }
  }
  // Pause and resume: back to the speed it ran at.
  let resumeAt = SPEED_START
  // Over: the zone sterilised, or nobody left. The clock has stopped for good, and no key or button starts it again.
  let ended = false
  const pause = (): void => {
    if (speedBox.selectedIndex) { resumeAt = speedBox.selectedIndex; speedBox.selectedIndex = 0 } else speedBox.selectedIndex = resumeAt
    pace()
  }
  function pace(): void {
    if (ended) speedBox.selectedIndex = 0
    const speed = SPEEDS[speedBox.selectedIndex]
    say($('pace'), speed ? `${speed}×` : t(ended ? 'Game over' : 'paused'))
    $('when').dataset.pace = speed > 1 ? 'fast' : speed ? 'play' : 'paused'
    $('pause').setAttribute('aria-pressed', String(!speed))
    // A game that is over is not paused: its own notice says so.
    $('paused').hidden = speed > 0 || ended
    speedButtons.forEach((button, k) => button.setAttribute('aria-pressed', String(k === speedBox.selectedIndex)))
    // The menu's button shows a speed picked from it.
    const beyond = narrow.matches && !mobile ? speed > 0 : speedBox.selectedIndex > SPEEDS_SHOWN
    moreButton.setAttribute('aria-pressed', String(beyond))
    say(moreButton, beyond ? `${speed}×` : '…')
    // The button shows what pressing it will do (its two icons are switched by aria-pressed in the page's styles).
    $('pause').title = t(speed ? 'Pause (P)' : 'Resume (P)')
  }
  $('pause').onclick = pause
  // With the page hidden or the window behind another, the game stops (it is not watched, and it costs the machine all
  // the same); it goes on at the speed it had when the page is looked at again, unless the player paused it meanwhile.
  let awayAt = 0
  const away = (gone: boolean): void => {
    if (gone && speedBox.selectedIndex) { awayAt = speedBox.selectedIndex; pause() }
    else if (!gone && awayAt && !speedBox.selectedIndex) { speedBox.selectedIndex = awayAt; awayAt = 0; pace() }
    else if (!gone) awayAt = 0
  }
  addEventListener('blur', () => away(true))
  addEventListener('focus', () => away(false))
  document.addEventListener('visibilitychange', () => away(document.hidden))
  speedBox.onchange = pace
  pace()
  window.__sim = sim
  window.__paints = 0

  // The chosen person (a slot, or NONE), and whether the view goes where they go.
  let chosen = NONE, following = false
  const personWin = wins.get('person')!
  const choose = (slot: number, follow: boolean): void => {
    chosen = slot
    following = follow && slot !== NONE
    if (slot === NONE) personWin.close()
    else if (!personWin.open) open(personWin)
    card()
    paint()
  }
  // Shutting the window lets go of whoever it showed.
  personWin.addEventListener('close', () => { chosen = NONE; following = false; paint() })

  // The feed: posts wait their turn, one shown every POST_EVERY frames by the rank.
  const waiting: Post[] = [], timeline: Post[] = []
  let sincePost = 0
  const feed = $('feed')
  // Which way the feed runs, switched from its title bar; and the button back to its top, there once it is scrolled.
  let newestFirst = true
  const orderButton = $('feed-order'), topButton = $('feed-top')
  orderButton.onclick = () => {
    newestFirst = !newestFirst
    orderButton.setAttribute('aria-pressed', String(!newestFirst))
    orderButton.title = t(newestFirst ? 'Newest first' : 'Oldest first')
    feed.append(...[...feed.children].reverse())
    feed.scrollTo({ top: 0 })
  }
  feed.onscroll = () => { topButton.hidden = feed.scrollTop < FEED_TOP_AFTER }
  topButton.onclick = () => feed.scrollTo({ top: 0, behavior: 'smooth' })
  const show = (post: Post): void => {
    const li = make('li'), button = make('button'), by = make('div', '', 'by'), face = make('span', '', 'face')
    button.type = 'button'
    // A drawn face of their own, the same every time, from their handle.
    face.innerHTML = boring({ name: handle(sim, post.slot), variant: 'beam', size: AVATAR, colors: [...FACES] })
    const who = make('div')
    const when = make('div', '', 'who')
    tell(when, () => clock(post.tick))
    who.append(make('div', handle(sim, post.slot)), when)
    by.append(face, who)
    // The hearts are for show: a number of the post's own, the same each time it is drawn.
    const words = make('div')
    tell(words, () => postText(post))
    // On a phone only the author's line goes to them: with the whole post a button, there was nowhere to put a thumb to scroll the feed.
    if (mobile) { button.append(by); words.className = 'said' } else button.append(by, words)
    // The hearts are for show: a number of the post's own, the same each time it is drawn, and one more for the player's.
    const likes = (post.slot * 7 + post.tick) % 90 + 1
    const heart = make('button', '', 'heart'), count = make('span', String(likes))
    heart.type = 'button'
    heart.setAttribute('aria-pressed', 'false')
    heart.setAttribute('aria-label', t('Like'))
    heart.append(createElement(Heart), count)
    heart.onclick = () => {
      const liked = heart.classList.toggle('liked')
      heart.setAttribute('aria-pressed', String(liked))
      count.textContent = String(likes + +liked)
      if (!liked) return
      // A second heart floats up from it and is gone.
      const rise = make('i')
      rise.append(createElement(Heart))
      rise.onanimationend = () => rise.remove()
      heart.append(rise)
      setTimeout(() => rise.remove(), HEART_MS)
    }
    // The view goes to the author once; following them is the person window's to switch on.
    button.onclick = () => {
      zoomAt(view, Math.max(view.zoom, FOLLOW_ZOOM), 0, 0, 0, 0)
      goTo(post.slot)
      choose(post.slot, false)
    }
    if (mobile) li.append(button, words, heart)
    else li.append(button, heart)
    // The newest at the top, or at the bottom when the feed is read oldest first; the oldest make way.
    if (newestFirst) feed.prepend(li)
    else feed.append(li)
    while (feed.childElementCount > MAX_POSTS) (newestFirst ? feed.lastElementChild : feed.firstElementChild)!.remove()
    // With no news lately, the bottom bar shows what people are saying.
    if (sim.tick - headlineAt > NEWS_OLD_HOURS * TICKS_PER_HOUR) announce('post', () => postText(post), 'social', li, handle(sim, post.slot))
  }
  // What the bottom bar is showing: the window that keeps it and its line there. A click on the bar opens
  // that window with the line in view and marked.
  let told: [string, HTMLElement] | null = null
  const ticker = $('ticker')
  // A line comes up on the bottom bar a letter at a time, stays a while, and fades; the window keeps it.
  let typing: { text: () => string; lead: string; from: number } | null = null, shownAt = -Infinity
  const newsBy = $('news-by'), newsSaid = $('news-said')
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  let busyTill = 0
  // `by` is whose words they are, for a post: said first, in bold.
  function announce(kind: 'news' | 'post', text: () => string, win: string, item: HTMLElement, by = ''): void {
    // What people are saying waits its turn: a line on the bar is typed out and left long enough to read before a
    // post may take its place (the post is in the feed all the same). News does not wait.
    if (kind === 'post' && performance.now() < busyTill) return
    told = [win, item]
    ticker.dataset.kind = kind
    ticker.classList.remove('gone', 'pop')
    // Popped up afresh for each line (the style is taken off and put back on, with a look at the bar between, so it plays again).
    if (!still) { void ticker.offsetWidth; ticker.classList.add('pop') }
    shownAt = performance.now()
    // The words are kept, to be said again in another language; typed out unless motion is to be spared.
    const lead = by ? `${by}: ` : ''
    tell(newsSaid, text)
    say(newsBy, lead)
    busyTill = shownAt + (still ? 0 : (lead.length + text().length) * TYPE_MS) + READ_MS
    if (still) return
    typing = { text, lead, from: shownAt }
    newsBy.textContent = newsSaid.textContent = ''
  }
  // Each frame: the next letters of a line being typed, and the fading of one that has had its time.
  function tick(now: number): void {
    if (typing) {
      const whole = typing.text(), letters = Math.floor((now - typing.from) / TYPE_MS)
      say(newsBy, typing.lead.slice(0, letters))
      say(newsSaid, whole.slice(0, Math.max(0, letters - typing.lead.length)))
      if (letters >= typing.lead.length + whole.length) typing = null
    }
    if (now - shownAt > TICKER_MS && !ticker.classList.contains('gone') && $('news').textContent) ticker.classList.add('gone')
  }
  ticker.onclick = () => {
    const win = wins.get(told?.[0] ?? 'newswin')!
    if (!win.open) open(win)
    win.style.zIndex = String(++top)
    document.querySelector('.marked')?.classList.remove('marked')
    if (!told?.[1].isConnected) return
    told[1].classList.add('marked')
    told[1].scrollIntoView({ block: 'nearest' })
  }
  ticker.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ticker.click() } }

  let headlineAt = 0
  const danger = (): string => {
    if (sim.army === 3) return t('zone sterilised')
    if (sim.army === 4) return t('quarantine · no one is coming')
    if (sim.army) return t('quarantine')
    return t(sim.ruin ? 'ruin · every one for themselves' : DANGER_NAME[sim.rank])
  }
  // Why the army cannot be sent, or nothing when it can.
  const armyBar = (): string => sim.army ? 'The army has already been sent.' : sim.outbreak ? '' : 'There is no outbreak to send the army to yet.'
  const hud = (): void => {
    sent = Math.max(sent, sim.soldiers)
    // The army can be sent once, and only when there is an outbreak to send it to.
    // Greyed out but not disabled, so a press can still say why.
    $('army-open').setAttribute('aria-disabled', String(armyBar() !== ''))
    $('dna-open').setAttribute('aria-disabled', String(!sim.outbreak))
    say($('clock'), clock(sim.tick))
    say($('wanted-clock'), clock(sim.tick))
    // The phone tells the hour as phones do: the twenty-four hours, no day.
    const hour = hourOf(sim.tick)
    say($('phone-time'), `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor(hour % 1 * 60)).padStart(2, '0')}`)
    for (let k = 0; k < STARS; k++) $('stars').children[k].classList.toggle('on', k < sim.rank)
    say($('danger'), danger())
    say($('headcount'), sim.alive.toLocaleString())
    say($('deadcount'), sim.dead.toLocaleString())
    say($('fear'), `${Math.round(sim.fear * 100)}%`)
    // Each a share of the city as it began, the fear of all there is to feel.
    const whole_ = Math.max(1, sim.start)
    $('bar-alive').style.width = `${Math.min(100, sim.alive / whole_ * 100)}%`
    $('bar-dead').style.width = `${Math.min(100, sim.dead / whole_ * 100)}%`
    $('bar-fear').style.width = `${Math.min(100, sim.fear * 100)}%`
    // The detail, for the window the status opens, drawn only while it is: the make-up of the city as a ring and tiles, its history, then a figure and a bar each.
    if (!wins.get('population')?.open) { tail(); return }
    let hungry = 0, weary = 0
    for (let i = 0; i < sim.n; i++) {
      if (sim.kind[i] === A.None || sim.kind[i] === A.Zombie || sim.kind[i] === A.Soldier) continue
      if (sim.food[i] < HUNGRY) hungry++
      if (sim.tired[i] >= TIRED) weary++
    }
    const healthy = sim.alive - sim.infected, whole = Math.max(1, healthy + sim.infected + sim.zombies + sim.dead)
    const parts: [string, number, string][] = [['healthy', healthy, HEALTHY_COLOUR], ['bitten', sim.infected, PALETTE.bitten], ['zombies', sim.zombies, PALETTE.zombie], ['dead', sim.dead, DEAD_COLOUR]]
    let turned = 0
    $('ring').style.background = `conic-gradient(${parts.map(([, count, colour]) => `${colour} ${(turned / whole * 100).toFixed(2)}% ${((turned += count) / whole * 100).toFixed(2)}%`).join(', ')})`
    say($('ring-pct'), `${Math.round(sim.alive / whole * 100)}%`)
    const tiles = $('tiles')
    if (!tiles.childElementCount) tiles.replaceChildren(...parts.map(([name, , colour]) => {
      const tile = make('div', '', 'tile')
      tile.style.setProperty('--c', colour)
      tile.append(make('i'), make('b'), make('span', t(name)))
      return tile
    }))
    parts.forEach(([, count], k) => {
      say(tiles.children[k].children[1], count.toLocaleString())
      say(tiles.children[k].children[0], `${Math.round(count / whole * 100)}%`)
    })
    history()
    jobs()
    const groups: [string, [string, number, number, string][]][] = [
      ['Services', [
        ['police', sim.police, opened.police, PALETTE.police], ['medics', sim.medics, opened.medics, PALETTE.medic],
        ['guards', sim.guards, opened.guards, PALETTE.guard], ['firefighters', sim.firefighters, opened.firefighters, PALETTE.firefighter],
        ['soldiers', sim.soldiers, Math.max(sim.soldiers, 1), PALETTE.soldier],
      ]],
      ['Right now', [
        ['open calls', (sim.calls.length + sim.alarms.length) / 2, MAX_CALLS, PALETTE.call], ['strapped in the wards', sim.restrained.length, WARD_BAR, PALETTE.hospital],
        ['fires burning', sim.blaze.length, FIRE_BAR, PALETTE.fire], ['hungry', hungry, sim.alive, PALETTE.fridge], ['tired', weary, sim.alive, PALETTE.senior],
      ]],
    ]
    const box = $('counts')
    if (!box.childElementCount) box.replaceChildren(...groups.map(([title, rows]) => {
      const well = make('div', '', 'well')
      well.append(make('h3', t(title)), ...rows.map(([name, , , colour]) => {
        const row = make('div', '', 'stat'), track = make('div', '', 'track')
        row.style.setProperty('--c', colour)
        track.append(make('div', '', 'fill'))
        row.append(make('span', t(name), 'name'), make('span', '', 'val'), track)
        return row
      }))
      return well
    }))
    const stats = box.querySelectorAll<HTMLElement>('.stat')
    groups.flatMap(([, rows]) => rows).forEach(([, count, of], k) => {
      say(stats[k].querySelector('.val')!, count.toLocaleString())
      stats[k].querySelector<HTMLElement>('.fill')!.style.width = `${Math.min(100, count / Math.max(1, of) * 100)}%`
    })
    tail()
  }
  // What the hud does last, whether or not the people window is open.
  const tail = (): void => {
    $('news').classList.toggle('old', sim.tick - headlineAt > NEWS_OLD_HOURS * TICKS_PER_HOUR)
    stockCard()
    card()
  }
  // The jobs tab: who does what among the living, as one bar shared out by line of work, and a bar a job under
  // each. Counted again only every so often, and only while the tab is the one shown.
  let jobsAt = -JOBS_EVERY
  const jobs = (): void => {
    if ($('people-jobs').hidden || (sim.tick - jobsAt < JOBS_EVERY && sim.tick >= jobsAt)) return
    jobsAt = sim.tick
    const held = new Map<string, number>()
    for (let i = 0; i < sim.n; i++) {
      if (sim.kind[i] === A.None || sim.kind[i] === A.Zombie) continue
      const title = jobTitle(sim, i)
      held.set(title, (held.get(title) ?? 0) + 1)
    }
    // Each line of work with its jobs, most held first; a job no line names goes with the last.
    const lines = JOB_LINES.map(([name, colour, titles]) => ({ name, colour, rows: titles.filter(title => held.has(title)).map(title => [title, held.get(title)!] as [string, number]) }))
    const named = new Set(JOB_LINES.flatMap(([, , titles]) => titles))
    for (const [title, count] of held) if (!named.has(title)) lines[lines.length - 1].rows.push([title, count])
    let all = 0, most = 1
    for (const line of lines) for (const [, count] of line.rows) { all += count; most = Math.max(most, count) }
    const sum = (rows: [string, number][]): number => rows.reduce((total, [, count]) => total + count, 0)
    const shown = lines.filter(line => line.rows.length)
    $('jobs-share').replaceChildren(...shown.map(line => {
      const part = make('i')
      part.style.setProperty('--c', line.colour)
      part.style.flexGrow = String(sum(line.rows))
      part.title = `${t(line.name)}: ${sum(line.rows).toLocaleString()}`
      return part
    }))
    $('jobs-key').replaceChildren(...shown.map(line => {
      const key = make('span', `${t(line.name)} ${Math.round(sum(line.rows) / Math.max(1, all) * 100)}%`)
      key.style.setProperty('--c', line.colour)
      return key
    }))
    $('jobs').replaceChildren(...shown.map(line => {
      const well = make('div', '', 'well')
      well.append(make('h3', `${t(line.name)} · ${sum(line.rows).toLocaleString()}`), ...line.rows.sort((a, b) => b[1] - a[1]).map(([title, count]) => {
        const row = make('div', '', 'stat'), track = make('div', '', 'track'), fill = make('div', '', 'fill')
        row.style.setProperty('--c', line.colour)
        fill.style.width = `${count / most * 100}%`
        track.append(fill)
        row.append(make('span', t(title), 'name'), make('span', count.toLocaleString(), 'val'), track)
        return row
      }))
      return well
    }))
  }
  // The hours so far as four bands stacked to the city's first head count, redrawn when an hour is added.
  let drawn = -1
  const history = (): void => {
    const { samples } = desk
    if (samples.length === drawn) return
    drawn = samples.length
    const svg = $('history'), [w, h] = HISTORY, NS = 'http://www.w3.org/2000/svg'
    const most = Math.max(1, sim.start), across = Math.max(1, samples.length - 1)
    const base = samples.map(() => 0)
    const bands = SERIES.map(([name, colour]) => {
      // Those alive include the bitten, who have a band of their own.
      const top = samples.map((s, k) => base[k] + (name === 'alive' ? s.alive - s.bitten : s[name]))
      const line = (ys: number[], back: boolean): string[] => ys.map((y, k) => `${(k / across * w).toFixed(1)},${(h - Math.min(1, y / most) * h).toFixed(1)}`)[back ? 'reverse' : 'slice']()
      const band = document.createElementNS(NS, 'polygon')
      band.setAttribute('points', [...line(top, false), ...line(base, true)].join(' '))
      band.setAttribute('fill', colour)
      band.setAttribute('opacity', '0.85')
      top.forEach((y, k) => { base[k] = y })
      return band
    })
    // A faint line and a number where each day begins.
    const days = samples.flatMap((s, k) => {
      if (!k || dayOf(s.tick) === dayOf(samples[k - 1].tick)) return []
      const x = k / across * w, rule = document.createElementNS(NS, 'line'), label = document.createElementNS(NS, 'text')
      for (const [name, value] of [['x1', x], ['x2', x], ['y1', 0], ['y2', h]] as const) rule.setAttribute(name, String(value))
      rule.setAttribute('stroke', 'rgb(255 255 255 / 0.25)')
      label.setAttribute('x', String(x + 3))
      label.setAttribute('y', '10')
      label.textContent = `${t('day')} ${dayOf(s.tick)}`
      return [rule, label]
    })
    svg.replaceChildren(...bands, ...days)
  }

  // The person card (spec §14): rows with bars, the family a click away, and what they are doing.
  const family = $('card-family'), followButton = $<HTMLButtonElement>('card-follow')
  const newsList = $('news-list')
  // Two buttons on the person window: the camera to them once, or kept on them.
  const goTo = (slot: number): void => {
    view.tx = sim.pos[slot] % W + 0.5
    view.tz = Math.floor(sim.pos[slot] / W) + 0.5
    paint()
  }
  $('card-goto').onclick = () => { if (chosen !== NONE) goTo(chosen) }
  followButton.onclick = () => { following = !following && chosen !== NONE; card(); paint() }
  const colourOf = (i: number): string => {
    if (sim.kind[i] === A.None) return PALETTE.starved
    if (sim.kind[i] === A.Zombie) return PALETTE.zombie
    if (sim.infect[i] > 0) return PALETTE.bitten
    return FORCE_COLOUR[sim.kind[i]] ?? (sim.loot[i] ? PALETTE.criminal : sim.aware[i] ? PALETTE.scared : PALETTE.person)
  }
  const doing = (i: number): string => {
    const state = sim.state[i]
    if (sim.kind[i] === A.None) return `${t('Dead:')} ${t(CAUSE_NAME[sim.cause[i]] ?? 'unknown')}.`
    if (sim.kind[i] === A.Zombie) return t(state === S.Restrained ? 'Strapped to a ward bed.' : state === S.Chase ? 'Chasing someone.' : 'Wandering.')
    if (sim.burn[i]) return t('On fire, running.')
    const words: Partial<Record<number, string>> = {
      [S.Flee]: 'Running for shelter.', [S.Hide]: 'Hiding.', [S.Patrol]: 'On patrol.', [S.Engage]: 'Engaging a zombie.', [S.Standby]: 'Standing by.',
      [S.Respond]: 'Answering a call.', [S.Collect]: 'Going to collect someone.', [S.Carry]: 'Carrying someone.', [S.Carried]: 'Being carried.',
      [S.Quarantine]: 'In a ward bed.', [S.Hold]: 'Holding a line.', [S.Jailed]: 'In a cell.', [S.Muster]: 'Called up: going to the armory.',
      [S.Raid]: 'Going for the armory.', [S.Down]: sim.hurt[i] ? 'Down with burns, waiting for a medic.' : 'Collapsed.', [S.Douse]: 'Fighting a fire.',
      [S.Build]: 'Mending the damage.', [S.Off]: 'Off duty.', [S.Mess]: 'Going to the canteen for a meal.', [S.Rest]: 'On duty, lying down between calls.',
    }
    if (state === S.Jailed && sim.menace[i]) return `${t('In a cell.')} ${t(MENACE_NAME[sim.menace[i]])}`
    if (words[state]) return t(words[state])
    if (state === S.Idle && sim.act[i] === ACT.Dine) return t('Eating out.')
    if (state === S.Idle && sim.act[i] === ACT.Cook) return t('Cooking.')
    if (state === S.Idle && sim.act[i] === ACT.Dirt) return t('Spreading new earth on burnt ground.')
    if (state === S.Idle && sim.act[i] === ACT.Plow) return t('Ploughing.')
    if (sim.act[i] === ACT.Serve) return t('Waiting at table.')
    if (sim.cup[i] > 0 && state === S.Idle) return t('Drinking a coffee.')
    if (asleep(sim, i)) return t(sim.city.obj[sim.pos[i]] === O.Bed ? 'Asleep in bed.' : 'Asleep on the floor.')
    const room = roomAt(sim.city, state === S.Going ? sim.target[i] : sim.pos[i])
    const where = room === NONE ? 'the street' : room === sim.home[i] ? 'home' : room === sim.work[i] ? 'work'
      : sim.city.rooms[room].kind === K.Shop ? (sim.ruin ? 'a shop to loot' : 'a shop') : 'a building'
    return `${t(state === S.Going ? 'Off to' : 'At')} ${t(where)}.`
  }
  // A job title in the page's language; a zombie's is what they were.
  const job = (i: number): string => {
    const title = jobTitle(sim, i), was = 'zombie, was a '
    return title.startsWith(was) ? `${t('zombie, was a')} ${t(title.slice(was.length))}${getLanguage() === 'ko' ? ')' : ''}` : sim.state[i] === S.Off ? `${t(title)} · ${t('off duty')}` : t(title)
  }
  function card(): void {
    if (chosen === NONE) return
    const i = chosen, home = sim.home[i], civ = sim.kind[i] === A.Civ, resident = civ || sim.was[i] === A.Civ
    say($('card-name'), fullName(sim, i))
    say($('card-who'), `${sim.age[i]} · ${t(sexOf(sim, i))} · ${job(i)}`)
    say($('card-handle'), handle(sim, i))
    say($('card-doing'), doing(i))
    followButton.setAttribute('aria-pressed', String(following))

    // The bars: a name, a word for it, and how full.
    const bars: [string, string, number, string][] = []
    // Health heads them, for whoever is alive (or walks): how much is left, and whether it is running out.
    if (sim.kind[i] !== A.None) {
      const zombie = sim.kind[i] === A.Zombie, left = healthOf(sim, i) / (zombie ? ZOMBIE_HEALTH : HEALTH)
      const word = sim.burn[i] ? 'burning' : sim.bleed[i] ? 'bleeding' : left >= 1 ? 'whole' : left > HEALTH_BAD ? 'hurt' : 'badly hurt'
      bars.push(['health', `${t(word)} · ${Math.ceil(left * 100)}%`, left, zombie ? PALETTE.zombie : HEALTH_COLOUR])
    }
    const belly = (): [string, string, number, string] => {
      const word = sim.food[i] < STARVING ? 'starving' : sim.food[i] < HUNGRY ? 'hungry' : 'fed'
      return ['belly', `${t(word)} · ${(sim.food[i] / DAY_TICKS).toFixed(1)} ${t('days')}`, sim.food[i] / FOOD_FULL, PALETTE.stock]
    }
    if (sim.kind[i] === A.Zombie) bars.push(['hunger', `${Math.round(sim.food[i] / TICKS_PER_HOUR)} ${t('h to starve')}`, sim.food[i] / DAY_TICKS, PALETTE.zombie])
    else if (civ) {
      const care = home !== NONE && sim.city.rooms[home].kind === K.Senior
      const coins = care ? t('none of their own') : sim.ruin ? `${sim.money[i]}, ${t('worth nothing now')}` : sim.money[i] < MEAL_PRICE ? `${sim.money[i]}, ${t('broke')}` : String(sim.money[i])
      bars.push(['coins', coins, sim.money[i] / COINS_FULL, PALETTE.rack])
      bars.push(belly())
      const rest = 1 - sim.tired[i] / TIRED_MAX
      bars.push(['rest', asleep(sim, i) ? 'asleep' : sim.tired[i] >= TIRED_MAX * 0.9 ? 'exhausted' : sim.tired[i] >= TIRED ? 'tired' : 'rested', rest, PALETTE.fridge])
      // Their own fear is the fright of what they saw, or the alarm of what they heard (the screams that sent them
      // into hiding without a sight of anything), fading as it does; never less than the city's.
      const fear = Math.max(sim.fear, sim.fright[i] / SCARE_MAX, sim.aware[i] / AWARE_TICKS)
      bars.push(['fear', FEAR_WORD[Math.min(FEAR_WORD.length - 1, Math.floor(fear * FEAR_WORD.length))], fear, PALETTE.scared])
    }
    // The services have no purse and no bed of their own, but they eat: at their canteen, while it keeps them (a clock at nought is one it does not).
    else if (sim.kind[i] !== A.None && sim.food[i] > 0) bars.push(belly())
    const barBox = $('card-bars')
    if (barBox.childElementCount !== bars.length) barBox.replaceChildren(...bars.map(() => {
      const row = make('div', '', 'stat'), track = make('div', '', 'track')
      track.append(make('div', '', 'fill'))
      row.append(make('span', '', 'name'), make('span', '', 'val'), track)
      return row
    }))
    bars.forEach(([name, text, full, colour], k) => {
      const row = barBox.children[k] as HTMLElement
      row.style.setProperty('--c', colour)
      say(row.children[0], t(name))
      say(row.children[1], t(text))
      row.querySelector<HTMLElement>('.fill')!.style.width = `${Math.min(1, Math.max(0, full)) * 100}%`
    })

    // The rest as a few short tags, only those that apply.
    const tags: string[] = []
    if (sim.infect[i] > 0) tags.push(`🩸 ${t('bitten ×')}${sim.bites[i]} · ${t('turns in')} ${Math.ceil(sim.infect[i] / TICK_HZ)} s`)
    if (sim.armed[i] && sim.kind[i] !== A.None) tags.push(`🔫 ${t(civ ? ARMED_HOW[sim.armed[i]] : sim.gun[i] === GUN.Shotgun ? 'a shotgun' : 'a pistol')}`)
    if (sim.builder[i]) tags.push(`🔨 ${t('a builder')}`)
    // The record, for anyone who has one: what they are, what they are held or wanted for, and how long is left of it.
    const record: [string, string][] = []
    if (civ && (sim.crook[i] || sim.crime[i] || sim.record[i] || sim.state[i] === S.Jailed)) {
      const jailed = sim.state[i] === S.Jailed
      record.push(['Status', t(jailed ? 'in custody' : sim.crime[i] ? 'wanted by the police' : 'at liberty')])
      if (sim.menace[i]) record.push(['Offender', t(MENACE_RANK[sim.menace[i]])])
      else if (sim.crook[i]) record.push(['Kind', t(sim.crook[i] === 2 ? 'a career criminal' : 'driven to it by hunger')])
      if (sim.crime[i]) record.push([jailed ? 'Held for' : 'Wanted for', t(CRIME_NAME[sim.crime[i]])])
      if (jailed) {
        const left = Math.max(0, sim.until[i] - sim.tick)
        record.push(['Sentence left', left >= DAY_TICKS ? `${(left / DAY_TICKS).toFixed(1)} ${t('days')}` : `${Math.ceil(left / TICKS_PER_HOUR)} ${t('hours')}`])
        record.push(['Release', clock(sim.until[i])])
      }
      record.push(['Convictions', String(sim.record[i])])
    }
    const recordBox = $('card-record'), recordKey = record.join('|')
    recordBox.hidden = !record.length
    if (recordBox.dataset.key !== recordKey) {
      recordBox.dataset.key = recordKey
      recordBox.querySelector('dl')!.replaceChildren(...record.flatMap(([name, value]) => [make('dt', t(name)), make('dd', value)]))
    }
    const tagBox = $('card-tags')
    if (tagBox.dataset.key !== tags.join('|')) {
      tagBox.dataset.key = tags.join('|')
      tagBox.replaceChildren(...tags.map(tag => make('span', tag)))
    }

    // The family: those who share the home, a click away.
    const kin: number[] = []
    if (resident) for (let j = 0; j < sim.start; j++) if (j !== i && sim.home[j] === home && (sim.kind[j] === A.Civ || sim.was[j] === A.Civ)) kin.push(j)
    $('card-kin').hidden = !resident || home === NONE
    if (resident && home !== NONE) say($('card-home'), sim.city.rooms[home].kind === K.Senior ? `${t('The care home')} · ${kin.length + 1} ${t('in the room')}` : kin.length ? `${t('Family of')} ${kin.length + 1}` : t('Lives alone'))
    const key = kin.join()
    if (family.dataset.kin !== key) {
      family.dataset.kin = key
      family.replaceChildren(...kin.map(j => {
        const li = make('li'), button = make('button')
        button.type = 'button'
        button.dataset.slot = String(j)
        button.onclick = () => choose(j, following)
        button.append(make('span', '', 'dot'), make('span', '', 'name'), make('span', '', 'job'))
        li.append(button)
        return li
      }))
    }
    for (const button of family.querySelectorAll('button')) {
      const j = Number(button.dataset.slot)
      ;(button.children[0] as HTMLElement).style.background = colourOf(j)
      say(button.children[1], `${firstName(sim, j)}, ${sim.age[j]}${sim.kind[j] === A.None ? ` ${t('(dead)')}` : ''}`)
      say(button.children[2], job(j))
    }
  }

  // The stock window (spec §14): a click on a rack, a fridge, a shelf or a counter shows
  // what is left there, and rings the cell. It is kept up to date while it is open.
  const stockWin = wins.get('stock')!
  let stockCell = NONE
  function stockCard(): void {
    if (!stockWin.open || stockCell === NONE) return
    const { city } = sim
    const thing = city.obj[stockCell], room = city.id[stockCell], kind = city.rooms[room].kind
    const rows: [string, string, number, string][] = []
    if (thing === O.Rack || thing === O.RackShot) {
      say($('stock-name'), t('Armory'))
      const full = Math.max(1, ARMS_PER_OFFICER * opened.police), pistols = sim.arms - sim.shotguns
      rows.push(['pistols on the racks', pistols.toLocaleString(), pistols / full, PISTOL_COLOUR])
      rows.push(['shotguns on the racks', sim.shotguns.toLocaleString(), sim.shotguns / full, SHOTGUN_COLOUR])
    } else if (kind === K.Cafe) {
      say($('stock-name'), t('Cafe'))
      rows.push(['coins in the till', sim.till[room].toLocaleString(), sim.till[room] / TILL_BAR, PALETTE.rack])
      rows.push([staffed(sim, room) ? 'someone is at the counter' : 'shut: nobody at the counter', '', 0, PALETTE.person])
    } else if (kind === K.Restaurant) {
      const kitchen = sim.kitchen[city.rooms[room].building]
      say($('stock-name'), t('Kitchen'))
      rows.push(['meals in the larder', sim.stock[kitchen].toLocaleString(), sim.stock[kitchen] / SHOP_CAP, PALETTE.stock])
      rows.push(['coins in the till', sim.till[kitchen].toLocaleString(), sim.till[kitchen] / TILL_BAR, PALETTE.rack])
      rows.push([sim.tick - sim.tended[kitchen] <= KITCHEN_LEFT ? 'the cook is in' : 'no cook in the kitchen', '', 0, PALETTE.person])
    } else if (kind === K.Shop) {
      say($('stock-name'), t('Shop'))
      rows.push(['meals on the shelves', sim.stock[room].toLocaleString(), sim.stock[room] / SHOP_CAP, PALETTE.stock])
      rows.push(['coins in the till', sim.till[room].toLocaleString(), sim.till[room] / TILL_BAR, PALETTE.rack])
      rows.push([staffed(sim, room) ? 'open: the keeper is in' : 'shut: nobody at the counter', '', 0, PALETTE.person])
    } else {
      say($('stock-name'), t(kind === K.Senior ? 'Care home fridge' : kind === K.Home ? 'Fridge' : 'Canteen'))
      rows.push(['meals in the fridge', sim.stock[room].toLocaleString(), sim.stock[room] / Math.max(1, sim.heads[room] * FRIDGE_START), PALETTE.fridge])
      rows.push(['people it feeds', String(sim.heads[room]), sim.heads[room] / HOUSEHOLD_BAR, PALETTE.person])
      if (kind === K.Senior) rows.push(['coins in the till', sim.till[room].toLocaleString(), sim.till[room] / TILL_BAR, PALETTE.rack])
    }
    say($('stock-where'), `${stockCell % W}, ${Math.floor(stockCell / W)}`)
    const box = $('stock-rows')
    if (box.childElementCount !== rows.length) box.replaceChildren(...rows.map(() => {
      const row = make('div', '', 'stat'), track = make('div', '', 'track')
      track.append(make('div', '', 'fill'))
      row.append(make('span', '', 'name'), make('span', '', 'val'), track)
      return row
    }))
    rows.forEach(([name, value, full, colour], k) => {
      const row = box.children[k] as HTMLElement
      row.style.setProperty('--c', colour)
      say(row.children[0], t(name))
      say(row.children[1], value)
      row.querySelector<HTMLElement>('.fill')!.style.width = `${Math.min(1, Math.max(0, full)) * 100}%`
    })
  }
  stockWin.addEventListener('close', () => { stockCell = NONE; paint() })
  $('stock-goto').onclick = () => {
    if (stockCell === NONE) return
    view.tx = stockCell % W + 0.5
    view.tz = Math.floor(stockCell / W) + 0.5
    paint()
  }

  // The death report: the toll as one bar split by cause, a bar a cause with its share, and the force's losses.
  function toll(box: HTMLElement): void {
    const causes = Object.keys(CAUSE_NAME).map(Number).sort((a, b) => sim.toll[b] - sim.toll[a])
    const total = sim.dead, most = Math.max(1, ...sim.toll)
    const head = make('div', total.toLocaleString(), 'toll-total'), stack = make('div', '', 'stack')
    head.append(make('small', `${t('dead of')} ${sim.start.toLocaleString()} · ${sim.zombies.toLocaleString()} ${t('turned and still walking')}`))
    stack.setAttribute('role', 'img')
    stack.setAttribute('aria-label', 'The dead by cause, as shares of the toll')
    const chart = (rows: [string, number, number, string][], share: boolean): HTMLElement => {
      const grid = make('div', '', 'chart')
      for (const [name, count, of, colour] of rows) {
        const track = make('div', '', 'track'), fill = make('div', '', 'fill'), figure = make('span', count.toLocaleString(), 'count')
        fill.style.width = `${count / Math.max(1, of) * 100}%`
        fill.style.background = colour
        track.append(fill)
        if (share && total) figure.append(make('small', `${Math.round(count / total * 100)}%`))
        const label = make('span', name, count ? '' : 'none')
        if (!count) figure.classList.add('none')
        grid.append(label, track, figure)
      }
      return grid
    }
    for (const cause of causes) {
      if (!sim.toll[cause]) continue
      const part = make('div')
      part.style.width = `${sim.toll[cause] / Math.max(1, total) * 100}%`
      part.style.background = CAUSE_COLOUR[cause]
      part.title = `${t(CAUSE_NAME[cause])}: ${sim.toll[cause].toLocaleString()}`
      stack.append(part)
    }
    // Those a service opened with, less those it still has. (Counted off what each slot last was, an officer who
    // turned and was then put down had last been a zombie, and was nobody's loss: the figures stayed at nought.)
    const gone = (then: number, now: number): number => Math.max(0, then - now)
    const force: [string, number, number, string][] = [
      ['police', gone(opened.police, sim.police), opened.police, PALETTE.police], ['medics', gone(opened.medics, sim.medics), opened.medics, PALETTE.medic],
      ['guards', gone(opened.guards, sim.guards), opened.guards, PALETTE.guard], ['firefighters', gone(opened.firefighters, sim.firefighters), opened.firefighters, PALETTE.firefighter],
    ]
    if (sim.army) force.push(['soldiers', gone(sent, sim.soldiers), Math.max(1, sent), PALETTE.soldier])
    box.replaceChildren(
      head, stack, make('h3', t('By cause')), chart(causes.map(c => [t(CAUSE_NAME[c]), sim.toll[c], most, CAUSE_COLOUR[c]]), true),
      make('h3', t('The services lost, of those they opened with')), chart(force.map(([name, ...rest]) => [t(name), ...rest]), false),
    )
  }

  // The end (spec §17): nobody alive after an outbreak with the army not in the city, or the zone sterilised.
  const finish = (): void => {
    const sterile = sim.army === 3
    if (ended || !(sterile || (sim.outbreak && sim.alive === 0 && sim.army !== 1 && sim.army !== 2))) return
    ended = true
    pace()
    for (const button of $('speeds').querySelectorAll('button')) button.disabled = true
    // There is nothing to come back to: the game put away is dropped, and no more are.
    dropGame()
    say($('end-text'), t(sterile ? 'Zone sterilised' : 'No survivors'))
    $('end').hidden = false
  }
  const report = (): void => {
    const lasted = sim.tick - Math.round(START_HOUR * TICKS_PER_HOUR)
    say($('report-title'), `${t('The city lasted')} ${Math.floor(lasted / DAY_TICKS)} ${t('days')} ${t('and')} ${Math.floor(lasted % DAY_TICKS / TICKS_PER_HOUR)} ${t('hours')}`.replace(/  +/g, ' '))
    const { samples } = desk, chart = $('report-chart')
    const most = Math.max(1, sim.start), across = Math.max(1, samples.length - 1)
    chart.replaceChildren(...SERIES.map(([name, colour]) => {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline')
      line.setAttribute('points', samples.map((s, k) => `${(k / across * CHART[0]).toFixed(1)},${(CHART[1] - s[name] / most * CHART[1]).toFixed(1)}`).join(' '))
      line.setAttribute('fill', 'none')
      line.setAttribute('stroke', colour)
      line.setAttribute('stroke-width', '2')
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title')
      title.textContent = name
      line.append(title)
      return line
    }))
    toll($('report-toll'))
    $<HTMLDialogElement>('report').showModal()
  }
  // What was said and reported is in its own windows, a button each: the report is put away and the window opened.
  for (const [button, win] of [['report-feed', 'social'], ['report-news', 'newswin']] as const) {
    $(button).onclick = () => { $<HTMLDialogElement>('report').close(); open(wins.get(win)!) }
  }
  // A chart under the pointer says what it shows there: the hour, and each count at it.
  const probe = (svg: HTMLElement): void => {
    const tip = make('div', '', 'chart-tip'), rule = make('div', '', 'chart-rule')
    tip.hidden = rule.hidden = true
    svg.parentElement!.classList.add('charted')
    svg.after(tip, rule)
    svg.onpointerleave = () => { tip.hidden = rule.hidden = true }
    svg.onpointermove = e => {
      const { samples } = desk
      if (!samples.length) return
      const box = svg.getBoundingClientRect(), share = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
      const sample = samples[Math.round(share * (samples.length - 1))]
      const rows = SERIES.map(([name, colour]) => {
        const row = make('div'), dot = make('i')
        dot.style.background = colour
        row.append(dot, make('span', t(SERIES_NAME[name])), make('b', sample[name].toLocaleString()))
        return row
      })
      tip.replaceChildren(make('time', clock(sample.tick)), ...rows)
      tip.hidden = rule.hidden = false
      // Beside the pointer, on whichever side has the room.
      // Placed in the chart's parent, by where the chart lies in it (a drawing has no offsets of its own to read).
      const parent = svg.parentElement!, around = parent.getBoundingClientRect()
      const x = e.clientX - around.left + parent.scrollLeft, y = box.top - around.top + parent.scrollTop, right = share < 0.5
      rule.style.left = `${x}px`
      rule.style.top = `${y}px`
      rule.style.height = `${box.height}px`
      tip.style.top = `${y + CHART_TIP_GAP}px`
      tip.style.left = right ? `${x + CHART_TIP_GAP}px` : ''
      tip.style.right = right ? '' : `${parent.clientWidth - x + CHART_TIP_GAP}px`
    }
  }
  probe($('report-chart'))
  probe($('history'))
  $('report-open').onclick = report
  $('again').onclick = () => { $<HTMLDialogElement>('report').close(); newGame() }
  $('deaths-open').onclick = () => { toll($('deaths-table')); $<HTMLDialogElement>('deaths').showModal() }
  const armyBox = $<HTMLDialogElement>('army'), squadsBox = $<HTMLInputElement>('squads')
  squadsBox.max = String(MAX_SQUADS)
  squadsBox.value = String(SQUADS)
  // The force's strength as bars that grow with it: each bar a few squads, taller than the last.
  const bars = $('squads-bars')
  bars.replaceChildren(...Array.from({ length: FORCE_BARS }, (_, k) => {
    const bar = make('i')
    bar.style.height = `${FORCE_BAR_MIN + (100 - FORCE_BAR_MIN) * k / (FORCE_BARS - 1)}%`
    return bar
  }))
  const force = (): void => {
    const squads = Number(squadsBox.value), share = squads / MAX_SQUADS
    const lit = Math.ceil(share * FORCE_BARS)
    ;[...bars.children].forEach((bar, k) => {
      bar.classList.toggle('on', k < lit)
      bar.classList.toggle('heavy', k >= FORCE_BARS / 2)
      bar.classList.toggle('max', k >= FORCE_BARS * 0.8)
    })
    say($('squads-tier'), t(FORCE_TIER.find(([upTo]) => squads <= upTo)![1]))
    say($('squads-count'), `${squads} ${t(squads === 1 ? 'squad' : 'squads')} · ${(squads * SQUAD).toLocaleString()} ${t('soldiers')}`)
  }
  squadsBox.oninput = force
  force()
  $('army-open').onclick = () => { if (armyBar()) toast(t(armyBar())); else armyBox.showModal() }
  armyBox.onclose = () => {
    if (armyBox.returnValue !== 'send' || !dispatchArmy(sim, Number(squadsBox.value) || SQUADS)) return
    hud()
    paint()
  }

  // Whether the next frame must paint (see the frame loop below).
  let dirty = true
  function paint(): void { dirty = true }

  // The names of the buildings, floating over them at any zoom, when the option is on.
  const labelBox = $('labels')
  const named = sim.city.buildings.flatMap(b => KIND_NAME[b.kind] ? [{ b, el: make('span') }] : [])
  // And the names of the streets, lying along them: one every so far down a long street, at the middle of its width.
  const streets = streetNames(sim.city).flatMap((name, k) => {
    const seg = sim.city.segs[k], along = seg.w >= seg.h, long = along ? seg.w : seg.h
    // (A cottage's lane is too short to letter, and has its street's name anyway.)
    if (isLane(seg)) return []
    const count = Math.max(1, Math.round(long / STREET_NAME_EVERY))
    return Array.from({ length: count }, (_, n) => {
      const at = (n + 0.5) / count * long
      return { name, x: along ? seg.x + at : seg.x + seg.w / 2, z: along ? seg.y + seg.h / 2 : seg.y + at, dx: along ? 1 : 0, dz: along ? 0 : 1, el: make('span', '', 'street') }
    })
  })
  labelBox.replaceChildren(...named.map(n => n.el), ...streets.map(s => s.el))
  const labels = (): void => {
    const show = options.labels, lettered = options.streets && view.zoom >= STREET_NAME_ZOOM
    labelBox.hidden = !show && !lettered
    for (const { el } of named) el.hidden = !show
    for (const s of streets) {
      const [px, py] = lettered ? scene.toScreen(s.x, s.z, 0) : [-1, -1]
      s.el.hidden = px < 0 || py < 0 || px > innerWidth || py > innerHeight
      if (s.el.hidden) continue
      // Turned to lie along the road as it is seen, and never upside down.
      const [qx, qy] = scene.toScreen(s.x + s.dx, s.z + s.dz, 0)
      let turn = Math.atan2(qy - py, qx - px)
      if (turn > Math.PI / 2) turn -= Math.PI
      else if (turn < -Math.PI / 2) turn += Math.PI
      say(s.el, streetText(s.name) ?? s.name)
      s.el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%) rotate(${turn.toFixed(3)}rad)`
    }
    if (!show) return
    for (const { b, el } of named) {
      const [px, py] = scene.toScreen(b.x + b.w / 2, b.y + b.h / 2)
      const off = px < 0 || py < 0 || px > innerWidth || py > innerHeight
      el.hidden = off
      if (!off) el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`
    }
  }

  // The options: kept in the browser, applied at once. A change of language redraws
  // everything the page has written.
  // Quality: a row of four, low to ultra.
  const qualityBox = $<HTMLSelectElement>('opt-quality')
  ;[...qualityBox.options].forEach(option => { option.dataset.en ??= option.text })
  qualityBox.value = options.quality
  redraw(qualityBox)
  scene.setQuality(options.quality)
  qualityBox.onchange = () => { options.quality = qualityBox.value as typeof options.quality; saveOptions(options); scene.setQuality(options.quality); paint() }
  const roofsBox = $<HTMLInputElement>('opt-roofs')
  roofsBox.checked = options.roofs
  scene.setRoofs(options.roofs)
  roofsBox.onchange = () => { options.roofs = roofsBox.checked; saveOptions(options); scene.setRoofs(options.roofs); paint() }
  const labelsBox = $<HTMLInputElement>('opt-labels')
  const relabel = (): void => {
    translatePage()
    retell()
    legend()
    $('counts').replaceChildren()
    for (const { b, el } of named) el.textContent = t(KIND_NAME[b.kind]!)
    ;[...sizeBox.options].forEach(option => { option.text = t(SIZE_NAME[option.value as MapSize]) })
    ;[...qualityBox.options].forEach(option => { option.text = t(option.dataset.en!) })
    for (const select of segments.keys()) redraw(select)
    $('seed-label').textContent = `${t('seed')} ${seed}`
    $('feed').dataset.empty = t('No posts yet.')
    $('news-list').dataset.empty = t('No news yet.')
    pace()
    force()
    lab(null)
    hud()
    paint()
  }
  labelsBox.checked = options.labels
  labelsBox.onchange = () => { options.labels = labelsBox.checked; saveOptions(options); paint() }
  const streetsBox = $<HTMLInputElement>('opt-streets')
  streetsBox.checked = options.streets
  streetsBox.onchange = () => { options.streets = streetsBox.checked; saveOptions(options); paint() }
  relabelGame = relabel
  relabel()

  // The bottom bar flashes a headline, and the news window keeps it.
  const publish = (told_: Headline): void => {
    const item = make('li'), words = make('div')
    tell(words, () => headlineText(told_))
    headlineAt = told_.tick
    const when = make('time')
    tell(when, () => clock(told_.tick))
    const story = make('p')
    tell(story, () => detailText(told_))
    item.append(when, words, story)
    newsList.prepend(item)
    announce('news', () => headlineText(told_), 'newswin', item)
  }
  // One paint a frame at most, and none while the clock is stopped and nothing moves.
  const advance = (ticks: number): void => {
    for (let k = 0; k < ticks; k++) {
      step(sim)
      if (sim.tick % NEWS_EVERY) continue
      const headline = look(desk, sim)
      if (!headline) continue
      publish(desk.headlines.at(-1)!)
    }
    // The events since the last frame, each perhaps a post.
    for (let k = 0; k < sim.events.length; k += 2) {
      const post = postFor(sim, sim.events[k], sim.events[k + 1], Math.random)
      if (post) { waiting.push(post); timeline.push(post) }
    }
    sim.events.length = 0
    if (waiting.length > MAX_POSTS) waiting.splice(0, waiting.length - MAX_POSTS)
    finish()
    hud()
    paint()
  }
  window.__step = advance
  // For looking at a place from the console: the view to a cell, at a zoom.
  window.__look = (x, z, zoom) => { view.tx = x; view.tz = z; zoomAt(view, zoom, 0, 0, 0, 0); paint() }
  let owed = 0, last = performance.now()
  const held = new Set<string>()
  addEventListener('keyup', e => held.delete(e.key.toLowerCase()))
  addEventListener('blur', () => held.clear())
  const frame = (now: number): void => {
    tick(now)
    // The clock stands still behind a window that takes the whole page: New Game, Options, the reports.
    if (!document.querySelector('dialog:modal, dialog.full[open]')) owed += (now - last) / 1000 * TICK_HZ * PACE * SPEEDS[speedBox.selectedIndex]
    if (held.size) {
      // The camera goes the way of the keys held, so the ground is dragged the other way; it lets go of whoever it followed.
      const by = (now - last) / 1000 * MOVE_SPEED
      let dx = 0, dy = 0
      for (const key of held) { dx += MOVE_KEY[key][0]; dy += MOVE_KEY[key][1] }
      pan(view, -dx * by, -dy * by)
      if (following) { following = false; card() }
      dirty = true
    }
    last = now
    const ticks = Math.min(Math.floor(owed), MAX_STEPS_PER_FRAME)
    // What a slow frame cannot run is dropped, not owed: the city slows rather than stalls.
    owed = Math.min(owed - ticks, 1)
    if (ticks) advance(ticks)
    // Posts come out only while the clock runs: a paused city says nothing.
    if (ticks && waiting.length && ++sincePost >= POST_EVERY[sim.rank]) { sincePost = 0; show(waiting.shift()!) }
    if (following && chosen !== NONE) {
      // By where the figure is drawn, so the view glides with it and does not hop from cell to cell.
      const [x, z] = scene.where(chosen)
      if (x !== view.tx || z !== view.tz) { view.tx = x; view.tz = z; dirty = true }
    }
    // While the clock runs every frame is painted: people glide, flames lick, doors swing.
    if (dirty || aiming || SPEEDS[speedBox.selectedIndex]) {
      dirty = false
      // Between ticks the figures glide: how far the clock has got towards the next one.
      // The open card's picture is drawn with the frame: the person's while one is chosen, else the thing's.
      const cam = chosen !== NONE ? $<HTMLCanvasElement>('card-face') : stockWin.open && stockCell !== NONE ? $<HTMLCanvasElement>('stock-face') : undefined
      scene.render(view, chosen, SPEEDS[speedBox.selectedIndex] ? owed : 1, stockWin.open ? stockCell : NONE, cam)
      labels()
      window.__paints!++
    }
    requestAnimationFrame(frame)
  }
  // A game asked for again: the one put away is poured into this one, made from the same settings, and the
  // windows are filled with what it had said. One that will not open is dropped, and this new game stands.
  type KeptGame = { save: Save; view: View; posts: Post[] }
  if (asked.resume) try {
    await stage('Opening the saved game…')
    const kept = await keptGame() as KeptGame
    restore(sim, desk, kept.save)
    Object.assign(view, kept.view)
    for (const strain of STRAINS) $<HTMLInputElement>(`dna-${strain}`).checked = sim[strain]
    for (const headline of desk.headlines) publish(headline)
    timeline.push(...kept.posts)
    for (const post of kept.posts.slice(-MAX_POSTS)) show(post)
  } catch (error) {
    console.error(error)
    dropGame()
    toast(t('The saved game could not be opened: this is a new one.'))
  }
  loading.hidden = true
  let keptAt = -1
  const keep = (): void => {
    if (ended || sim.tick === keptAt) return
    keptAt = sim.tick
    const game: KeptGame = { save: snapshot(sim, desk), view: { ...view }, posts: timeline }
    keepGame({ start: { ...asked, resume: false }, tick: sim.tick, alive: sim.alive }, game).catch(error => console.error(error))
  }
  // At once too, so the game on offer after a reload is always this one, never the one before it.
  keep()
  setInterval(keep, AUTOSAVE_MS)
  addEventListener('visibilitychange', () => { if (document.hidden) keep() })
  addEventListener('pagehide', keep)
  hud()
  requestAnimationFrame(frame)

  const resize = (): void => {
    scene.resize(canvas.clientWidth, canvas.clientHeight)
    paint()
  }
  addEventListener('resize', resize)
  resize()

  // The tools: the hand drags and picks a person; the zombie and the fire put one down at a click.
  const hand = $<HTMLInputElement>('tool-hand'), zombieTool = $<HTMLInputElement>('tool-zombie'), fireTool = $<HTMLInputElement>('tool-fire'), hammerTool = $<HTMLInputElement>('tool-hammer')
  let moved = 0
  // Where each finger (or the mouse, while its button is down) is on the view: one drags it, two pinch it.
  const fingers = new Map<number, [number, number]>()
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, [e.offsetX, e.offsetY])
    // A second finger down, and nothing that follows is a tap.
    moved = fingers.size === 1 ? 0 : Infinity
  }
  // With a tool in hand the cell under the pointer is washed in its colour: where a click would land.
  // Whoever the zombie tool would turn at a point on the ground: the nearest drawn within TURN_R of it, or NONE. By
  // where they are drawn, which behind a desk or a counter is not the middle of their cell.
  const prey = (gx: number, gy: number): number => {
    let victim = NONE, least = TURN_R * TURN_R
    for (let i = 0; i < sim.n; i++) {
      if (sim.kind[i] === A.None || sim.kind[i] === A.Zombie) continue
      const [px, pz] = scene.where(i), far = (px - gx) ** 2 + (pz - gy) ** 2
      if (far < least) { least = far; victim = i }
    }
    return victim
  }
  // What a tool would do where the pointer is, shown before the click: the zombie tool a red edge round the person it
  // would turn, or a sight on the ground where it would put one down; the fire tool a flame; the hammer a box.
  let aiming = false
  const aim = (e: PointerEvent | null): void => {
    const colour = zombieTool.checked ? PALETTE.zombie : fireTool.checked ? PALETTE.fire : hammerTool.checked ? PALETTE.rack : ''
    let cell = NONE, victim = NONE
    if (e && colour) {
      const [gx, gy] = groundAt(view, e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight)
      const x = Math.floor(gx), y = Math.floor(gy)
      if (x >= 0 && x < W && y >= 0 && y < H) cell = y * W + x
      if (zombieTool.checked) victim = prey(gx, gy)
    }
    scene.target(victim)
    scene.hover(victim !== NONE ? NONE : cell, colour, zombieTool.checked ? 'sight' : fireTool.checked ? 'flame' : 'box')
    // The sight turns and the flame licks: painted every frame while one is up, with the clock stopped too.
    aiming = cell !== NONE && victim === NONE && (zombieTool.checked || fireTool.checked)
    paint()
  }
  canvas.onpointerleave = () => aim(null)
  // Another tool picked: what the last one showed is cleared till the pointer moves again.
  for (const tool of [hand, zombieTool, fireTool, hammerTool]) tool.addEventListener('change', () => aim(null))
  canvas.onpointermove = e => {
    const was = fingers.get(e.pointerId)
    aim(fingers.size > 1 ? null : e)
    if (!was) return
    const dx = e.offsetX - was[0], dy = e.offsetY - was[1]
    if (fingers.size === 2) {
      // Two fingers: the view goes with the point between them, and grows or shrinks about it as they part or close.
      const other = [...fingers].find(([id]) => id !== e.pointerId)![1]
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]), after = Math.hypot(e.offsetX - other[0], e.offsetY - other[1])
      pan(view, dx / 2, dy / 2)
      if (before > 0) zoomAt(view, view.zoom * after / before, (e.offsetX + other[0]) / 2, (e.offsetY + other[1]) / 2, canvas.clientWidth, canvas.clientHeight)
    } else pan(view, dx, dy)
    was[0] = e.offsetX
    was[1] = e.offsetY
    moved += Math.abs(dx) + Math.abs(dy)
    // Dragging the view lets go of whoever it followed.
    if (moved > CLICK_SLOP && following) { following = false; card() }
    paint()
  }
  canvas.onpointercancel = e => { fingers.delete(e.pointerId); aim(null) }
  canvas.onpointerup = e => {
    fingers.delete(e.pointerId)
    // A finger lifted leaves nothing hovering over the map.
    if (e.pointerType !== 'mouse') aim(null)
    if (moved > CLICK_SLOP || e.button !== 0) return
    const [gx, gy] = groundAt(view, e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight)
    const x = Math.floor(gx), y = Math.floor(gy)
    if (x < 0 || x >= W || y < 0 || y >= H) return
    const cell = y * W + x
    if (zombieTool.checked) {
      // A click on someone turns them: on where they are drawn, which behind a desk or a counter is not the middle
      // of their cell, so the cell under the pointer alone put a new zombie down beside them instead.
      const victim = prey(gx, gy)
      // ponytail: one a click; the spec's held-down line of them is still to do.
      if (victim !== NONE) zombify(sim, victim)
      else if (!place(sim, cell)) toast(t('No room for a zombie there.'))
    } else if (fireTool.checked) {
      // The clicked cell, or the nearest with fuel of the eight round it.
      const round = [0, 1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1]
      if (!round.some(d => ignite(sim, cell + d))) toast(t(sim.city.tile[cell] === T.Street ? 'A street will not burn.' : 'Nothing there will burn.'))
    } else if (hammerTool.checked) {
      const hit = demolish(sim, cell)
      if (hit !== HIT.Broken) toast(t(hit === HIT.Proof ? 'That cannot be destroyed.' : 'Nothing there to break.'))
      paint()
    } else {
      // A rack, a fridge, a shelf or a counter with nobody standing on it: its stock, not a person.
      if (STOCKED.has(sim.city.obj[cell]) && !sim.crowd[cell]) {
        stockCell = cell
        if (!stockWin.open) open(stockWin)
        stockCard()
        choose(NONE, false)
        return
      }
      let best = NONE, least = PICK_R * PICK_R
      for (let i = 0; i < sim.n; i++) {
        if (sim.kind[i] === A.None && sim.body[sim.pos[i]] !== i + 1) continue
        const far = (sim.pos[i] % W + 0.5 - gx) ** 2 + (Math.floor(sim.pos[i] / W) + 0.5 - gy) ** 2
        // The living before a body on the same cell.
        if (far < least || (far === least && sim.kind[i] !== A.None)) { least = far; best = i }
      }
      // A click on another person keeps the camera's follow if it was on; on nobody, it lets go.
      choose(best, following)
    }
    hud()
    paint()
  }
  // A right click lets go of the chosen person.
  canvas.oncontextmenu = e => {
    e.preventDefault()
    // First whatever is chosen is let go of (a person, or a fridge, shelf or rack); with nothing chosen, the tool goes back to the hand.
    if (chosen !== NONE || stockWin.open) { choose(NONE, false); stockWin.close() } else hand.checked = true
  }
  // ponytail: the turn snaps; tween it if it feels abrupt.
  const turn = (by: number): void => { rotate(view, by); paint() }
  $('turn-left').onclick = () => turn(-1)
  $('turn-right').onclick = () => turn(1)
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'number') return
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const key = e.key.toLowerCase()
    // Over a modal window no key reaches the game, but the key that opened it shuts it again.
    const modal = document.querySelector<HTMLDialogElement>('dialog:modal')
    if (modal) { if (MODAL_KEY[key] === modal.id) modal.close(); return }
    // With the menu down, its letters pick from it and Escape puts it away.
    if (!menu.hasAttribute('hidden')) {
      if (key === 'n') $('menu-new').click()
      else if (key === 'o') $('menu-options').click()
      else if (key === 'a') $('menu-about').click()
      else if (key === 'escape') showMenu(false)
      return
    }
    if (key in MOVE_KEY) held.add(key)
    else if (key === 'q') turn(-1)
    else if (key === 'e') turn(1)
    else if (key === 'i') toggle('social')
    else if (key === 'g') $('dna-open').click()
    else if (key === 'n') toggle('newswin')
    else if (key === 'l') toggle('legendwin')
    else if (key === 'k') $('deaths-open').click()
    else if (key === 'm') $('army-open').click()
    else if (key === 'p') pause()
    else if (key === 'h') hand.checked = true
    else if (key === 'z') zombieTool.checked = true
    else if (key === 'f') fireTool.checked = true
    else if (key === 'x') hammerTool.checked = true
    // A digit is the speed on that button of the row: 1×, 2×, 4×, 8×.
    else if (key >= '1' && Number(key) <= SPEEDS_SHOWN) { speedBox.selectedIndex = Number(key); pace() }
    else if (key === '+' || key === '=') { speedBox.selectedIndex = Math.min(speedBox.selectedIndex + 1, SPEEDS.length - 1); pace() }
    else if (key === '-') { speedBox.selectedIndex = Math.max(speedBox.selectedIndex - 1, 0); pace() }
    // Escape shuts the window last touched; with none open it brings down the menu.
    else if (key === 'escape') {
      const front = [...wins.values()].filter(w => w.open).sort((a, b) => Number(b.style.zIndex) - Number(a.style.zIndex))[0]
      if (front) front.close()
      else showMenu(true)
    }
  })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    zoomAt(view, view.zoom * 2 ** (-e.deltaY / WHEEL_DOUBLE), e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight)
    paint()
  }, { passive: false })
}
