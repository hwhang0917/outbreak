# Outbreak: the game specification

A seeded pixel city of up to ten thousand people living through days and nights, into which the player drops zombies and watches the society hold or fall. This document is the complete behavioural specification, written so the same game can be built again in another engine. It describes what happens and with which numbers, not how the current TypeScript does it. Where the current implementation made a choice that matters for the feel of the game, the choice is given and marked as such. Sections 1 to 17 are the game; 18 lists every tuning constant; 19 lists the invariants and test scenarios a port should keep.

Units: a **cell** is one map unit (one pixel of the city). A **tick** is one simulation step; 30 ticks are a simulated second (TICK_HZ 30). A **day** is 3,600 ticks (DAY_TICKS); an **hour** is 150 ticks. At the page's 1× speed the simulation runs at half real time (PACE 0.5): a day takes four real minutes.

---

## 1. The world

### 1.1 Grid and tiles
- The map is 480 × 270 cells (W × H). Every cell has one **tile**: Street, Ground (grass or yard), Field (farmland, walkable), Wall, Floor (inside a room), DoorClosed, DoorOpen, DoorBroken, Hole (a wall a horde has broken through).
- Walkability: people walk Street, Ground, Field, Floor and any Door state. **Nobody walks a Hole except zombies**; a Hole is a wall to people. Zombies cannot open a closed door; they pound it (1.6).
- Every cell carries a **base colour** for drawing (by tile and zone), an **id** (the room it is part of, or the street segment, or the building for walls), and an **object** (furniture, see 1.4).

### 1.2 Zones and generation
Everything is generated from a seed (random unless the URL pins one) and a population count (default PEOPLE 10,000). Same seed and count, same city.
1. **Downtown centre**: a point within 0.3 of the map size of the middle (CENTRE_WANDER). Zones are ellipses around it: inside 0.5 of the half-size is **downtown**, outside 0.85 is **rural**, between is **suburb** (ZONE_RADIUS).
2. **Ring road** 3 cells wide around the map, then streets by recursive splitting of blocks: a block longer than BLOCK_MAX by zone (32, 56, 120) is cut; no block thinner than MIN_BLOCK 8. Street width by zone: 4, 3, 2 (STREET_W). Each straight piece of street is a **segment**; a segment next-hop matrix is precomputed for routing between segments.
3. **Lots** along each block face: depth by zone [12–16], [18–24], [30–40]; width [8–14], [12–18], [30–50] (LOT_DEPTH, LOT_W); minimum lot 6. Downtown lots have no setback; suburb lots sit 2–4 cells back with 1-cell side gaps; rural lots 2 cells back, and a rural **house** is only 14–22 cells wide along the face, placed at one end of the lot (HOUSE).
4. **Buildings**: a walled rectangle per lot (outer size at least MIN_BUILDING 6), split into **rooms** by BSP; rooms longer than ROOM_MAX by kind are split (home 5, office 10, shop 12, station 12, hospital 10, college 12, care home 7, prison 10); no room smaller than MIN_ROOM 3. Every split gets an internal **door**; a wall with 6 or more door-able cells gets two doors (SECOND_DOOR_LEN); doors in one wall are at least 3 cells apart (DOOR_GAP). **Street doors**: one per 40 floor cells (CELLS_PER_DOOR), so a full house empties in a morning. Each building has a **door tree** for routing between its rooms and an **anchor** cell on the street outside its main door.
5. **Kinds**: blocks within a 40-cell district square share a kind (DISTRICT). District odds by zone, over home / office / shop / farm / station / hospital / college / care home / prison: downtown 60/25/15, suburb 85/0/5/0/0/0/10 (a college district: its first lot is widened to 26–36 cells and becomes the college; the rest are homes), rural 100 homes except that rural lots pick one of home 30 / shop 0 / farm 70 individually (KIND_ODDS rural row: 30, 0, 0, 70). A **farm** is a Field lot with no walls, entered from any street beside it.
6. **Civic buildings, picked by size** after the lots exist: the three biggest downtown buildings become the **police station**, the **hospital** and the **fire station** (K.FireStation, rooms of desks, ROOM_MAX 12); the biggest house outside downtown becomes the **care home** (kind Senior) and the next biggest the **prison**. On seed 1 the station and hospital have six rooms each.
7. **The armory**: the station's smallest room; one **Rack** object placed corner-first in it.
8. **Street lamps** every 26 cells along each segment, on its first row or column (LAMP_EVERY).

### 1.3 Rooms
A room records its rectangle, kind, building, cell count, and its doors. Rooms are listed per kind. Rooms of kind Home hold one **family** each (2.1). Station rooms hold desks and cells; hospital rooms hold ward beds; prison rooms hold cells.

### 1.4 Furniture (objects on floor cells)
None, Bed, Fridge, Desk, Counter, Shelf, Cell, Ward, Rack. Every room has at least one of what its kind needs (FURNISH): home → Bed and Fridge; office → Desk; shop → Counter and Shelf; farm → nothing; station → Desk and Cell; hospital → Ward (beds on every row of the room, staggered: about a hundred on seed 1); college → Desk; care home → Bed and Fridge; prison → Cell. Furniture is "used" by standing on its cell. The **seat** a person goes to stand on in a room, by kind (SEAT): home Bed (at night only), office Desk, shop Counter, station Desk, hospital Ward, college Desk, care home Bed.

### 1.5 Colours (PALETTE, for the legend and any port's defaults)
street #2b2b2e, downtown ground #5a5a58, rural ground #4f7a3a, field #8a7a2a, wall #161618, floor #8d8a84, door closed #7a4a1e, open #c8a06a, broken #3a2412, hole #2c2622; person #f2efe6, scared #ffd23f, bitten #ff8a1f, criminal #9b5cff, zombie #ff2a2a, runner strain #ff0a60, instant strain #e0107a, swarm strain #b0102c, police #3f7dff, police line #e24cff, station #3e4766, care home #6e5a8c, prison #4e5660, guard #1f9e8f, rack #e8c547, shop stock #8ee04a, fridge #7fd0ff, hospital #d8ddd0, medic #3ddc6a, dead zombie stain #5a0f0f, starved body #3b3538, shot flash #ffffff, open call #3fe0d0, selection ring #ff3df5. Night wash rgb(8,10,24) at alpha 0 / 0.25 / 0.55 / 0.7 by light level; lamp light rgb(255,196,110), window glow rgb(255,190,90).

---

## 2. The population

### 2.1 Families and homes
Each home room is settled with one family (FAMILY_MAX 6 people, and no more than HOME_FILL of the room's cells: 0.85 downtown, 0.7 suburb, 0.6 rural). A family is: one grown-up; a second grown-up with probability 0.7 (SECOND_ADULT_P); then, while room remains, each further member is a student with probability 0.4 (STUDENT_P), else a grandparent with probability 0.15 (GRANDPARENT_P), else a grown child or lodger who works. Ages: students 18–24 (STUDENT_AGE), grown-ups 18–64 (WORKING_AGE), the old 66–88 (OLD_AGE). **Nobody is under 18.** Zone weight for how many people land in each zone: downtown 3, suburb 0.5, rural 0.2 people per home floor cell, relative (ZONE_WEIGHT). On seed 1 the housing holds about 8,560 of the 10,000 asked for; the slider's top is the ask, the housing is the cap.

### 2.2 Jobs
A grown-up gets a workplace by home zone (WORK_ODDS over none / office / shop / farm / … / care home): downtown 30/50/20/0/…/3; suburb 45/35/20/0/…/4; rural 50/0/10/40/…/1. A workplace is picked from 3 candidate rooms of the kind (WORK_CANDIDATES), the nearest with capacity (1.5 floor cells per worker, CAPACITY_CELLS). A student's workplace is the college if it has a desk (1.5 cells a student); otherwise they have no job. Everyone with a job has a **wake** hour 7 + up to 2.5 and a **back** hour 16 + up to 3 (WAKE, BACK), fixed per person.

### 2.3 The care home
The care home's rooms are filled first with old residents (SENIOR_FILL 0.3 of each room's cells), who have no money and never go out, and each room has NURSES_PER_ROOM 1 nurse who lives elsewhere and works there.

### 2.4 Identity
Name, handle, sex, age and job title are **derived from (seed, slot)**, never stored: sex by a seeded hash; first name from a list of 30 per sex, last name from 40; job title from the workplace kind (office: accountant, clerk, analyst…; shop: shopkeeper, barista…; farm: farmer, farmhand…; none: homemaker, writer, between jobs…; college → student; care home worker → care nurse; police → police officer; medic → paramedic or nurse; guard → prison guard; a zombie or someone shot or starved as a zombie → "zombie, was a …"). The card and feed read identity this way so nothing is lost when a slot changes kind.

### 2.5 The force
Police (default POLICE 60, max 200), medics (MEDICS 30, max 100) and prison guards (GUARDS 8, max 50) are extra slots on top of the population, aged 24–55 (FORCE_AGE). Half the police start on **standby** at a station desk and half on **patrol** at random street cells; medics likewise at the hospital; all guards stand in the prison's rooms. Standby placement never uses the rack cell. The force is **fed by the force** (always full) and takes no part in the economy. The setup can resize police and medics before the start; resizing after the outbreak never changes the armory.

---

## 3. Time

- Day: 3,600 ticks; hour 150. A new city opens at **06:30** (START_HOUR). The page shows "Day N" and a 12-hour clock.
- **Night** is 21:00 to 06:00 (NIGHT_HOME, DAY_START): everyone's desired place is home.
- **Light level** by hour: 0 from 07:00 to 19:00; 1 from 06:00–07:00 and 19:00–21:00; 2 from 21:00–23:00; 3 from 23:00–06:00. Lamps and windows light from level 1; windows glow from level 2 (WINDOW_FROM).
- **Shop hours**: 09:00–16:00 (SHOP_HOURS), the hours a shop is sure to be staffed given the keepers' wake and back; shopping trips are only begun in them.
- **Schedule poll**: each civilian re-reads their schedule every 30 ticks (POLL), staggered by slot; **scan** (look around) every 4 ticks (SCAN); idle shuffle step every 60 ticks.

---

## 4. Agents and state

### 4.1 Kinds
Civ, Police, Zombie, None (a free slot or a corpse that keeps its name), Medic, Guard, Soldier (the army, see 9.4; not a resident: counted apart from the alive).

### 4.2 Per-agent state (what a port must keep per slot)
Position (cell), waypoint (next cell), target cell and target room, home room, work room, state, "until" tick (a hold or a deadline), last-seen tick, last-seen zombie position, awareness countdown, infection countdown, bites count, cooldown, blocked count, sidestep axis, age, food (ticks of belly), loot flag, crime severity, criminal record, cause of death, money, day last paid, haul, crook flag (0, 1 turned by hunger, 2 born criminal), errand room, armed (0 none / 1 call-up rifle / 2 break-in rifle), fright (0–255), carried slot (+1), marked slot (+1), former kind. Per room: stock (meals), household size (counted at start), till (coins), open-ways count. Per map cell: occupant (one agent, +1), crowd count, body slot, base colour.

### 4.3 States
Idle, Going, Flee, Hide, Wander, Chase, Patrol, Engage, Standby, Respond, Collect, Carry, Carried, Quarantine, Hold (a police line), Jailed, Muster (to the rack), Raid (breaking in for a weapon), Down (collapsed with a heart attack), Restrained (a patient turned in a ward, strapped down).

### 4.4 Cells, crowds and occupancy
- **People share cells.** A cell holds a crowd (count) and names one occupant. A walker may step onto any cell that has no zombie and no officer holding a line; there is no pushing or swapping. Zombies keep a cell to themselves (no one steps onto a zombie, and a zombie steps onto no one; a zombie reaches people by adjacency).
- A police line (state Hold on a door) is a wall to people and to zombies alike.
- Spatial lookups use **buckets** of 8 × 8 cells; each bucket lists its agents, the living first and the zombies after a split index, rebuilt each tick.

---

## 5. Movement

- **No stored paths.** Every agent keeps only a target cell (and room) and recomputes its next waypoint from where it stands: within a room, straight to the room's chosen door; between rooms of a building, along the door tree; outdoors, along the street segment next-hop matrix to the segment of the target, then to the target's door. A broken or opened door never leaves a stale plan.
- **Arrival** (one shared rule): on the target cell, or inside the target room off a doorstep when that cell is taken or unreachable. Nobody settles on a cell adjacent to a door (doorsteps are for passing).
- **Door choice**: a room's exit door is the nearest, with an occupied door costing 6 cells extra (DOOR_BUSY).
- **Bodies**: an unarmed, non-crook civilian not in Flee never steps onto a cell with a human body (the dead slot's `was` not Zombie) unless it is a door cell; `tryMove` refuses it and the walker sidesteps as round a zombie; the idle shuffle never picks one. The gun on a body is taken from the cell under or any of the four beside.
- **Pace**: a person steps every tick (WALK_EVERY 1); the old every 2 ticks (OLD_EVERY) and go out half as often (OLD_OUT); a zombie every 2 ticks (SHAMBLE_EVERY) whatever it does, except under the runner strain (every tick). Someone bitten several times walks slower: each bite past the first adds a tick between steps up to every 4th tick (BITE_SLOW_MAX).
- **Doors**: stepping onto a closed door opens it; stepping off closes it (the last one through). Zombies cannot open doors: a zombie against a closed door pounds it; DOOR_HP 90 hits break it (DoorBroken, never closes again); two zombies pound twice as fast.
- **Being blocked**: after 3 ticks stuck (BLOCKED_RANDOM) a walker steps aside at random, remembering the axis so the next step tries the other axis first (or it would undo the sidestep forever); after 30 ticks stuck (BLOCKED_REPLAN) it picks a new waypoint. A **cornered** person with a zombie nearer the only door than they are makes a break for a door the zombie is not standing beside (within 3 cells, BREAK_CLEAR) rather than wait.
- **Fields** are entered from whichever street runs beside them, not only the front.

---

## 6. Perception

- **Sight** by kind, in cells: civilian 12, police 16, zombie 14, medic 12, guard 16 (SIGHT). A starving zombie sees SIGHT_HUNGRY 10 cells farther in proportion to its hunger.
- **Line of sight** is a Bresenham walk blocked by Wall and DoorClosed. Looks skip anyone in a room with no open way in (the room's open-door-or-hole count is kept per room), and a looker in a shut room sees nothing outside it.
- **Nearest** lookups walk the buckets nearest ring first, skipping a bucket whose nearest edge is farther than the best find; a look for the living walks only the living part of each bucket and a look for zombies only the zombie part.
- **Alarm**: when someone sees a zombie, their bucket is marked alarmed for 60 ticks (ALARM_TICKS); anyone unaware in an alarmed bucket becomes aware (they "hear the screams").
- **Line clear** for a shot: a Bresenham walk from shooter to target with no living non-zombie on any cell between; a target on the shooter's own cell is point blank (true).

---

## 7. Civilians

### 7.1 The day
On each poll (every 30 ticks, when not held by an "until"): the desired place is home at night, work between wake and back (if they have work), home otherwise. If the desired room is not the current target, go there (Going). Arriving at home: put the loot bag away (loot and crime cleared), and if hungry eat from the fridge. Arriving at work: the daily wage is paid (7.4) and a post "arrived"; a farm worker's day yields a **haul** of 40 meals to carry to a shop at the end of the day. In a room one goes to stand on its seat object when there is a free one, else any floor cell off the doorsteps. The shopkeeper standing at the counter is what makes a shop **staffed**.

### 7.2 Off-hours trips
When idle at home by day (not night, not locked down, within shop hours is not required for this) with probability 1/400 per poll (TRIP_P; half that for the old): half the time a trip to a random shop, staying 600–1,800 ticks (SHOP_STAY) and posting "shop"; otherwise a stroll to a shopping street within 12 cells of a shop door (STROLL_R), staying 300 ticks (ROAM_STAY). Trip probability is scaled by (1 − fear), fear being the worse of public fear and the person's own fright (8.3).

### 7.3 Hunger and food
- The belly holds ticks of food: full is 3 days (FOOD_FULL 10,800), **hungry** under 2 days (HUNGRY 7,200), **starving** under 1 day (STARVING 3,600), dead at 0 (cause Starved, a body). The belly empties one tick per tick. At one day left a last post ("starving").
- Eating sets the belly to full and takes one meal from the fridge. One meal a day a head is therefore the consumption rate.
- Fridges start with 4 meals a head (FRIDGE_START); shops start with 200 meals (SHOP_STOCK) and hold at most 2,000 (SHOP_CAP: the shelves of a shop-poor seed must hold a day's eating for the whole city, or they run dry from day five whatever the farms grow). After the first day only farm hauls fill shelves.
- **Hungry at home with a stocked fridge**: walk to the fridge cell (or eat on the spot if standing on it) and eat.
- **Hungry at home with a bare fridge** (grown-up, not a care home resident): go out for food (post "hungry") — within shop hours, or at any hour once starving. The trip (`forage`) goes to the nearest stocked shop; if no shop anywhere has stock, to the nearest stocked home that is not one's own (a **raid**). The trip is given up and retried after 1,200 ticks (FORAGE_STAY). Care home residents never go; their nurses shop for them.
- **Fridge low with money** (grown-up at home, shop hours, not locked down, money ≥ meal price, fridge under one meal a head): a shopping trip for the household.
- **At the shop or the raided home** (`take`): wanted = 2 meals a head of the household (MEALS_A_HEAD), capped by stock. At a **staffed** shop an honest person in a working society pays MEAL_PRICE 3 a meal from their purse (or, on an errand, from the errand room's till), buying as many as the money allows; none affordable → post "broke" and leave with nothing. The shop's till takes the coins. Bought meals go to the household fridge (or the errand room's) and the buyer's belly is set to full. At an **unstaffed** shop an honest person who is not starving leaves empty-handed. Otherwise (a crook, a starving person at a shut shop, anyone under ruin, or any raided home) the food is **looted**: the taker carries a loot bag (loot flag) and a crime severity (1 for a shop, 2 for a home), posts "loot", and the household of a raided home is told ("looted", each member takes a fright and may call the police). Hungry people and raiders go straight home with the bag; browsers linger.
- **Nurses**: a nurse at work in the care home with its fridge low (under one meal a head) and coins in its till, in shop hours, runs an errand: buys for the care home on its till's money and brings the meals back there.

### 7.4 Money
- Everyone not in the care home starts with 10–40 coins (START_MONEY); care home residents have none.
- **Wage**: paid once a day on arrival at work, by workplace kind (WAGE): office 12, shop 10, farm 10, care home 10, college 5 (a student's grant); station and hospital pay nothing (the force is outside the economy). **Pension** 4 a day to the old and **dole** 3 (exactly a meal) to grown-ups without a job, at the first poll of the day that is not night (dawn). A care home resident's pension goes into the home's till. Payments post "paid" (3% chance).
- Money is a per-person count; shop tills accumulate; there is no closed loop (wages come from nowhere, tills go nowhere but the care home's).
- Under **ruin** (10) nothing is paid or paid for, and the card says the coins are worth nothing.

### 7.5 Crime
- A grown-up (not in care) who is **broke** (money < 3), hungry and with a bare fridge turns **crook** with probability 0.1 per poll (CROOK_P), for good (post "crook"; crook flag 1). A crook never pays: every take is a looting. With the dole a meal a day this is rare in peace; it is the outbreak's crime.
- **Born criminals**: 3 in 1,000 grown-ups not in care (BORN_CROOK_P, by a seeded hash of the slot with salt 7, so the same people every run of a seed; crook flag 2; the card's record row says "a criminal"). At home at night, in peace (not locked down), with probability 0.01 per poll (JOB_P) they go on a **job**: if unarmed, the armory has weapons and their home is within RAID_R (90) of it, the **heist** (the Raid state to the rack; on arrival a weapon is taken: armed 2, a charge of 3 (CRIME_HEIST), event Heist, a fright of 64 to those near, a headline; not the mob's break-in), else a foraging raid (the nearest stocked shop, shut at night so looted, else a home: a burglary). **Hold-up**: an armed born criminal in a street cell, every 30 ticks with probability 0.1 (MURDER_P, checked every tick in the armed block, not on the schedule poll), shoots the nearest civilian within 6 cells (CIV_RANGE) on a clear line: a flash, the victim dies (cause Murdered, counted in `murders`), their coins go to the gunman, the charge becomes 4 (CRIME_MURDER), cooldown 90, event Murder, a fright of 160 to those within 6, and a police call from the cell (subject to the per-bucket call spacing). Coming home clears a born criminal's loot bag but not their charge.
- Anyone carrying loot is drawn as a **criminal** (violet, a sack over the shoulder) until the bag is put away at home.
- **Arrest**: an officer on patrol or on the way back (not under ruin, not carrying) who sees a **wanted** person (anyone with a loot bag; a born criminal with a murder charge, the rifle itself being under a coat) within sight with no zombie about marks them and goes to **collect** them: adjacent, the looter is disarmed, picked up onto the officer's back (Carried, post "arrested") and carried to a prison room (or a station cell when the city has no prison). The sentence: JAIL_TICKS (one day) × (max(1, crime severity) + record − 1): a day for looting a shop, two for a burglary, three for the armory heist, four for a murder, a day more for each earlier conviction; the record increments on each jailing. Under lockdown (rank 4+) the sentence lasts at least until the lockdown lifts. A jailed person is fed (no starvation) and released home when the time is served and the rank is under lockdown. With the cells full the arrestee is set down at the door.
- In peace, standby officers walk a **beat** to a random street cell every 900 ticks (BEAT_EVERY, staggered) and watch for looters on the way back; without this nobody would be arrested before a lockdown.
- Balance target on a quiet day: crime is a trickle from the born criminals (a heist a day or so, a murder every day or two, a dozen lootings), no looting by honest people, nobody turned to crime by hunger.

### 7.5a Builders
BUILDER_P 0.1 of the office workers, by `hash(seed, slot, BUILDER_SALT 11)`, are builders (job 'builder'). Damage is listed in `damage` as it happens: a wall breached by the horde, a door pounded broken, a door or wall burnt through, a floor burnt charred. On the schedule poll, an idle builder by day, in peace (rank under 3, not locked, fright under SCARE_HOME, not hungry) with damage listed takes the nearest cell (off the list; a cell no longer damaged is skipped) and heads for a stand beside it (the nearest of its four sides one can stand on, not burning) in state Build, with BUILD_BUDGET 900 ticks for the whole job. At the stand: REPAIR_TICKS 150 standing (`mark` 1, `cool` counting down), then the repair: a Hole is a Wall again (`wallHp` 0), a DoorBroken a DoorClosed (hp DOOR_HP), a charred floor plain floor; event Rebuilt; then the next job or the office. Over budget, or frightened (aware > 0: a zombie or a fire in sight), the cell goes back on the list and the builder flees or goes to work.

### 7.6 Fear and fright
- **Public fear** (0–1, city-wide) rises by each event's weight × 0.004 (FEAR_W, FEAR_UNIT; see 13 for weights) and halves every 1,800 ticks (FEAR_HALF). From 0.5 nobody leaves home (FEAR_LOCK). Someone out and about goes home early with probability fear × 0.02 per poll (FEAR_HOME_P) and stays 600 ticks (FEAR_HOLD). Trips scale by (1 − fear). Idle thoughts from home are posted with probability 0.001 × (1 + 4 fear) per poll (MOOD_P).
- **Fright** (per person, 0–255, SCARE_MAX): a zombie in sight or a bite sets it to 255; a crime seen within 6 cells (WITNESS_R, walls ignored: a looting is heard as well as seen) adds 64 for a shop looted or the armory raided (SCARE_LOOTING), 128 for a burglary and for the burgled household (SCARE_BURGLED), 160 for gunfire from a resident's rifle (SCARE_SHOOTING). Whoever is tipped past 128 (SCARE_HOME) by a crime posts "witness" and, while above it, wants to be home (desired place becomes home) and does not come to look at a scene. Fright fades 3 per poll (SCARE_FADE): a full fright lasts most of a day. For the early-home and trip rules "fear" is the worse of public fear and fright/255. The card's fear row reads calm / uneasy / shaken / frightened / terrified by fifths.

### 7.7 Seeing a zombie
A civilian who sees a zombie within sight becomes **aware** for 300 ticks (AWARE_TICKS), remembers where it was, alarms their bucket, posts "scared" if newly aware, and if nobody in the bucket has called in the last 300 ticks (CALL_EVERY) **calls the police** (post "called", 7.9 rubbernecking) unless the society is ruined. The call queue holds at most 64 (MAX_CALLS); a call older than 900 ticks is dropped (CALL_STALE). While aware they **flee**: home if within 60 cells (FLEE_HOME_R; 200 with an officer directing them, FLEE_HOME_FAR), else into the nearest building with a door, searched on a spiral out to 24 cells (SPIRAL_MAX; starting 16 out when an officer directs, SPIRAL_FAR); inside they **hide** and shut the door. An unaware person walking into an officer's **cordon** (buckets within 2 of an officer at a scene, marked for 30 ticks after the officer leaves) is turned back home and holds for 900 ticks (CORDON_HOLD); under lockdown idlers in a cordon are sent home too. Awareness counts down and ends; hiding ends with it.

### 7.8 Collapse (heart attacks)
On each poll an old person (66+) collapses with probability 1/30,000 (HEART_P; about six a day in ten thousand): state Down where they stand, posting "collapse", with 300 ticks to live (DOWN_TICKS) and a call to the hospital (a city-wide list of the collapsed). A medic who reaches a cell adjacent to them rolls REVIVE_P 0.3: revived (Idle again, post "revived") or dead on the spot (cause Heart). Nobody in time: dead where they fell. A collapsed person does nothing else (zombies may still bite them).

### 7.9 Curiosity
When a call is made, idle unafraid unfrightened civilians in the buckets within 5 of the scene (CURIOUS_R) each come to look with probability 0.12 × (1 − fear) (CURIOUS_P): to a street cell within 6 of the scene (GAWK_R), staying 600 ticks (GAWK_STAY), posting "gawk".

### 7.10 Armed residents
(See 11.) An armed resident with no cooldown shoots a zombie within 6 cells (CIV_RANGE) on a clear line every 90 ticks at most (CIV_SHOT_COOL), posting "civshot", and otherwise behaves as anyone. The weapon is lost on turning or arrest. On death it stays with the body (`armed` 3 on the dead slot, outside the living count; an officer's and a guard's body has one too): once the outbreak has begun, an unarmed, unbitten person standing on the body takes it (`armed` 3, "Scavenged"); a medic clearing the body, or a second body landing on it, frees the slot with the gun gone.

---

## 7a. Fire
Per cell: `fire` (fire ticks of fuel left, 0 cold) and `charred` (a floor that burnt out); the burning cells in `blaze`. Every FIRE_EVERY 10 ticks each burning cell burns down one and may light a neighbour on each of its four sides: a cell with fuel (floor FUEL_FLOOR 45, door FUEL_DOOR 30, wall FUEL_WALL 120; street, ground, field, hole 0) of the same building with SPREAD_P 0.06, times WALL_CATCH 0.1 when the neighbour is a wall; from a wall or a door, a wall of another building that touches or stands across one or two cells of ground with EMBER_P 0.01 (times WALL_CATCH). A cell a firefighter stands on never catches from a neighbour. Burnt out: a floor stays floor, charred and painted PALETTE.char; a door becomes DoorBroken; a wall becomes a Hole; each goes on `damage`. Then one room is drawn at random and catches at a random floor cell with `fireP` (FIRE_P 0.001), × EMPTY_MULT 3 with nobody in it. A burning cell is painted PALETTE.fire every fire tick and refused to every walker but a zombie. Fire never crosses a street on its own.

**Burning** (`burn` per slot, ticks left; `alight` runs first for every kind): standing on a burning cell lights a cold slot (`catchFire`: burn = BURN_TICKS 120, event Burning; a person drops what they carry and runs); a burning zombie's bite lights the bitten; each scan a burning slot lights the cell underfoot with CATCH_CELL 0.02 and, with CATCH_P 0.003, every person on or beside its cell (never a zombie); a firefighter never catches from the cell underfoot, only from a bite or a burning person. A burning person is in Frenzy: every FRENZY_EVERY 15 ticks, or on arrival, a new random target within FRENZY_R 8 on any cell that is not a wall or a hole; they walk every tick and do nothing else; Jailed and Quarantine are overridden; a Restrained zombie takes no step and burns where it lies. A burning zombie is a zombie. `turn` keeps the burn; BURN_TICKS is under INFECT[0], so most burn to death before turning. At 0: CAUSE.Burned, the body painted PALETTE.char ("charcoal"), 'dead: burned'. **Doused** (by a firefighter): the force are back on duty at once; a resident is `hurt` 1, Down for BURN_WAIT (DOWN_TICKS) on `downs`, 'down with burns, waiting for a medic'; a medic who reaches them carries them to a ward (the bitten's path, not the revival), where `admit` sets `until` = HEAL_TICKS 600 and they go home healed; nobody in time: dead, Burned. **Seeing a fire**: on the scan with no zombie in sight, the nearest burning cell within SIGHT, walls or no (the smoke is seen over the roof): a fright of SCARE_FIRE 128, event Fire once per awareness, the fire's cell as the danger, and a fire call (`alarms`: the fire's cell and the tick; one per bucket per CALL_EVERY; none under ruin; event FireCall). From inside a building with a burning cell as the danger, or with one's own home room burning, `flee` goes straight out to the building's anchor. While the home room burns (`homeBurns`), the schedule never sends anyone home and the flee never shelters there; someone still in it flees; the rest wait where they are, and go home when it is cold.

---

## 8. Zombies

### 8.1 The bite and the turn
- A zombie adjacent to a living person (any kind but zombies) bites every 15 ticks (BITE_COOL). A bite infects: the infection clock is 150–450 ticks (INFECT); a second bite halves what is left (never under 1). The victim becomes aware, frightened to the full, and posts "bitten". The bitten keep going about their business (fleeing) and **turn** when the clock runs out: kind Zombie, state Wander, belly reset to the zombie clock. Under the **instant** strain a bite turns the victim on the spot.
- A carried person set down with a wall, a shut door or a zombie on all four sides of the carrier is **eaten** on the carrier's back (cause Eaten; the body lies on the carrier's cell).
- A medic can carry the bitten to a hospital ward (9.2); the clock keeps running on the medic's back (never below 1) and in the ward. On arrival the patient's chance of recovery is fixed from the clock left: CURE_BEST 0.6 × min(1, left / 450), never under CURE_FLOOR 0.02. When the clock runs out they recover with that chance (post "cured") or turn **restrained**: a zombie strapped to the bed that never moves or bites, that only medics perceive (no fright, no calls, no police fire, not part of the swarm), and that the next medic in the room puts down (cause Sedated, post "lost").
- Turning disarms, drops any carried person, clears loot and fright.

### 8.2 Behaviour
- **Wander**: a random cell within 20 (WANDER_R), re-rolled on arrival. **Chase** when a living person is in sight (14 cells, more when hungry); the chase is given up after 150 ticks without a sight (LOSE). Zombies shamble at half pace always, except the runner strain.
- A zombie against a closed door pounds it; a **horde** of 12 or more zombies (BREACH_HORDE) in the buckets around a wall under lockdown wears the wall into a Hole (WALL_HP 900 pounds); people cannot pass a Hole. The breach posts "breach" from someone inside.
- **Zombie hunger**: a zombie's clock is one day from its last bite (ZOMBIE_FOOD 3,600 ticks); at zero it drops dead (cause ZombieStarved, a dark stain). It feeds only on people: a bite resets the clock. With nobody left alive the clock runs 12× faster (STARVE_FAST): the last of them are gone within two hours. Half a day without a bite a zombie reads "hungry", under a quarter "starving", and it sees farther.
- A zombie shut in an empty home is gone the next morning.
- Zombies never post.

### 8.3 Strains (the DNA tab)
Three switches the player flips at any time, for every zombie at once:
- **Runner**: zombies run at a person's pace. Drawn hot rose red.
- **Instant infection**: a bite turns the bitten on the spot. Drawn deep pink.
- **Swarm**: one mind. The swarm's centroid is kept each tick. Any zombie that sees someone writes them to the hive as its prey; a zombie that sees nobody takes the hive's target: the last prey anyone saw (Chase) or, with no prey seen by anyone for 150 ticks, a shared **heading** (Wander) picked within 30 cells of the centroid (SWARM_ROAM) whenever the centroid comes within 6 of the old heading (SWARM_NEAR) or the heading is 600 ticks old (SWARM_STALE, a wall in the way). Each zombie takes its own cell of a 7 × 7 square round the heading (SWARM_SPREAD). A swarm zombie past half its clock without a bite (SWARM_HUNGER 0.5) leaves the horde and searches on its own, so a swarm that finds nobody spreads out thin; whoever finds someone calls the rest. Drawn deep crimson (runner before instant before swarm when several are on).
- Reference outcomes on seed 1: unmutated, three zombies empty the city in about two and a half days, the last zombies starving as the living run out; runner and instant together do it in eight hours; swarm turns most of the city in a day, then starves and leaves a few hundred survivors at home.

---

## 9. The force

### 9.1 Police
- **Calls and dispatch**: every 10 ticks (DISPATCH_EVERY) the oldest standing call is answered by the nearest free officers (standby or patrol, uninfected): one per star of danger below rank 3, three at rank 3 and up (OFFICERS_PER_CALL), plus the nearest free medic. A call inside a building resolves to the building's street anchor. Responders head there (Respond); within 2 cells (RESPOND_NEAR) or stuck 30 ticks they are "at the scene": at rank 3+ an officer whose call came from a building takes a **line** on that building's door (Hold) if free, else holds the spot on Patrol for 450 ticks (RESPOND_LINGER) with nothing in sight.
- **Engage**: any officer who sees a zombie (16 cells; outdoors a zombie indoors is ignored) engages: remembers its position, and if it is within RANGE 10 cells with line of sight and a clear line and the officer's cooldown is zero, **shoots** it dead (cause Shot, a stain; cooldown 30 ticks, SHOT_COOL; post "shot"; a flash drawn). Out of range the officer walks greedily towards it over open ground only. 60 ticks without a sight (LOSE) ends the engagement into a lingering Patrol.
- **Cordon**: an officer engaging, holding a line, or lingering at a scene marks the buckets within 2 of them as cordoned each tick; unaware civilians entering a cordon are turned back home (7.7) and the scared are sent farther.
- **Police lines**: at rank 3+ an officer at a scene stands on the door of the building the call came from (Hold) for 900 ticks (LINE_TICKS), renewed while the bucket is alarmed; a held door passes nobody.
- **Standby**: at rank 2+ the station empties onto patrol (RANK_STATION_EMPTIES); in peace standby officers walk beats (7.5).
- **Off duty**: an officer with nothing to do returns to the station (Going, then Standby) while the rank is under 2, else patrols.
- Officers can be bitten, turn and die like anyone; they are fed by the force.

### 9.2 Medics
- **Triage**: a medic takes a bitten person only while some ward has a free bed and no zombie is within MEDIC_CLEAR 6 cells of the medic (checked on every tick of the approach) (the collapsed and the restrained are seen to regardless); with the hospital full the bitten are left where they are. A marked pickup is dropped while a zombie is that close, and the medic **backs off**: back to the hospital for MEDIC_WAIT 150 ticks before taking another patient or body. Body clearing follows the same rule: only with no zombie in sight when the body is chosen, and abandoned when one comes within MEDIC_CLEAR. A medic answering a call or lingering at a scene backs off the same way; only a medic carrying a patient, or going to the collapsed or to a restrained patient, keeps on with a zombie near.
- **A bitten medic** in a hospital room, not carrying, admits themselves to a bed at once (Quarantine), with the same chance of recovery; cured, they return to standby; turned, they are restrained and put down by a colleague. Bitten elsewhere, they carry on (a carried patient is delivered first) and turn where they stand when the clock runs out. **Anyone** whose clock runs out inside a hospital room (a civilian, a medic, an officer) turns restrained, never loose. A medic who sees a bitten person not yet in a ward (12 cells) marks them and goes to **collect** them; adjacent, the patient is lifted onto the medic's back (Carried; post "pickup") and carried to the medic's hospital room; in the ward the patient is set down on a free ward cell (Quarantine). A full ward sends the medic to the next hospital room with a free bed; with the hospital full the patient is set down where they stand, still admitted (a trolley), so the hospital never holds a loose zombie. A medic in a hospital room with a restrained patient puts them down before anything else. A medic re-checks the mark every tick (the patient may have turned or been taken by another medic); the chase is given up when they are no longer bitten or reachable (60 ticks blocked, GIVE_UP). A bitten medic carrying a patient sets them down first when turning.
- **Collapses**: a standby medic with nothing in sight takes the nearest collapsed person off the city-wide list (one medic per collapse; a medic who cannot reach them puts them back); a medic in sight of a collapsed person goes as to the bitten. At their side: revive or death (7.8).
- **Bodies**: a free medic samples 16 bodies (BODY_SAMPLE) and goes to clear the nearest: the stain is removed and the dead slot freed for reuse (the dead are named no more). A body nobody can reach stays.
- A medic answers police calls alongside the officers. Without a hospital a picked-up patient is set down to hide where they are.

### 9.3 Prison guards
Guards never leave the prison. A guard shoots a zombie within 10 cells on a clear line, returns to the prison if shoved out, and does nothing else. The guard force size at start is remembered; when live guards fall under half of it (GUARD_HOLD 0.5) or the city is overrun (rank 5), the **prison break** is on: each inmate in a prison room has a 0.3 chance per poll (BREAK_P) to walk out (post "break", crime cleared) and head home. A city without a prison uses the station's cells and has no break.

---

### 9.4 The military dispatch
The page's button, once, with a force size (SQUADS 16 squads of SQUAD 6, at most MAX_SQUADS 64). `army` goes 0 → 1 (called) → 2 (in) → 3 (sterilised) or 4 (lost); `trust` is true till a soldier shoots a person. The desk falls silent for good from the press (the page shows one last headline, QUARANTINE). Eight entry points sit on the ring road's middle row (RING_MID), clockwise from the top-left corner: the corners and the middles of the edges. Squad k sets out at the press + k × CONVOY_GAP 60: even k by truck (TRUCK_TICKS 240) along the ring from the corner before entry point (k/2) mod 8 to it; odd k by chopper (CHOPPER_TICKS 150) from the nearest edge to a random street cell of the suburb or downtown. `convoy` keeps CONVOY_N 9 numbers a vehicle: kind, from, to, set out, lands, squad, landed; a truck stays parked, a chopper's record goes once it has flown back. On landing the squad's soldiers are placed on the nearest free street or ground cells (age FORCE_AGE, fed, unarmed in the resident's sense, `squad` = k + 1, slots in `squadSlots`), the squad's grace set to landing + GRACE (2 hours), and a truck's first SENTRIES 2 hold (S.Hold) at the entry point. A parked truck raises its stretch of the barricade: the ring's outer row from halfway to one neighbouring entry point to halfway to the other, painted PALETTE.barricade (the edge is impassable anyway: the barricade is what the viewer sees). The stretches no truck reached go up when the last vehicle lands, which is when `army` becomes 2.

A soldier each tick: the infection clock (turns like anyone, `was` Soldier); on the scan cadence a target, the nearest zombie in sight (SIGHT 16, restrained ward patients included), else, once the grace is up, the nearest living non-soldier of any kind (the jailed and the strapped down included); the target cell is remembered (zx, zy) and dropped after LOSE 60 ticks without a sight or when nobody is on it. A target in RANGE 10 with line of sight and a clear line is shot every ARMY_COOL 10 ticks: a zombie, "shot" (CAUSE.Shot, no event); a person, CAUSE.Executed, `trust` false, event Executed on the victim, and a fright (SCARE_SHOOTING) on the witnesses within WITNESS_R, who post "Fired". A target out of range is closed in on over open ground (street, ground, field) as an officer does. A sentry only shoots, until its squad has no sweeper left: then it goes in after them. Through the grace a squad holds where it landed. After it, the leader (the lowest living slot of the squad not on sentry duty; nothing stored, so a fallen leader is replaced at the next scan) sweeps: the lowest unclaimed room of the building being swept (`work`), else the nearest unclaimed room (by its corner) of any building with a door, claimed on the way (`swept` per room) and given up after SWEEP_TICKS 600; with every room claimed the table is cleared and the sweep begins again. The leader takes every other step while any follower is more than SQUAD_GAP 6 cells away. Followers target their own cell about the leader each scan (FORM, by their place in the squad; the leader's cell when theirs is a wall, a door or another room).

The people: while `trust` holds, anyone idle (not aware) or hiding (no zombie seen this tick) with a soldier within RUN_R 16 cells, through walls, goes to the soldier's cell with RUN_TO_P 0.5 per scan, whatever the fear, the lockdown or the ruin say, and posts "Rescue" the first time (`dread` 1). After the first shot, a soldier in sight (SIGHT[Civ], walls and all) is treated as a zombie in sight (`dread` 2); in `flee`, outdoors, with `dread` 2 and EDGE_P 0.5, the target is the ring road's inner row on the nearest side instead of home or shelter; a hider outdoors with a soldier in sight flees again. `dread` 2 clears with the awareness. An armed resident, once the trust is gone, shoots a soldier within CIV_RANGE on a clear line (CAUSE.Gunned, "civshot"). Guns stay on soldiers' bodies (7.10).

The endings, checked on the dispatcher's beat with `army` 2: no soldier alive → 4, event ArmyLost (the barricade stays; the label reads "quarantine · no one is coming"; the old end follows the last resident); nothing alive but soldiers and no zombie (restrained ones included) → 3, event Sterile: every stain restored and every body slot freed, every soldier sent to the nearest entry point and removed on arrival. The page shows the end banner "zone sterilised" with the report, which then carries the toll chart; the "no survivors" banner is held back while `army` is 1 or 2.

---

### 9.5 The fire brigade
A force like the medics (Fire, FIREFIGHTERS 20, MAX_FIREFIGHTERS 100, a setup slider; `createSim`'s sixth argument), placed at the fire station's desks, half on the streets at first. Standby at the station; in peace a beat now and then (BEAT_EVERY, below RANK_STATION_EMPTIES); off duty always back to the station. **Alarms** (`alarms`, the fire's cell and tick): on the dispatcher's beat, stale ones dropped (CALL_STALE), all dropped under ruin, the oldest goes to the FIRE_PER_CALL 4 nearest free firefighters: Respond to the building's anchor (`callSite` of the fire cell: a floor's room's building, a wall's own), `mark` the building. Within RESPOND_NEAR, or stuck: Douse. In Douse, each scan with no target: the nearest burning cell of the building is the target and the nearest of its four sides one can stand on (not wall, hole or burning) is the stand; walking there; within SPRAY_REACH 2 cells (Chebyshev) of the target a burst every SPRAY_EVERY 5 ticks takes SPRAY_HIT 15 fire ticks off it (out at 0: off `blaze`, repainted); a target gone out is dropped for the next. No burning cell left in the building: off duty after RESPOND_LINGER. Before anything, with no cooldown: a burning person within SPRAY_R 4 in sight is sprayed and doused (the firefighter's "Doused" post); not in Douse, a burning cell within one cell gets a burst in passing. A zombie within MEDIC_CLEAR on the scan (not on standby or going home): back off to the station as a medic does, the alarm pushed back on the queue as the building's anchor. Sprays are recorded like shot flashes (`sprays`, `nSpray`). A firefighter turns and burns like anyone; the counters show firefighters and count alarms among the calls.

---

## 10. Danger rank, lockdown and ruin

- **Rank** (0–5 stars, recomputed every 10 ticks) from the number of bitten plus zombies: 0 "peaceful" (with an open call and no zombies: 1), 1 "minor" under 5, 2 "alert" under 20, 3 "police lines" under 100, 4 "lockdown" under 500, 5 "overrun" (DANGER_Z). Rank changes make headlines.
- Effects: rank 2 empties the station; rank 3 puts lines on doors and three officers a call; rank 4 **lockdown**: everyone's desired place is home (`locked`), looters are jailed till it lifts, hordes can breach walls, the call-up (11); rank 5: raids on the armory, the prison break.
- **Ruin**: once dead + zombies ≥ 0.9 of the starting population (RUIN), sticky: nobody goes to work or shopping, nobody calls, open calls are dropped, no arrests, no pay, shops are nobody's (taking is looting and the card says "off to loot a shop"), the danger label reads "ruin · every one for themselves", the news desk is off air except the emergency broadcast, coins are worthless. The hungry still forage.

---

## 11. The armory, the call-up and the break-in

- The rack holds 3 weapons per starting officer (ARMS_PER_OFFICER), fixed once the outbreak begins.
- **Call-up**: at exactly rank 4, with stock on the rack and living uninfected officers under 0.8 of the starting force (CALLUP_FORCE), the station calls up: unhurt, unarmed men of working age who live within 90 cells of the armory (CALLUP_R) and are idle at home go **Muster** to the rack, no more men than weapons not yet spoken for; they ignore alarms and flee only a zombie within 6 cells (MUSTER_FLEE). At the rack cell, beside it, or anywhere in the armory room off a doorstep, a man takes one weapon (armed = 1, post "armed") and walks home. The call-up ends (and the men still walking turn home empty) when the rack is bare or the rank changes; both edges are news ("callup", "callup over").
- **Break-in**: at rank 5 a scared, unarmed adult within 90 cells of the rack (RAID_R), on their poll, goes **Raid** to the rack instead of hiding; a raider flees only a zombie within 3 cells (RAID_FLEE) and after fleeing waits 300 ticks (RAID_HOLD) before trying again; raiders use doors, never holes. At the rack they arm (armed = 2, post "raided"; the first raid is the "break-in" headline) or find it bare (post "raid empty"), then flee as anyone. A raid frightens witnesses (7.6).
- Armed residents: see 7.10. Weapons taken are counted; they go with the holder on turning or arrest, and stay on the body at death for the next person to take.

---

## 12. Events, the feed and the news

### 12.1 Events
Every notable moment emits an event (code, slot). Events, in order (EV): Scared, Bitten, Turned, Cured, Gawk, Shop, Called, Shot, Line, Pickup, Arrived, Mood, Breach, Hungry, Loot, Looted, Starving, Arrested, Callup, Armed, CallupOver, BreakIn, Raided, RaidEmpty, CivShot, Paid, Broke, Crook, Haul, Break, Witness, Collapse, Revived, Lost, Heist, Murder, Scavenged, Dispatch, Rescue, Fired, Executed, Sterile, ArmyLost, Fire, Burning, Doused, Blaze, Rebuilt, FireCall. Bitten, Turned and Breach mark the **outbreak** as begun. At most 1,024 pending pairs are kept.

### 12.2 Zomstagram (the feed)
- Each event is posted about with a probability (POST_P): Scared 0.08, Bitten 1, Turned 0, Cured 1, Gawk 0.3, Shop 0.01, Called 0.5, Shot 0.4, Line 0, Pickup 0.5, Arrived 0.005, Mood 1, Breach 1, Hungry 0.05, Loot 0.3, Looted 1, Starving 1, Arrested 1, Callup 0, Armed 0.6, CallupOver 0, BreakIn 0, Raided 0.6, RaidEmpty 0.5, CivShot 0.4, Paid 0.03, Broke 0.6, Crook 0.8, Haul 0.15, Break 0.9, Witness 0.5, Collapse 1, Revived 1, Lost 0.6, Heist 0, Murder 0. Zombies, the turned and the dead never post, and a criminal does not brag; a police line is a thing; the station's own events (call-up, its end, the break-in) are told by the news.
- A post is one of the event's template lines, or (half the time) composed from an opener, a core phrase for the event and a closer; placeholders are filled from the moment: {where} (in the street, at home, in a shop…), {job}, {first}, {danger}, {fear}%, {hour}, {age}, {coins}, {meals} (in the fridge), {spot} (in bed, by the fridge…), {belly}. Idle thoughts (Mood) are calm on a quiet day, worried after the first bite, and **doom** from rank 4 or fear 0.8 (DOOM_RANK, DOOM_FEAR); with armed residents in the city half the doom is about the rifles. The young (student age, up to 24) and the old have their own lines. Urgent posts are SHOUTED!!! with probability by rank: 0, 0, 0.15, 0.4, 0.7, 0.9.
- The page shows at most 40 posts (MAX_POSTS), adding one at least every 480 / 180 / 90 / 45 / 30 / 30 frames by rank (POST_EVERY); a click on a post selects and follows its author at zoom 4 (FOLLOW_ZOOM).

### 12.3 The news desk
Once an hour (NEWS_EVERY 150 ticks) the desk tallies the hour's events and may issue one headline, in priority order: no survivors (once) · the emergency broadcast every 3 hours once zombies outnumber the living or the city is ruined (off air otherwise) · a rank change · a breach · a prison break (≥ 3 breaks) · the break-in · the call-up · its end · the first bite (once) · the first turn (once) · a new starvation toll · a new murder toll · a heist · a new heart-attack toll · arrests (≥ 5) · looting (≥ 20 loots + lootings) · police shots (≥ 10) · residents armed (≥ 10) · residents' shots (≥ 10) · hunger (≥ 100 hungry) · crime wave (≥ 5 new crooks) · fright (≥ 20 witnesses) · the broke (≥ 20, outbreak only) · bare shelves (total shop stock under 10 a shop, at most every 6 hours) · a cure · a revival · the last zombie falls (once). Each list of phrasings is used in turn. With nothing major: the harvest (≥ 30 hauls, at most once a day) or, before the outbreak, a filler story (weather, football, the council) at most once a day. A quiet day therefore gets its crimes and deaths and little else. Headlines show on a strip above the map (over it on phones), dimmed when old, and are kept for the report.

---

## 13. Fear weights by event
Scared 0.5, Bitten 2, Turned 3, Cured −2, Gawk 0, Shop 0, Called 1, Shot 1, Line 0.5, Pickup 0.5, Arrived 0, Mood 0, Breach 3, Hungry 0, Loot 0, Looted 0, Starving 1, Arrested 0, Callup 1, Armed 0, CallupOver 0.5, BreakIn 3, Raided 0, RaidEmpty 0.5, CivShot 1, Paid 0, Broke 0, Crook 0, Haul 0, Break 1, Witness 0.5, Collapse 0.5, Revived −1, Lost 0.5, Heist 1, Murder 2, Scavenged 0.5, Dispatch 1, Rescue −1, Fired 3, Executed 2, Sterile −3, ArmyLost 3, Fire 1, Burning 0.5, Doused −0.5, Blaze 2, Rebuilt −0.5, FireCall 0.5; each × 0.004 into the 0–1 public fear. Hunger and looting add nothing on purpose: under lockdown they come by the thousand and would hold the city in panic for good.

---

## 14. The player, the page and the view

- **Death report**: a bar button opens a dialog with the dead by cause (shot as a zombie, starved as a zombie, put down in the ward, starved, a heart attack, murdered, eaten while carried) as a bar chart with counts, the force's losses, and the turned still walking.
- **Setup dialog** first (population up to 10,000, police up to 200, medics up to 100, firefighters up to 100, and the seed in a number box with a reroll button), unless the URL carries them. **URL params**: seed, pop, police, medics, z (zombies placed at start on random people), hour, zoom, cx, cy, gl (0 = 2D, 1 = force GPU), dna (runner,instant,swarm; the old anger reads as runner and instant).
- **Tools**: the hand (key 1) drags the view; the fire (key 3) lights the clicked cell or the nearest with fuel of the eight round it (a click on the street lights nothing and says so); with the zombie or the fire, the mouse held down and moved places one on every cell of the line it draws (Bresenham between moves); a click on a person opens their card and follows them until the view is dragged; right click lets go. A click on a rack, counter, shelf or fridge opens a **stock card** (weapons left; meals on the shelves; meals in the fridge) and rings the cell; furniture is preferred over a person only when nobody stands on the clicked cell. The zombie tool (key 2) places a zombie at the click (or the nearest open cell within 3); a click on a person turns them on the spot.
- **Speed**: pause, ½×, 1×, 2×, 4×, 8×; + and − step through; at most 8 steps per frame.
- **Zoom** 1–16× by wheel (towards the cursor), buttons, pinch or double tap; middle drag pans.
- **The person card**: colour swatch, name, a bullseye button (zoom in and follow) and handle; rows: age · sex, job, coins (with a bar full at 60 coins and "broke" under 3, or "none of their own", or "worth nothing now" under ruin), belly (word and days of food, with a bar out of 3 days), fear (word with a bar), bite (bites and seconds to the turn), weapon, record (convictions, charge, days left), home (alone / a family of N / the care home); then the **family**, a line each with a colour dot, first name, age and job (and "dead"), each a click away; then the status sentence (what they are doing). A zombie's card shows its hunger with a bar. The card refreshes in place without destroying text selection. The dead keep their card with the cause.
- **Military dispatch**: a bar button opens a confirm with the number of squads; "send them in" calls `dispatchArmy` and disables the button. The danger name reads "quarantine" (over the ruin and the stars), "zone sterilised" or "quarantine · no one is coming". The convoy is drawn on the overlay from `convoy`: trucks as 3×2-cell boxes with a darker cab, choppers as a body with a rotor that turns every four ticks and a shadow offset below. The ribbon shows QUARANTINE as the button is pressed and NO SIGNAL once it fades.
- **Fire on screen**: burning cells painted PALETTE.fire; on the overlay a flame tongue moving round the cell, PUFFS 4 smoke puffs climbing SMOKE_HEIGHT 5 cells (a cell per SMOKE_RISE 30 ticks), swelling, drifting SMOKE_DRIFT 1.5 cells with the wind and thinning, and from dusk a faint radial glow (GLOW_R 5, GLOW_A 0.06) with additive blending, one gradient sprite stamped per cell on a small layer (GLOW_PX 2 px a cell) and laid on with one smoothed drawImage; a puff is one round sprite (PUFF_PX 24) blitted, never a path filled; past SMOKE_MAX 250 burning cells in view one cell in n (by hash) smokes, past GLOW_MAX 200 one in n is stamped n times as strong, so a block ablaze costs the same at any size; on the WebGL path the fire is quads (tongue, puffs from the glow sprite, an added glow at night), nothing on the overlay; a burning person or zombie is drawn in the fire colour as a dot and with a flickering flame over the sprite; an extinguisher burst is a pale jet from the firefighter to the cell with a puff where it lands; charred floors PALETTE.char. A firefighter sprite has a red helmet and a tank on the back; a builder at a repair a yellow hard hat. `window.__ignite(x, y)` lights a cell.
- **Counters**: alive, infected, zombies, dead, police, medics, guards, soldiers, firefighters, open calls (fire alarms counted in); day and clock; the danger stars and name, always shown (five empty stars in peace); the fear bar and word. An open call is drawn on the map for its first hour only (CALL_SHOW 150), though it stays queued.
- **Legend**: every palette entry with its meaning, including "person, scared", "person, bitten", "criminal, with loot", the strains, "police line", "prison guard", stock colours, "dead zombie", "dead, starved", "shot", "open call", "chosen person".
- **Paint rate**: a paint only when a tick ran, the camera moves or something is dirty, and at most PAINT_HZ 30 a second unless dirty; the terrain patches only the cells the sim lists as changed (`changed`). On the GPU path the terrain's changes go up to the texture by chunk (CHUNK 32 cells, a cell of margin), not by cell: a crowd through the doors of a block ablaze changes some 250 door cells a tick.
- **Drawing**: terrain at 4 px a cell; people as single pixels when zoomed out and as 8 px sprites from zoom 3 (SPRITE_ZOOM): skin and hair from the seed, a cap on police and guards, a cross on medics, a weapon bar on the armed and the guards, blood on zombies' hands and mouths, a bite mark on the bitten, a sack on criminals; a carrier wears a half-cell bundle in the carried person's colour; the chosen person has a ring. **Night**: a wash by light level, lamp glows of radius 7 cells, lit lamp heads, windows glowing over roofed buildings; lamp posts are drawn on the streets by day too, unlit. Shots flash as a line. The page paints only when something changed.
- **End**: with nobody alive (and the army not in the city), or the zone sterilised, "See the report" opens the report: how long the city lasted, a chart of alive / bitten / zombies / dead by hour, the toll by cause, and the timeline of news and posts.
- There is no sound.

---

## 15. Balance references (seed 1, defaults)
- Quiet nine-day run (seeds 1 and 7): shop shelves between 20,000 and 40,000 meals in total; nobody starves; under 4% hungry at any time; 60–75 grown-ups broke at any time; nobody turns crook from hunger; about 26 born criminals, a heist a day or so, a murder every day or two, 10–20 lootings and about as many arrests a day; in peace honest people never loot (shops are visited in their hours).
- About six heart attacks a day, a third revived.
- Unmutated outbreak from three zombies: about two and a half days to empty the city; runner with instant eight hours; swarm one day then starvation.
- Performance reference: a step costs about 1.4 ms on a quiet seed 1, 1.9 ms a day into an outbreak, 2.3 ms with the army in, 1.9 ms with a block of a thousand cells ablaze (7.7 before the per-bucket fire counts), in the current implementation.
- Fire (2026-10-26): quiet nine days with the default brigade: seed 1 four fires, none past six cells, two dead; seed 7 two fires, one of them in a crowd that reached 76 cells, 22 dead by fire, 21 doused, 176 repairs. Without a brigade (seed 1, six days): seven fires, each a house of about a hundred cells gone, holes and all, 83 dead by fire. A quiet city sees a fire every two or three days.
- The army (2026-10-26): on a quiet seed 1, sixteen squads execute 8,600 people in three days and lose one soldier to a resident's rifle. Against a day-3 outbreak (50 zombies placed on day 1: about 1,300 zombies and 4,400 alive at the call), seeds 1 and 7, sixteen squads lose 80 of 96 soldiers in four days, mostly bitten opening doors on packed rooms, and never finish; six squads lose outright. The army can lose, by design.

---

## 16. Edge rules worth keeping (learned the hard way)
- A shot at a target on the shooter's own cell is point blank; walking a line from a cell to itself must not loop.
- Two medics must not both carry the same patient: re-validate the mark every tick.
- A hungry farmer must keep the shop chosen for the haul (nearest under half full, else the emptiest anywhere), not re-pick every poll.
- A sidestep must remember its axis or two blocked walkers loop forever.
- Standby officers never stand on the rack cell.
- The fright and the hive have no per-zombie or per-person stored references: only numbers.
- Zombies alone in homes must still starve: the zombie clock runs for every zombie every tick.
- Doors only opened or shut repaint themselves alone; other cell changes repaint their 3 × 3 neighbourhood.

---

## 17. The report
When the alive count is zero after an outbreak (and the army is not in the city), or the zone is sterilised: the run stops; the report shows days and hours survived, an SVG chart of alive, bitten, zombies and dead per hour (sampled each news look), and the timeline of headlines and posts oldest first. Buttons: close (back to the map) and set up again.

---

## 18. Constants (name = value, grouped)
Time: TICK_HZ 30; DAY_TICKS 3600; TICKS_PER_HOUR 150; START_HOUR 6.5; NIGHT_HOME 21; DAY_START 6; SHOP_HOURS [9,16]; WAKE [7, +2.5]; BACK [16, +3]; POLL 30; SCAN 4; IDLE_SHUFFLE 60; DISPATCH_EVERY 10; NEWS_EVERY 150; PACE 0.5; MAX_STEPS_PER_FRAME 8.
Map: W 480; H 270; BUCKET 8; ZONE_RADIUS [0.5,0.85]; CENTRE_WANDER 0.3; RING_W 3; MIN_BLOCK 8; BLOCK_MAX [32,56,120]; STREET_W [4,3,2]; LOT_DEPTH [[12,16],[18,24],[30,40]]; LOT_W [[8,14],[12,18],[30,50]]; MIN_LOT 6; SETBACK [[0,0],[2,4],[2,2]]; SIDE_GAP [0,1,1]; HOUSE rural [14,22]; ROOM_MAX [5,10,12,0,12,10,12,7,10]; MIN_ROOM 3; DOOR_GAP 3; SECOND_DOOR_LEN 6; MIN_BUILDING 6; CELLS_PER_DOOR 40; DISTRICT 40; SCHOOL_LOT_W [26,36]; LAMP_EVERY 26; TILE 4 px; SPRITE 8 px; SPRITE_ZOOM 3; ZOOM_MAX 16; FOLLOW_ZOOM 4.
People: PEOPLE 10000; FAMILY_MAX 6; SECOND_ADULT_P 0.7; STUDENT_P 0.4; GRANDPARENT_P 0.15; STUDENT_AGE [18,24]; WORKING_AGE [18,64]; OLD_AGE [66,88]; FORCE_AGE [24,55]; HOME_FILL [0.85,0.7,0.6]; ZONE_WEIGHT [3,0.5,0.2]; WORK_CANDIDATES 3; CAPACITY_CELLS 1.5; SENIOR_FILL 0.3; NURSES_PER_ROOM 1; OLD_EVERY 2; OLD_OUT 0.5.
Force: POLICE 60; MAX_POLICE 200; MEDICS 30; MAX_MEDICS 100; GUARDS 8; MAX_GUARDS 50; GUARD_HOLD 0.5; BREAK_P 0.3; SPARE 2048 (free slots for placed zombies).
Sight and shots: SIGHT [12,16,14,0,12,16]; SIGHT_HUNGRY 10; RANGE 10; CIV_RANGE 6; SHOT_COOL 30; CIV_SHOT_COOL 90; LOSE [0,60,150,0,0,60]; ALARM_TICKS 60; AWARE_TICKS 300.
Infection and zombies: INFECT [150,450]; BITE_COOL 15; BITE_SLOW_MAX 4; ZOMBIE_FOOD 3600; STARVE_FAST 12; SHAMBLE_EVERY 2; WANDER_R 20; DOOR_HP 90; WALL_HP 900; BREACH_HORDE 12; SWARM_NEAR 6; SWARM_ROAM 30; SWARM_STALE 600; SWARM_HUNGER 0.5; SWARM_SPREAD 7.
Fleeing: FLEE_HOME_R 60; FLEE_HOME_FAR 200; SPIRAL_FAR 16; SPIRAL_MAX 24; BREAK_CLEAR 3; CORDON_R 2; CORDON_TICKS 30; CORDON_HOLD 900; GROUND_SCAN 48; BLOCKED_RANDOM 3; BLOCKED_REPLAN 30; DOOR_BUSY 6.
Calls and police: CALL_EVERY 300; MAX_CALLS 64; CALL_STALE 900; CALL_SHOW 150; RESPOND_LINGER 450; RESPOND_NEAR 2; OFFICERS_PER_CALL 3; LINE_TICKS 900; CURIOUS_R 5; CURIOUS_P 0.12; GAWK_R 6; GAWK_STAY 600; BEAT_EVERY 900; RANK_STATION_EMPTIES 2; RANK_LINES 3; RANK_LOCKDOWN 4; RANK_OVERRUN 5; DANGER_Z [0,5,20,100,500]; RUIN 0.9.
Medics: BODY_SAMPLE 16; GIVE_UP 60; MEDIC_CLEAR 6; MEDIC_WAIT 150; HEART_P 1/30000; DOWN_TICKS 300; REVIVE_P 0.3; CURE_BEST 0.6; CURE_FLOOR 0.02.
Hunger and economy: FOOD_FULL 10800; HUNGRY 7200; STARVING 3600; FRIDGE_START 4; SHOP_STOCK 200; SHOP_CAP 2000; MEAL_PRICE 3; WAGE by kind [0,12,10,10,0,0,5,10,0]; PENSION 4; DOLE 3; START_MONEY [10,40]; FARM_YIELD 40; MEALS_A_HEAD 2; CROOK_P 0.1; BORN_CROOK_P 0.003 (salt 7); JOB_P 0.01; MURDER_P 0.1; CRIME_HEIST 3; CRIME_MURDER 4; JAIL_TICKS 3600; FORAGE_STAY 1200; TRIP_P 1/400; SHOP_STAY [600,1800]; ROAM_STAY 300; STROLL_R 12.
Fear and fright: FEAR_UNIT 0.004; FEAR_HALF 1800; FEAR_LOCK 0.5; FEAR_HOME_P 0.02; FEAR_HOLD 600; MOOD_P 0.001; DOOM_RANK 4; DOOM_FEAR 0.8; SCARE_MAX 255; SCARE_SHOOTING 160; SCARE_BURGLED 128; SCARE_LOOTING 64; SCARE_HOME 128; SCARE_FADE 3; WITNESS_R 6.
Armory: ARMS_PER_OFFICER 3; CALLUP_FORCE 0.8; CALLUP_R 90; RAID_R 90; MUSTER_FLEE 6; RAID_FLEE 3; RAID_HOLD 300; ARMED_BODY 3.
Fire: FIRE_EVERY 10; FUEL_FLOOR 45; FUEL_DOOR 30; FUEL_WALL 120; SPREAD_P 0.06; WALL_CATCH 0.1; EMBER_P 0.01; FIRE_P 0.001; EMPTY_MULT 3; BURN_TICKS 120; CATCH_CELL 0.02; CATCH_P 0.003; FRENZY_EVERY 15; FRENZY_R 8; BURN_WAIT = DOWN_TICKS; HEAL_TICKS 600; SCARE_FIRE 128; FIREFIGHTERS 20; MAX_FIREFIGHTERS 100; FIRE_PER_CALL 4; SPRAY_EVERY 5; SPRAY_HIT 15; SPRAY_R 4; BUILDER_P 0.1; BUILDER_SALT 11; REPAIR_TICKS 150; BUILD_BUDGET 900; FIRE_HOURS 3 and DOUSED_WORTH 3 in news.ts.
Army: SQUADS 16; MAX_SQUADS 64; SQUAD 6; ENTRIES 8; CONVOY_GAP 60; TRUCK_TICKS 240; CHOPPER_TICKS 150; CONVOY_N 9; GRACE 300; ARMY_COOL 10; SQUAD_GAP 6; SWEEP_TICKS 600; SENTRIES 2; RUN_R 16; RUN_TO_P 0.5; EDGE_P 0.5; SIGHT[Soldier] 16; LOSE[Soldier] 60.
Feed and news: MAX_POSTS 40; POST_EVERY [480,180,90,45,30,30]; MAX_EVENTS 1024; FILLER_HOURS 24; HARVEST_HOURS 24; DRY_HOURS 6; EMERGENCY_HOURS 3; thresholds SHOTS 10, LOOTS 20, ARRESTS 5, HUNGRY 100, ARMED 10, CIV_SHOTS 10, CROOKS 5, BROKE 20, HAULS 30, BREAKS 3, FRIGHTS 20, DRY_PER_SHOP 10. COINS_FULL 60 (card bar).

---

## 19. Invariants and test scenarios for a port
Invariants:
- All simulation state is per-slot numbers (flat arrays) plus per-room and per-cell numbers; no object graphs, no stored paths, no stored references between agents other than slot indices that are re-validated when read.
- Identity is a pure function of (seed, slot).
- The simulation has no dependency on the renderer or the page.
- Event tables (fear weight, post probability, post lines, core phrases) are indexed by event code and must be extended together.
- Zombies alone on cells; people share cells; a Hole passes only zombies; a held door passes nobody.

Scenarios the current test suite checks (reproduce them):
1. A quiet city for a day: people walk home → work → home through doors that close behind them; nobody starves; no zombies appear.
2. A zombie cannot pass a closed door; it pounds; two pound twice as fast; a broken door never closes.
3. A bite infects; the victim keeps running; the turn comes when the clock runs out; a second bite halves the clock and slows them.
4. Sight: down a street yes, through a wall no; the alarm spreads awareness in the bucket.
5. Police shoot a zombie in range on a clear line and hold fire with a person in the way; a zombie on the officer's own cell is shot point blank.
6. A scream is a call: a standby officer leaves the station for the street; the force can be resized (new officers wait at the station).
7. A medic carries the bitten to a ward, where they recover with a chance fixed by the clock left on arrival, or turn strapped down and are put down by a medic; with every bed taken the bitten are left; a restrained patient bites and frightens nobody; a medic clears a body and frees its slot.
8. An officer at a scene turns the unaware back and sends the scared farther.
9. The rank climbs with the turned; from three stars officers stand on doors; the curious come to look.
10. Fear from bad news fades; afraid people go home; in a panic nobody goes to work; the hungry go out all the same.
11. Under lockdown a horde of twelve wears a wall through; fewer, or no lockdown, and walls hold.
12. The day: work in the morning, home at night, light levels by hour.
13. Hunger: eat from the fridge; shop when bare (in shop hours, paying at a staffed shop, groceries home); loot a shut shop only when starving; raid a neighbour when the shops are dry; starve to a body.
14. The zombie clock: a zombie starves a day after its last bite; alone in a home it is gone the next morning; with nobody alive the last zombies are gone within two hours.
15. Lockdown looting: an officer on patrol takes a looter in sight to the cells; released when the lockdown lifts and the sentence is served.
16. The armory: three weapons an officer; the setup resizes it; the outbreak freezes it; the call-up arms the near men only (not women, the old or the far); it ends with the rack bare; overrun, the scared break in; armed residents shoot within six cells on a clear line and lose the weapon on turning.
17. Strains: runner never shambles, instant turns on the bite; swarm zombies on the road gather, share prey, and a desperate one leaves to search alone.
18. People pass through each other in streets and doorways; a walker gets round a standing person without looping.
19. Ruin: at nine tenths dead or undead nobody works, calls or buys; the hungry loot even their own shops.
20. Economy: a wage once a day on arrival; a household shopping trip paid into the till; the harvest hauled to the nearest shop; a crook takes without paying and is jailed in peace; the care home runs on its residents' pensions through its nurses.
21. The prison: a looter goes to its cells for a sentence by crime and record; a guard shoots at the gate; with the guards fallen the inmates break out.
22. Fright: a bystander in a looted shop takes a fright that fades; gunfire close by frightens past the line and is posted; a zombie in sight fills the scale.
23. Heart attacks: an old person collapses; a standby medic answers and revives or not; with no medic they die within two hours.
24. Cards and people: identity stable; the dead keep their name and cause; the card has rows for age, job, coins, belly, fear and home, with bars; the family is listed with slots.
25. News: a quiet day gets one filler a day and nothing else without crime or death; the first bite and the first turn are told once; off air once the undead outnumber the living.
26. Born criminals: a seeded few in a thousand; a night job to the armory from a home near the station takes a rifle (a heist, not the break-in); an armed one in the street shoots a resident for the purse (murdered, a call); the gunman is taken in on sight from then on for a four-day sentence; the heist alone does not get them caught.
27. Guns on bodies: a murdered armed resident leaves a rifle; the next person on the body takes it (armed 3); a medic clearing the body frees the slot clean.
28. The army: the dispatch lands squads where the vehicles stop, trucks raise their barricade stretches and the last landing the rest; a soldier shoots every ARMY_COOL, zombies only through the grace, then a person (Executed, trust lost, witnesses post Fired); the sweep clears a building room by room, a zombie behind a shut door included, moves on, keeps the followers close, and the next slot leads when the leader falls; a sentry holds and goes in after a beaten squad; the people come out to the convoy through walls while they trust it, run from a soldier in sight after, half for the ring road; an armed resident shoots a soldier (Gunned); nothing alive but the army and no zombie → sterilised, bodies cleared, squads out; no soldier → lost.
29. Fire: a lit floor burns its fuel down, spreads through its building with the dice and not across the street, burns a door broken and a wall into a hole, and goes out charred; a burning cell is refused to walkers; nothing spreads when the dice say no.
30. Burning: a person on a burning cell runs in a frenzy lighting what they cross now and then and dies as charcoal; a burning zombie's bite lights its victim, who burns before they turn; the turned keep burning; an inmate runs, a strapped patient burns where they lie; doused, a burned person is down for a medic, carried to a ward and healed, or dead in two hours; a household sees its fire, is frightened, calls the brigade, flees out of the house and waits in the street till it is cold.
31. The brigade: an alarm sends the nearest free firefighters, who spray the burning cells of the building from beside them till it is cold, put out a burning person first, back off from a zombie with the alarm back on the queue, and go home when the building is cold.
32. Builders: a tenth of the office workers; by day in peace one mends the nearest damage (a hole, a broken door, a charred floor), then the next or the office; under police lines they do not; frightened off a job, they give it back.
33. Bodies: an ordinary person walks round a human body, never onto it; a body in a doorway seals nothing; the armed step over; a rifle is taken from the cell beside the body.
