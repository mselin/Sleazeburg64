# Roadmap

The plan is to prove the hard parts first. On a C64 those are smooth scrolling and getting enough moving
objects on screen, so the early milestones are about those and the game itself comes after.

Each item has a matching issue; this page is the overview.

The game's rules and look, with the numbers, are in the browser game's
[design document](https://github.com/mselin/gta-c64/blob/main/specs/design.md): the palette,
people, cars and walls, heat and the police, the title and the icon. The items below follow it, and its
"C64 notes" point out where the hardware forces a choice.

Each project stays in its own repository (`AGENTS.md`, "Stay in this repository", #69). Notes on what changed in the
browser game come from its sessions when the owner asks, with links to the design document and the pull request.
How the C64 version does it is decided here. Where the design document is unclear, wrong or hard to follow on a
C64, that goes in an issue in mselin/gta-c64, and the browser game's sessions change it.

## Milestone 1: can it scroll and drive?

- **1a. City viewer** (done). The city drawn in character mode, moved a tile at a time with the joystick.
- **1b. Smooth scrolling** (done, not yet tried on real hardware). Eight-way pixel scrolling using the VIC
  fine-scroll registers and a second screen, with colour memory worked out after each swap ahead of the beam.
  Top speed 4 pixels a frame, one character every two frames, as fast as the browser game's sports car.
- **1c. A car you can drive** (done, not yet tried on real hardware). One sprite in 16 directions, the
  browser game's handling in fixed point (including the slide), collision with buildings and trees, and the
  view following the car. Top speed 4 pixels a frame, as fast as the view can scroll.
  Its middle goes no nearer the city's west and north edges than 8 pixels, and the east and south than 11
  (#159): further south its sprite would reach the black band under the city, as on foot (`car.FAR_EDGE`).
  - **To check against the design's wall rules.** The browser game had a bug that let a car drive through a
    building, and now never lets one through: a car that hits a wall bounces back at 30% of its speed and,
    above 35 px/s (0.7 pixels a frame), takes damage; a car that only clips a corner slips up to 3 pixels past
    it; and a car found inside a wall is moved out to the nearest clear spot rather than left free to move.
    `src/car.asm` lets a car that is inside a wall move anywhere until it is out, which is the idea behind
    the browser bug, so it is worth checking that a car can never get there by driving.
  - **The design's new handling** (mselin/gta-c64#31, #46; done, not yet tried on real hardware). Without the
    handbrake the car turns no sharper than its grip holds, so flat out it takes a wider line: from about 3.2
    pixels a frame on the road (163 px/s), with a table of the most turn for each speed, and sooner where the
    grip is less (braking, on grass, in the water). Grass slows the car as well as making it slide. See the
    design's [Handling](https://github.com/mselin/gta-c64/blob/main/specs/design.md#handling).
  - **Changed in the browser game: settling onto a street's line** (mselin/gta-c64#55, #87). A car someone is
    driving, let go of within about 11° of one of the eight ways (the axes and the diagonals), eases onto it and
    keeps to it, at most a sixth of its steering rate, so it reads as straightening up rather than a snap. The
    browser game also draws cars in 64 directions now. See "Settling on a straight line" under the design's
    [Handling](https://github.com/mselin/gta-c64/blob/main/specs/design.md#handling).
    Done here (29 November 2026, #165): the player's car, wheel straight, not on the handbrake and faster than
    5 px/s, within `car.SETTLE_NEAR` ($0800, 11.25°: half a picture step, against the design's 0.2 rad, so the sprite
    never changes while it settles) eases on by a sixteenth of how far off a frame, at least 17 and at most
    the steering rate or 104 (a sixth of the most), and then keeps to the way (`car.settle`). The traffic and
    the police drive the lanes, so they do not. The C64 keeps 16 directions. In a frame that moves the colour
    memory the car neither steers, settles nor has its tyres grip, and the next frame does each twice (#233).

If 1b and 1c feel right on real hardware, the rest is a long list of known work.

## Milestone 2: a city with things in it

- A raster split so the status panel has its own colours (done with 1b: it had to be, to keep the panel still).
- The player on foot, and getting in and out of cars (done, not yet tried on real hardware). The design draws
  the player in a yellow jacket with a black and then a white outline, about 12 pixels across, so that it
  stands out: here a multicolour sprite in eight directions and the design's five walking poses, and two
  pictures swimming. Fire with the stick centred gets out of a slow car, and into the nearest car within
  reach, a passing one included. Still to come, with the things they need: the driver of a car that is taken
  (people), being hurt by cars (health), and something for fire to do away from a car (fists and weapons).
  The player's frames come from the design's figure (`tools/assets.mjs`), so fighting adds four more poses to
  them: the arm out with a gun, a fist or a knife, and lying knocked down.
  - **Getting out just after the screen swaps** (#205, done 18 December 2026): in the frame that works out
    colour memory, getting out (the panel's message, the car left in the traffic) made the frame late, on the
    C64 at heat 5 and on Sleazeburg128 before #207. Fire pressed in such a frame now counts in the next, a
    frame later; the browser game has no such frames. At heat 5 that frame is late about half the time
    creeping slowly in the game build, fire or not: heat 5's own load (#247; `docs/NOTES.md`, Frame budget).
  - **Changed in the browser game: the driver of a car that is taken** (mselin/gta-c64#66) is thrown out at the
    door onto the ground, facing away from the car, and lies there as anyone knocked down does, 4 seconds, before
    getting up. A passer-by then runs from the player. The driver of a police car is a police officer, who
    carries on as the police do. The crime is the taking of the car, not a knock-down as well. See "Taking a car
    from its driver" under the design's
    [Cars](https://github.com/mselin/gta-c64/blob/main/specs/design.md#cars).
- Traffic: a few cars following the lanes, drawn with a sprite multiplexer (done, not yet tried on real
  hardware: five cars, which is what the frame time allows beside the passers-by (six before them, the owner's
  choice); the multiplexer shares sprites 1-7 and the tests try it with sixteen). The player's car bounces off traffic, and wrecks a car it hits hard.
  By the design's [Car against car](https://github.com/mselin/gta-c64/blob/main/specs/design.md#car-against-car),
  crashes go by each car's weight, and a knock off a car's middle spins it (#46, done; not yet tried on real hardware).
  Weight (26 December 2026): a car hit at 0.7 pixels a frame or more is knocked off its lane, the way it was hit and as
  it lies, sideways if it was hit in its side. It takes its share of the push by its mass, in shifts rather than a
  table: about 0.62 of the speed for an ordinary car, 0.56 for a police car and 0.5 for the limo (the design's 0.60,
  0.57 and 0.47 for a sports car hitting them), up to 2 pixels a frame. It slides to a stop, or stops on the pavement
  before a wall or water. The player's car, a sports car whatever it is, goes on at a quarter of its speed (the
  design's 0.30, 0.27 and 0.17). What differs from the design: the C64 has no vans, sports cars or taxis in its traffic,
  only colours; how hard a hit is goes by the player's own speed, not by the two cars'; and the ! over the job's limo
  stays where the limo was parked if the limo is knocked away.
  The spin is in since 29 November 2026: the player's car running into a car with its front or
  its back (two of the three points it is tested at) spins by the design's "Spin", the push times its lever, which
  here is |v × the sideways part of the car's direction| / 2 with the velocity before the bounce (/ 4 after a hard
  hit, which takes less off the car's speed than a bounce): one multiplication a crash (`car.spin_hit`), up to 255. It turns the car 4 × spin angle units a frame, the way the
  push swings it, and the tyres take (grip + 4) / 8 off it a frame (6 at full grip: a hard knock stops in about a
  quarter of a second). Hit with its middle, it does not spin. A spin that would swing it into a wall stops, it
  does not settle onto a street's line while it spins, and getting into a car starts it still. Traffic cars
  keep to their lanes and do not spin.
- Pedestrians (walking passers-by done, not yet tried on real hardware): up to four at once, multicolour sprites
  shared through the multiplexer rather than characters (the owner's choice: characters could only be grey and
  black), the player's figure in four directions and five poses in one of the design's eight shirt colours, with
  black outline and hair and yellow skin, the colours all multicolour sprites share. They appear out of sight on
  pavements and plazas, walk the pavements, plazas and grass, go once far off, and move only in a frame with
  time to spare (`src/people.asm`). The player's car going 30 pixels a second or more runs someone over: they lie
  flat in the design's knocked-down picture for four seconds, then are gone (no stain, which the city's characters
  cannot show, and no heat yet). They cross roads now and then (one time in ten when they pick a way), traffic stops
  for anyone on the road ahead of it, and cars are solid for them (below). Punches are in: with no gun yet the game starts
  with no ammo, fire on foot knocks down the passer-by in front (7 pixels ahead, within 7), who lies four seconds,
  then gets up and runs from the player for two seconds at twice their pace, as does anyone within 60. The player's
  arm goes out for 0.2 seconds with each punch, in eight frames drawn from the same figure: since 29 November
  2026 four of them are kept with the player's other frames at `$2600` and the rest are their mirror images, made
  as they are shown, which leaves `$0300`-`$03ff` (the KERNAL's pages, unused once it is switched out) for the
  helicopter's frames. Punches, running people over and taking a car
  from its driver add heat (below). The knife and the gun are in (Pickups, below). Riders are in. They were scooter riders at first,
  and since #123 they are always skaters (Pedestrians, below). About one in seven of those who arrive is one (a
  random byte below 36), in light grey, which no passer-by wears, at 46 pixels a second. They ride the way they
  go in four frames of their own and lie beside the board when knocked down. Killed, they drop nothing (the
  design: they pay $0). Not yet: the design's "+$0 (PUBLIC SERVICE)",
  which the browser game floats over them. Still to come: the police. The design draws people about 12 pixels across in
  chunky 2 × 2 pixels with a black outline, more than one character, and police officers in light blue with a
  white cap; passers-by never look like the player or the police. Walkers have five walking poses, arms and feet
  swinging opposite ways, a pose with the arm held out for a shot, a punch or a stab, and one lying knocked
  down. See the design's
  [People on foot](https://github.com/mselin/gta-c64/blob/main/specs/design.md#people-on-foot) and its C64 note
  on characters and sprites.
  - **The same figure as the player.** The player's frames in `tools/assets.mjs` already draw the design's
    figure, so passers-by and the police can reuse that code with their own colours.
  - **Memory is the limit.** A figure has nine poses in each direction it keeps: five walking, the arm out with
    a gun, a fist or a knife, and knocked down. Mirror images save some, as they do for the player. The handover
    notes say more sprite frames mean moving code out of the way, or keeping fewer frames.
  - **Cars are solid for people on foot** (mselin/gta-c64#38; done for passers-by: the player and the police
    to come). The browser game let people walk through a
    stopped car and scooter riders ride through one. Now a car's body, its length and width turned with it,
    stops anyone on foot. A passer-by stops just short of it, waits 0.4 seconds, then steps sideways round its
    nearer end and carries on; with no way round, or after 3 seconds, they turn another way. The police and
    anyone fleeing go round the same way, the player slides along a car's side, and someone a car has stopped
    on can walk out from under it, but never into another car or a wall. See "Cars are solid for anyone on
    foot" in the design's
    [People on foot](https://github.com/mselin/gta-c64/blob/main/specs/design.md#people-on-foot). With five
    cars and four people here, that is at most twenty boxes to test a frame. On the C64 the passers-by test the
    traffic's boxes (traffic.bump's, 3 pixels larger for their feet) and a square round the player's car, and
    each walks every other frame, two frames' worth at a time, to keep within the frame time.
  - **Changed in the browser game: skaters on classic** (mselin/gta-c64#89, #91). The riders on the pavements
    follow the difficulty (below, under Title screen): scooter riders on modern, skaters on classic. A skater has
    a light grey hoodie and stands side on across a cyan skateboard with black wheels, at 46 px/s. The two rider
    jobs, the news line and the title's greetings speak of skaters on classic. See "The riders" under
    "Difficulty" in the design's [Title screen and icon](https://github.com/mselin/gta-c64/blob/main/specs/design.md#title-screen-and-icon).
    In the C64 version the riders are always skaters, as the C64 version is the classic game only. A skater is
    in light grey (no passer-by's shirt either), at 46 pixels a second (235/256 of a pixel a frame), side on
    across a black board. Cyan is no colour a multicolour sprite has besides its own, so the board and its
    wheels are black. The skaters have four frames of their own and one lying beside the board, at `$0d80` in
    the program file. The scooter riders that the C64 version once had for modern were removed by #123. The rider
    job speaks of skaters (SKATE OR DIE, under Jobs below; SCOOTER SEASON on Sleazeburg128's modern). Still to
    come: the news line and the greetings that speak of skaters.
  - **Fixed in the browser game: running over, end to end** (mselin/gta-c64#110). Running someone over was
    two circles, round the car's middle and its nose, so a sedan's back corners and a limousine's ends could pass
    over people. Now a car at 30 px/s or more runs over anyone whose shoulders (5 × PERSON) touch its body, its
    length and width turned with it, corners included; the same for a car hurting the player. Below 30 px/s a
    car runs no one over but no longer rolls onto people either: it pushes them out to its nearer side, or the
    other side, or with no room knocks them down. See "Hit distances" and "Cars are solid for anyone on foot" in
    the design's
    [People on foot](https://github.com/mselin/gta-c64/blob/main/specs/design.md#people-on-foot).
    - On the C64 (28 November 2026), the player's car runs over by its whole body: someone's middle within
      12.5 pixels of the car's middle along it and 8 across (its body, 20 by 11 since #126, with their shoulders),
      turned with the car's picture (one of 16 ways), worked out in 64ths of a pixel with the multiplication's
      table (`people.struck`). A traffic car hurts the player on foot by its body too: their middle within 12
      pixels of its middle along it and 7 across (`police.hits`), turned to the axis it faces nearer (it turns
      only at crossings; the design turns it all the way).
    - On the C64 (28 November 2026), the push aside: the player's car going slower than that, but at least 1
      pixel a second on either axis, pushes someone whose middle it covers (within 11.5 pixels along it and 7
      across, rounded) out to 8 pixels across it, the side they were nearer first, then the other, to the first
      that is not a wall nor a traffic car's body; with neither, they are knocked down as by a punch (they get
      up, half a kill's heat, and who is near them runs; `people.push_io`, under the I/O area). Not done yet:
      traffic pushing people aside (on the C64 people keep off the roads), and Big Honk being ruffled (here
      Big Honk is not one of the people).
- Water: cars flood and sink, people swim (done, not yet tried on real hardware). The player's car wades,
  slower the deeper it is, floods once it is wholly in, and sinks in three colours, leaving the player swimming.
  It stops where it floods rather than drifting on, and it is out of the way from the moment it floods rather
  than once it is on the bottom. See the design's
  [Water](https://github.com/mselin/gta-c64/blob/main/specs/design.md#water).
  - **Fixed in the browser game:** getting out of the car in the very frame it floods stopped the game with an
    error, as the flood had already taken the player out of it. Now the player is simply left swimming
    (mselin/gta-c64#56).
  - **Changed in the browser game** (mselin/gta-c64#74):
    - Nobody shoots while swimming: the police in the water hold fire until they are out, as the player already
      could not shoot or fight there.
    - A fountain's water is its round pool, out to 13 pixels from its middle, just inside its black rim at 15.
      The corners of its 2 × 2 tiles outside the rim are plaza, so nobody swims on dry ground beside it.
    See "A fountain" under the design's
    [Water](https://github.com/mselin/gta-c64/blob/main/specs/design.md#water).
- Big Honk, the crime boss (done, not yet tried on real hardware): a goose who wanders The Moat, crossing a
  bridge now and then, and whom nothing hurts. A car that runs into him only makes him flap and run off. One
  multicolour sprite, shared through the multiplexer. Ruffled, he honks (#163): two blasts of a sawtooth on
  the SID's third voice, 361 to 331 Hz for 0.12 s, a 0.04 s gap, then 331 to 286 Hz for 0.16 s (the design's
  370 to 330 and 340 to 280), in steps of two frames, each fading as it goes. The design checks once, as he
  is ruffled, that he is on the screen; here he is heard in each frame he was shown in the frame before, so
  he goes quiet if he runs out of view mid-honk. Still to come: traffic stopping for him once it looks out
  for people.

## Milestone 3: the game

- Heat and police, by the design's rules: the heat levels and what each crime adds, the distances the police
  notice from, and the stolen police car (driving one where the police notice it raises the heat to 2).
  - **Heat** (started): points, kept in halves, at most 230; the levels from 8, 25, 60, 110 and 180, with their
    messages; it cools a level every 9 seconds with no police near, its points to that level's start, the time
    counted afresh with every crime (`status.add_heat`, `status.cooling`). The crimes the game has so far: a
    punch that lands 3, a stab or a kill 6, a shot 1.5, a car hit by one 1 (a police car 5), taking a car from its driver 4,
    ramming (see Milestone 4). Still to come: police cars' own crimes.
  - **The chase** (started, `src/police.asm`). With heat, up to min(5, heat) police cars, one every 2.2
    seconds: traffic cars marked in `police.cop`, white, at the fastest a traffic car goes (100 pixels a second
    where the design's do 188: a traffic car's speed is a byte), appearing where traffic does. While there is
    heat no other traffic appears: the traffic's five places are the police's. At a crossing a police car takes
    the way that closes the longer of its gaps to the player, across or down, else the other, else straight on;
    with no heat it drives as traffic does. A police car (not a wreck) within 150 pixels either way is near:
    then, with heat, the border flashes red and blue every 25 frames, and the heat does not cool. **Busted**
    (done): with heat, in a car slower than 12 pixels a second either way, a police car (not a wreck) within 24
    pixels either way, for 2 seconds on end. The police cars go, and the heat, the ammo, the knife and the fine
    by the heat at the arrest (#190); the car is left where it is; the player is on foot at the police station
    (where the browser game has it), with the message BUSTED. YOUR WEAPONS ARE NOW EVIDENCE (it cannot say how
    much was taken: the panel's messages are fixed). The frame it happens in draws the screen afresh and is late.
    Busted with less than the fine, the game is over: the jail ending (#194, below). **Officers on foot** (done): a police car and the player
    both slower than 30 pixels a second within 36 pixels either way, an officer gets out beside it (12 pixels to
    its side, the middle of that tile), up to four on foot, and the car is left empty. They are passers-by's
    places, in light blue at 47 pixels a second (the browser game's pace: the design does not give it, mselin/gta-c64#108); with
    heat they walk at the player, the longer gap first, the way someone running away walks away; with none, as a
    passer-by. While there is heat no new passers-by arrive, and an officer may take the place of one out of
    sight. Within 120 an officer who is not down is the police near; within 7 of the player on foot, they arrest
    them (the browser game's rule, mselin/gta-c64#108); within 13 of the player's car going slower than 22 pixels a second, for 0.7
    seconds on end, too. Each count to an arrest goes back to 0 when the player is free of it, and with no heat.
    Knocking one down is 14 heat, killing one 28. The design's white cap cannot be shown in a sprite's colours.
    **The siren's sound** (done): with the siren on, the SID's first voice wails every 0.7 seconds, a square
    wave, 620 Hz for 17 frames then 830 Hz for 17, then a frame of nothing; it stops the moment the police are
    out of range, and starts afresh, from the low note, when they come back (`police.wailing`). It is the
    game's first sound. **A stolen police car** (done): taking a police car from its driver is 16 heat (an
    empty one, none); driving one with heat 1 while the police are around (a chasing car within 150, an
    officer within 120) puts the heat straight up to 2, its start, with THE COPS KNOW THAT CRUISER. THEY DO NOT
    KNOW YOU., again whenever that holds; getting out ends it, and leaves it an empty police car. With no
    patrol cars yet, there are no police about at heat 0, so the rule only ever acts at heat 1 (patrol cars came
    after: see below). **Patrol cars** (done): with no heat, a new traffic car is a police car on patrol 18
    times in 256, the design's 7 % (#147: a fourth random byte below `police.ON_PATROL`; until then one time in
    eight, from bits the new car's rolls left spare, while the design gave no share, mselin/gta-c64#111). White, driving as traffic does. One within 127 pixels either way (the design's 130: the
    most the program's nearness test takes) sees a stolen police car, even with no heat, and counts as the
    police about when the player is wasted; with heat, it joins the chase. It does not keep the heat from
    cooling or set the siren off, as the design has it. **The police and the pavement** (done): in a car going
    faster than 15 pixels a second either way on a pavement or plaza, with a chasing car or an officer around
    or a patrol car near, it is 4 heat, at most once every 3 seconds (150 frames, counted only in the frames
    that look: with heat, or on a pavement), with one of the design's four lines from the police (the
    passers-by's random numbers pick it), unless the heat goes up a level and says so itself. Even with no
    heat a patrol car sees it, so twice makes heat 1. The GAGGLE cameras' part is Sleazeburg128's, on modern
    (#175).
  - **The paint shop, PAINT & PRAY** (done, the rule): at the wheel within 16 pixels of it either way (where
    the browser game has it, its PAINT) with heat, at most every 4 seconds: with $200 or more, $200 less, no
    heat, and a new colour at random (from the traffic's eight; a police car stays white), PAINT & PRAY: NEW
    COLOUR, SAME SINS. -$200; with less, PAINT & PRAY: NO CASH, NO ABSOLUTION. The design's other reason to
    stop there, a damaged car, holds here too (#267, below). The P on the map (done): the browser game's `marker`,
    a square with its edge and letter flashing cyan and white (each 16 frames, about a third of a second, near
    the browser's quarter) and black inside, always shown, heat or not, after the pickups and drops; looked
    for once a round of the pickups' nearness checks, and costing nothing in a frame while it is far. The
    arrow to it (done): with heat, at the wheel, and the shop not on the screen (12 pixels in from its edges),
    the browser game's `edgeArrow`: a cyan arrow at the edge of the view, one of 16 ways (11.25 and 33.75
    degrees, from 64 × the smaller distance over the bigger), 400 pixels that way kept 10 pixels inside the
    view (16 at the bottom, so it ends above the black band: #172), and an S on black 12 pixels back towards the player, kept 1 pixel inside. Worked out once a round
    (every 9 frames) from tables, with no square roots; the way's 11 × 11 picture is copied into the arrow's
    frame only when it changes; nothing is added to a frame with no heat.
  - **Hurt, and wasted** (done, the first part: cars). On foot, a car going faster than 45 pixels a second with
    its body near the player (12 pixels along it, 7 across, from its middle) hurts them, by its speed × 0.28 (the design's),
    and nothing hurts them again for 0.4 seconds; the browser game also pushes them along, which is not done
    here yet. At no health left they are wasted: the police and the heat go, health is full again, the
    hospital bills $500 and the player is at the hospital (where the browser game has it).
    The police take the knife and the ammo if they were about; the message is ST. INVOICE HOSPITAL:
    AMBULANCE RIDE (OUT OF NETWORK), or AMBULANCE RIDE BILLED. THE POLICE KEPT YOUR WEAPONS (the panel's
    messages are fixed: no amount). **Officers shoot** (done): from heat 3, an officer on foot who is not down
    and not in the water, within 95 pixels of the player either way, shoots at them, then again 1.1 to 1.7
    seconds later (55 to 86 frames, from the passers-by's random numbers). The bullet is the gun's (its three
    places shared with the player's shots, which cost nothing when none is free), one of eight ways, the nearest
    to the player's, at the gun's 240 pixels a second (the design's officers shoot at 200, straight at the
    player, with a little scatter: neither
    is done here). It hits only the player, in a car or on foot, within 3 pixels: 11 health. Shot dead, the
    police keep the weapons. A car blowing up with the player in it wastes them too (#267, below). Still to come: the
    officer's arm out as they shoot.
  - **The siren and the flashing border.** The border flashes red and blue (`$D020`, every 25 frames) only while
    the siren sounds: the police near, in play. It never flashes with nobody about, on the busted screen or
    while paused. The browser game got this wrong and kept flashing as long as there was any heat
    (mselin/gta-c64#18), so it is worth getting right from the start. See the design's "The siren".
  - **GAGGLE cameras** (mselin/gta-c64#53). The browser game now has surveillance cameras on poles at 17
    crossings. A crime one sees counts half again and brings the next police car at once. They also report
    speeding and fast driving on the pavement, and while one sees the player with heat, the heat does not cool.
    Ramming or shooting one sets off its alarm, which reports the tampering; then it goes dark until the city
    puts it back up. Each of these has its own status lines. See "GAGGLE cameras" under the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police).
    The cameras are modern's, so the C64 version has none; Sleazeburg128 has them on modern (#175, done).
  - **Changed in the browser game: the police helicopter** (mselin/gta-c64#83, #95). At heat 5 a police
    helicopter comes in from out of sight and follows the player over buildings and water, faster than any car, so
    it cannot be shaken off. It never lands, shoots or arrests: it lights the player up with a ring of yellow
    dots, and while it is overhead the heat does not cool. It leaves when the heat drops below 5 (the paint shop),
    and goes with the rest of the police when the player comes back from being wasted or busted. See "The police
    helicopter" under the design's [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police).
    **The searchlight (part 1, done, mselin/Sleazeburg64#151):** `src/heli.asm`. At heat 5 it comes from 120
    pixels straight above or below (the window shows 84), picked at random, and follows the player anywhere. How
    the C64 does it: where it is is kept from the player, each axis on its own, so it keeps up with any speed,
    and a thirty-second of the gap to where it drifts to is closed each frame (at speed, a frame that moves the
    colour memory closes none and the frame before it a sixteenth, #233); the drift is a triangle of up to
    4 pixels either way every 256 frames, across a quarter on from down. "Over the player" is within 21 pixels
    either way (a box, not the design's circle). The ring is one yellow sprite frame of 16 dots, listed first,
    before the cars (at speed, in a frame that moves the colour memory, its sprites as listed the frame before,
    #233). The panel says HELICOPTER OVERHEAD. SMILE the first time it is in view. While it is over
    them with no police car near, the heat does not cool. Below heat 5 it flies on the way it came, up or down,
    4 pixels a frame, lighting nobody, and is gone once out of view; wasted or busted, it is gone at once.
    Tests: `tests/e2e/heli-model.mjs`, held to the program every frame.
    **Its body and rotor (part 2, done, mselin/Sleazeburg64#153):** a blue multicolour body with a black
    windscreen and yellow skids, and over it a light grey two-bladed rotor that turns every other frame, both
    14 pixels up from where the ring is lit. The body faces east, west, north or south, the way it went most in
    the last 8 frames (by the sum and difference of across and down, so a diagonal picks one); north and south
    share one frame, turned over in place when it turns round. The rotor is listed first, so it is drawn on top.
    Below heat 5 the body and rotor still show while it flies off.
    **Its chop (part 3, done, mselin/Sleazeburg64#157):** while it is about, the SID's second voice (the siren has the first) gives a short
    burst of low noise every 4 frames, the gate on for 2 of them: every 0.08 seconds, where the design's is 0.09
    (4.5 frames, which a chop on whole frames cannot keep). Gone with it, the last burst fades by itself.
    **With the paint shop's arrow (#195, fixed 1 December 2026):**
    - The fault: both kept their variables in zero page from `$e0`. At heat 5 at the wheel, both run, so each
      wrote over the other.
    - The fix: the arrow's variables now come after the helicopter's.
    - The test: a police test holds both to their models while the helicopter is over the car with the arrow
      showing.
    - Frames late driving flat out like that (#196, fixed 1 December 2026): three exact savings (the two screens'
      swap, the helicopter's look and `car.survey`; `docs/NOTES.md`, Frame budget), and the police test holds
      every frame of that drive to time again.
    - Frames late driving flat out in circles at heat 5 (#233, closed 16 December 2026): exact savings in the
      sprite plan and the multiply took the worst drive found from 70 late frames of 400 to 59; then, as the
      owner chose, the helicopter's drift skipping the frames that move the colour memory, to 50; then its
      sprites listed again in those frames, to 39; then, as the owner chose, the steering and the tyres skipping
      those frames, the next frame taking a double step (the car handles in steps of two frames at speed, unlike
      the browser game), to 9, and the police test holds it there. The owner chose to live with what is left (16
      December 2026; the numbers on #233, `docs/NOTES.md`, Frame budget).
    - Frames late at heat 5 driving slowly, with five or six police cars near (#247, closed 22 December 2026):
      in the game build the frame that works out colour memory was late in 87 of 204 (heading east the police
      happened to stay further off). No exact saving was worth having. As the owner chose (18 December 2026), in
      that frame the police cars' own checks wait for the next: each car's lights-and-siren switch, an officer
      getting out, ramming, a patrol car joining the chase, and whether one is near. Late: 69 of 204. The frames
      that swap the screens and some others are late too with the police all around (338 of 3598 in all, from
      355). The owner chose to live with what is left (22 December 2026; `docs/NOTES.md`, Frame budget).
  - **Changed in the browser game: the police and the pavement** (mselin/gta-c64#107). Driving faster than 15
    px/s on a pavement or plaza where a chasing car, a patrol car or an officer on foot notices the player is a
    crime of 4 points, at most every 3 seconds, with a line from the police ("OFFICER: THAT IS A SIDEWALK, NOT A
    SHORTCUT." and three more). See "The police and the pavement" under the same heading.
  - **Fixed in the browser game: the arrest count** (mselin/gta-c64#95). Boxed in (2 seconds) and an officer at
    the window (0.7 seconds) each have their own count, back to 0 the moment the player is free of it. One shared
    count that never went back used to leave a close escape a moment's touch from arrest. The design now
    describes the officer-at-the-window rule too.
  - **Changed in the browser game: the paint shop arrow** (mselin/gta-c64#80). With heat, at the wheel, a cyan
    arrow with an S at the edge of the view points to the paint shop, PAINT & PRAY, where the heat goes. The
    design now describes the paint shop itself as well. And the stolen police car's rise to heat 2 is no longer a
    crime a GAGGLE camera adds to (mselin/gta-c64#100).
  - **Answered in the design: officers on foot and the traffic mix** (#108 and #111 in mselin/gta-c64, by
    mselin/gta-c64#116; no change to the browser game's play). "Officers on foot" under "The response" now gives
    their pace (47 × PERSON), their way (straight at the player, stopping within 6 × PERSON) and the arrest of a
    player on foot (within 7 × PERSON, at once). The design's [Cars](https://github.com/mselin/gta-c64/blob/main/specs/design.md#cars)
    now gives the traffic's mix: sedan 50 %, van 15 %, taxi 15 %, sports car 13 %, police car on patrol 7 %.
  - **Flatlined without the hospital's bill is a bust** (mselin/gta-c64#118, by mselin/gta-c64#120). Wasted with
    less than the $500 bill, the player goes as if busted: to the police station, weapons taken, fined by the heat
    (a fifth of the cash until mselin/gta-c64#144, below); with less than the fine it is the jail ending (BUSTED
    AND BROKE). The banner still says FLATLINED. In the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police), under
    "Wasted or busted".
  - **The police ram the player's car from heat 3** (mselin/gta-c64#119, by mselin/gta-c64#121). A chasing car
    aims where the player's car is going, keeps the throttle down into it, and when pressed against it drops back
    for a run-up and charges again. A knock the police car drove into is no longer the player's crime. Below heat
    3, and against a player on foot, nothing changes. In the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police),
    under "The response" and the crime table.
    **On the C64** (mselin/Sleazeburg64#149): the traffic here keeps to its lane, so a chasing car from heat 3
    charges along its lane at the player's car when it is ahead within 36 pixels and no more than 9 to the side
    (rather than waiting behind it), and once within 18 it stops and knocks the player's car on along its way by
    176/256 of a pixel a frame: under the speed of a wreck, so a knock into a third car wrecks nothing and is no
    crime. It drops back as it stops and charges again. Not against a player on foot or a patrol. The code waits
    past `HIGH_CODE` (`extra_late`, `src/waiting.asm`) and is copied up before the high code; its variables are
    in unused bytes of the stack page, the panel and the gap below the colour.
  - **Police cars flash a light bar** (mselin/gta-c64#122, by mselin/gta-c64#123). Across the roof, turning with
    the car: light red (10) on one side and light blue (14) on the other, the two halves swapping 6 times a
    second. It shows on a chasing car while there is heat, and from heat 3 on every police car with an officer
    at the wheel, patrols too; never on a wreck, an empty police car or one the player drives. It replaces the
    two small flashing squares on chasing cars. In the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police),
    under "The response", **Lights**.
  - **The title screen's bottom lines stay put** (mselin/gta-c64#124, by mselin/gta-c64#125). The text page and
    the sunset picture now put "PRESS FIRE TO COMMIT CRIMES" (blinking) at y 184 and the greetings at y 192,
    under the 180-pixel picture, so neither jumps when the pages change over. Before, the text page had them at
    176 and 188. In the design's
    [Title screen and icon](https://github.com/mselin/gta-c64/blob/main/specs/design.md#title-screen-and-icon),
    under "The two pages".
  - **Carjacking a police car raises the heat to 2** (mselin/gta-c64#126, by mselin/gta-c64#127). Taking a police
    car from its officer sends the heat straight up to 2, with one announcement, as well as being the 16-point
    crime. With heat 2 or more already, it only adds the 16. An empty police car taken is no crime and keeps the
    noticed-by-the-police rule. In the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police), under "A stolen police car".
  - **Drivers leave a flooding car** (mselin/gta-c64#128, by mselin/gta-c64#129). When a car with a driver floods,
    the driver gets out into the water where it went down and swims for the nearest land: a police officer from a
    police car, a civilian from any other. An empty car leaves nobody. In the design's
    [Water](https://github.com/mselin/gta-c64/blob/main/specs/design.md#water), under "Flooding".
  - **Fixed in the browser game: a flooding car ran over its own driver** (mselin/gta-c64#137, by
    mselin/gta-c64#139). A car that went into the water at speed still drifted on after it flooded, fast enough
    to run people over, and ran over the driver it had just left in the water, so mostly nobody was seen to get
    out. A flooded car now runs nobody over and pushes nobody aside, however fast it drifts. In the design's
    [Water](https://github.com/mselin/gta-c64/blob/main/specs/design.md#water), under "Flooding".
  - **A switch for a police car's lights and siren** (mselin/gta-c64#130, by mselin/gta-c64#131). Each police car
    has one switch for its light bar and siren together. The police switch it on as before (a chasing car with
    any heat; from heat 3 every police car with an officer at the wheel), and it stays on with the officer out of
    the car. It goes off for good when the car floods, or cools down once the heat is below 3 and the player is
    farther than a chasing car notices them at (at heat 0, wherever the player is). The siren also wails with a
    switched-on police car near the player. At the wheel of a police car the horn button is the switch, at any
    heat, with `SIREN ON. TRAFFIC LAWS ARE NOW MORE OF A SUGGESTION.` and
    `SIREN OFF. BACK TO BEING A REGULAR CRIMINAL.`; in other cars it is still the horn. In the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police), under "The response", **Lights and siren**.
  - **Officer down** (mselin/gta-c64#132, by mselin/gta-c64#133). When the player kills a police officer (shot,
    run over or knifed) where another officer sees it (one on foot, not knocked down, or one at the wheel of a
    police car, at the distances the police notice the player at), the banner shows `OFFICER DOWN` in red with
    `ALL UNITS RESPOND. THIS TIME IT IS PERSONAL.` for 2.5 seconds, the message line says
    `RADIO: OFFICER DOWN IN <DISTRICT>. ALL UNITS, ALL OF THEM.`, the heat goes up to at least 3, and every police
    car with an officer at the wheel chases the player. Unseen, it is the 28 points and no more. In the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police), the crime table and "Officer down".
  - **Police on foot radio for backup** (mselin/gta-c64#138, by mselin/gta-c64#139). An officer on foot who is
    not knocked down, with heat above 0 and the player within the foot notice distance, calls the 2 nearest police
    cars with an officer at the wheel that are not chasing yet; they give up their patrol and chase. The message
    line says `RADIO: FOOT PURSUIT IN <DISTRICT>. REQUESTING BACKUP.` After a call nobody calls again for 15
    seconds; with no car to send nobody calls. The same PR stops a flooding car running over its own driver. In
    the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police), **Backup**.
  - **Backup is heard coming** (mselin/gta-c64#140, by mselin/gta-c64#141). A police car sent by a radio call,
    backup or officer down, switches its lights and siren on at once and its siren is heard from twice as far as
    other police cars' (2 × the distance a chasing car notices the player at), so the player hears it before they
    see it. It stops answering when its siren goes off, or when the player takes the car. In the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police), **Backup**
    ("Heard coming") and **Lights and siren**.
    **On the C64** (mselin/Sleazeburg64#178): done, below ("Backup is heard coming").
  - **Banners along the top of the view** (mselin/gta-c64#142, by mselin/gta-c64#143). OFFICER DOWN, a job
    starting or ending, BUSTED and FLATLINED were drawn across the middle of the view, where the player is, and
    hid them for 2.5 to 3.2 seconds, often in a chase. The banner is now a strip along the top of the view, ending
    above the player's part of it however many lines it has, and the district and radio names at the top move
    below it while it is up. In the design's
    [Banners](https://github.com/mselin/gta-c64/blob/main/specs/design.md#banners).
    **On the C64** (mselin/Sleazeburg64#187): done. The one banner, BUSTED or FLATLINED (and jail's lines),
    is the top six rows of the screen (`police.BAND`), the first of them blank, and ends 32 lines or more above
    the player's middle. It has no line of the title's colour under it. Officer down and the jobs have no banner:
    a title takes up to six sprites, which the city needs while the game goes on, so the panel's message says it.
  - **The fine goes up with the heat, in dollars** (mselin/gta-c64#144, by mselin/gta-c64#145). Busted, the
    player was fined a fifth of their cash at any heat, and a fifth never takes all of it, so a bust ended the
    game only with no cash at all. The fine is now by the heat at the arrest: $100 at heat 0 or 1, $250 at 2,
    $500 at 3, $750 at 4 and $1000 at 5. With less than the fine, the game is over: the jail ending, BUSTED AND
    BROKE; with exactly the fine, the player pays it all and plays on. The hospital's $500 bill is unchanged, and
    flatlined short of it is a bust, fined by the heat as above. In the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police), under
    "Wasted or busted".
    **On the C64** (mselin/Sleazeburg64#190): done, by the same table, taken as the player goes down; with less
    than the fine, the jail ending (mselin/Sleazeburg64#194).
- Fighting on foot, by the design's
  [Fighting on foot](https://github.com/mselin/gta-c64/blob/main/specs/design.md#fighting-on-foot): fire uses
  the gun while there is ammo, then the knife if the player has one, otherwise fists. A punch knocks someone
  down for 4 seconds, for half a kill's heat; a police officer who is down cannot arrest, shoot or notice the
  player. A stab kills, and reaches farther. The panel shows `AMMO12`, then `KNIFE` or `FIST`.
- Cursed driver assistance (#61). This entry was removed by #123. The browser game has cursed driver
  assistance only on the modern difficulty (mselin/gta-c64#85), and the C64 version is the classic game only
  (see "The modern difficulty" under What will not carry over, below). Anti-theft (#120) and lane assist (#121)
  had been built here, and #123 took both out again, with their status lines and the assist bytes in the
  traffic's tables and the car.
- **Car damage** (done, not yet tried on real hardware, #267; `src/damage.asm`), by the design's
  [Walls](https://github.com/mselin/gta-c64/blob/main/specs/design.md#walls) and
  [Car against car](https://github.com/mselin/gta-c64/blob/main/specs/design.md#car-against-car). Walls, crashes,
  a police car's rams and shots wear a car down, each kind by what it can take; the CAR bar shows the player's. Under
  40 a car is slow. With nothing left it burns for 2.6 seconds, and the panel says YOUR CAR IS ON FIRE. THIS IS FINE.
  Then it blows up: people near die, which is no crime, cars near are hurt and may burn in turn, and the player loses
  60 health on foot, or at the wheel is wasted. What is left is a black wreck nobody can get into, and bullets fly
  over it. PAINT & PRAY repairs a damaged car, with no heat too.
  Where the C64 differs:
  - smoke and fire are the car's own colours, as no sprites are free for them: grey, then black, 4 frames in 16;
    then yellow, orange and red, and white just before the end;
  - health is in hundredths of what the kind of car can take, so smoke and slowness start at the same part of it for
    all, where the design has the same points;
  - in a crash the speed that counts is the player's own, and in a ram how much faster the police car goes;
  - an explosion reaches 28 pixels either way, a square, for all;
  - Big Honk minds no explosion; and there is no sound of one yet (#12).
- Jobs, starting with deliveries and the cult of 6-7.
  - **Written down in the browser game's design: the jobs** (mselin/gta-c64#117, by mselin/gta-c64#158). The
    jobs were only in the browser game's code; the design now has a section for them, describing the game as it
    is, with no rule changes. It says where the five J markers are and how a job starts, the order of the nine
    jobs and the 50 % more each pass round pays, each job's time, pay and text, how each type is done (the
    delivery, the riders, the limo and the chop shop, the wrecks, the cult of 6-7, holding heat), the J, X and P
    markers and the arrow, and what failing does to the pay and the order. Two rules that may surprise: a wreck
    job counts every car that blows up, whoever did it, and a job lost to being wasted or busted has no banner of
    its own. In the design's
    [Jobs](https://github.com/mselin/gta-c64/blob/main/specs/design.md#jobs). The jobs here are #9.
  - **The deliveries** (#9, started; `src/jobs.asm`): five J markers at the design's places (the browser's JOBPTS,
    in tiles), a J flashing purple and yellow, the X red and yellow. Reaching a J starts the next job: the J's go,
    an X is put on a pavement or plaza tile 650 to 1300 pixels away, the panel's row 2 has the job's title and its
    time (m:ss in column 35, red every other half second under 15 seconds), and the message row its words.
    Reaching the X in time pays the job, more each lap, and says JOB DONE with the pay; out of time it is JOB
    BOTCHED; busted or wasted, the job is lost with no message of its own. Then the J's come back with the next
    job (the same one after a failure). With no job the arrow points to the nearest J, white; with one, to the X,
    flashing white and yellow; with heat, at the wheel, to the paint shop as before, cyan with its S. The two
    jobs so far: PIZZA? SURE. (1:10, $1500) and CONSULTING FEE (1:00, $2500).
    Where the C64 differs: the jobs take turns (all nine, below), and a lap is once round them; the X's
    distance is big + small / 2 in tiles (41 to 81, within about 6 %), and it is never put in sight of the paint
    shop, as the P, J and X share one sprite frame whose letter is written in when another is wanted; city hall
    if no tile is found in 255 tries; the markers are at a tile's middle (a J 8 pixels east of the browser's);
    JOB DONE and JOB BOTCHED are messages, not banners (#187); no sounds yet.
  - **SKATE OR DIE, the first rider job** (#9, `src/jobs.asm`): the design's job 2, now between the two
    deliveries, so the order is PIZZA? SURE., SKATE OR DIE, CONSULTING FEE, and a lap is once round the three.
    1:50 to flatten 3 skaters, for $2000 ($1000 more each lap); its words "FLATTEN 3 SKATER DUDES. THE PAVEMENT
    THANKS YOU." A skater counts when the player kills one, run over, shot or stabbed; one killed by the traffic
    or an explosion does not, nor anyone else. While it runs, half the passers-by who come are skaters, not one
    in seven; there is no X and no arrow (with heat, at the wheel, the arrow still points to the paint shop).
    The third pays it, as a delivery's X does. On Sleazeburg128's modern it is SCOOTER SEASON, "FLATTEN 3
    E-SCOOTER BROS. THE PAVEMENT THANKS YOU.", and counts the scooter riders.
    Where the C64 differs: the count is on the panel's row 2, in columns 20-22 (0/3, then 1/3
    and 2/3; the design's are at column 27), not in yellow above where each fell; a rider killed with no rider job running shows nothing (the
    browser game's `+$0 (PUBLIC SERVICE)` is still to come).
  - **EXECUTIVE TRANSPORT, the limo** (#9, `src/jobs.asm`): the design's job 3, the first steal job, after SKATE
    OR DIE, so the order is PIZZA? SURE., SKATE OR DIE, EXECUTIVE TRANSPORT, CONSULTING FEE, and a lap is once
    round the four. 2:40, $4000 ($2000 more each lap); its words "BORROW THE MAYOR'S LIMO. BRING IT TO THE CHOP
    SHOP." When it starts, the limo is parked facing east on a pavement or plaza tile 500 to 1100 pixels away,
    with no driver; the traffic never clears it away, and on Sleazeburg128 it never has the cursed driver
    assistance. A ! flashes over it and the arrow points to it. Getting in is a crime of 10 and says "NICE LIMO.
    NOW THE CHOP SHOP, BEFORE HE NOTICES."; the X then marks the chop shop (1264, 1192). Reaching it at the wheel
    of the limo, the player steps out beside it, the limo is gone, and the job is done; on foot, or in another
    car, the X is nothing. Getting out on the way does not fail the job: the limo stays where it was left. Sunk
    in the water, it is JOB BOTCHED, "THE LIMO IS NOW A SUBMARINE."
    Where the C64 differs: the limo is a car like any other, white, as the C64 has one picture for every car;
    its ! is a marker a tile north of it, flashing yellow and black; the X is reached within 11 pixels, as any
    marker, not 18. Blown up, it is JOB BOTCHED, "THE LIMO IS NOW ABSTRACT ART." (#267).
  - **GOING VIRAL, GNARLY AUDIT and ASSET RELOCATION** (#9, `src/jobs.asm`): the design's jobs 7, 8 and 9, after
    CONSULTING FEE in its order, so a lap is once round the seven. Each pays half as much again each lap, as the
    others do.
    - GOING VIRAL, 2:40, $3500: "A STREAMER WANTS CONTENT: HOLD HEAT 2+ FOR 30 SECONDS." Time with heat 2 or more
      adds up, shown on the panel's row 2 (`12/30S`); below it the count waits. At 30 it is done. No X, no arrow.
    - GNARLY AUDIT, 2:20, $3500: SKATE OR DIE again with 5 skaters. "5 MORE SKATER DUDES. THEY RESPAWN FASTER THAN
      POTHOLES." On Sleazeburg128's modern it is MICROMOBILITY AUDIT, and counts the scooter riders.
    - ASSET RELOCATION, 2:30, $4500: EXECUTIVE TRANSPORT again. "THE MAYOR BOUGHT A NEW LIMO. YOU KNOW WHAT TO DO."

    Where the C64 differs: GOING VIRAL counts whole seconds, each at whose end the heat is 2 or more, not frames.
  - **THE CULT OF 6-7** (#9, `src/jobs.asm`, `src/people.asm`): the design's job 5, between EXECUTIVE TRANSPORT and
    CONSULTING FEE, so a lap is once round the eight. 2:47, $6700; its words "FIND THE NUMEROLOGY CULT. NO ARROW:
    AVENUE 6 CROSSES STREET 7." There is no X and no arrow: the panel's row 2 shows the crossing the player is
    nearest to (`6-7`), and the cult meets in the middle of the block south-east of that one, a car park. Its
    members stand facing in, in purple, and nothing moves them, though they can be knocked down or killed. Within
    44 pixels, on foot or in any car, it is done: "6+7 = 13. +$6700. THE CULT OF 6-7 WELCOMES YOU." When the job
    ends, however it does, they become passers-by, running for the first 1.5 seconds.
    Where the C64 differs: four members, not seven, as there are four people about at most, with the passers-by's
    figure and no robe; they take the places of passers-by out of sight as the player comes near, and one killed
    is replaced once out of sight. With police officers on foot about there are fewer. The 6 and the 7 are on a
    sign in the middle of them, half a second each, not chanted above their heads. The middle is a tile's, 8 pixels
    south-east of the browser's. They run from the player, not from the middle. The words are shorter, as a message
    has 63 characters at most, and so is the pay: any job pays $9999 at most, which the cult would pass on its
    second lap.
  - **PARKING DISPUTE** (#9, `src/damage.asm`, `src/jobs.asm`): the design's job 4, between EXECUTIVE TRANSPORT and THE
    CULT OF 6-7, and the last of the nine. 2:10, $3000: "BLOW UP 3 CARS. THE INSURANCE LOBBY SENDS REGARDS." Every car
    that blows up counts, whoever wrecked it, police cars and cars set off by another included, and the third pays.
    No X, no arrow. At the wheel of a car that blows up the player is wasted, and the job is lost, that car being the
    third or not, as in the browser game.
    Where the C64 differs: the count is on the panel's row 2 (`1/3`), as the skaters' is, not above each wreck.
- Pickups, money, getting arrested, the hospital. Pickups include the knife (a **K**, also dropped now and then
  by someone the player kills), and ammo stops at 99 so the panel always shows two digits.
  - **Pickups on the C64** (started, `src/pickups.asm`): twelve at once rather than the design's 34, the
    owner's choice for the frame time (34 made frames late on the long drive with traffic); each in the middle
    of a pavement, plaza or grass tile, never within 2 tiles of where the player starts (there is no hospital
    or police station yet), in the design's shares; taken within 11 pixels on foot or in the car, back 40 to
    70 seconds later somewhere else. Drawn as multicolour sprites through the multiplexer, bobbing a pixel: a
    12-pixel square in the kind's colour with a black edge and its letter in yellow or black, the shared
    sprite colours (the design's letter colours otherwise: a sprite has three). What each does is the design's;
    ammo only counts until there is a gun. With a knife, fire on foot is a stab, by the design's knife: the
    point 10 pixels ahead, one every 0.28 seconds, killing even someone already down, 6 heat (the arm goes out
    as for a punch: the blade's eight frames want sprite room there is not yet). Someone the player kills,
    run over or stabbed, drops cash 40 % of the time ($10 to $90) or a knife 8 % if the player has none,
    where they fell, for 20 seconds, blinking in the last 4: up to three at once (one more, with none free,
    is not dropped). A stab's reach is inside the pickup reach, so cash from a stab is in the player's
    pocket at once. With ammo, fire on foot is a shot, by the design's gun (`src/gun.asm`): one every 0.22
    seconds, a round less, 1.5 heat, and anyone within 110 runs for 4 seconds. The bullet, a 2 x 2 yellow
    sprite through the multiplexer, starts 5 pixels ahead and flies 4.8 pixels a frame for 0.55 seconds, three
    at most at once; it kills a passer-by within 3 pixels either way (6 heat, and what they drop), and is spent
    on a wall (not water) or on a car within 8 (1 heat). Out of ammo, fire is the knife or fists again. Not yet:
    the gun's frames (the arm goes out as for a punch), sparks, and a shot car's driver losing control.
  - **Never where the player appears.** No pickup lies within 32 pixels of the hospital or the police station,
    where the player starts and comes back. Both sit between two tile middles, 8 pixels from each, and the
    browser game used to let a pickup land there and be taken the moment the player appeared, in about 1 game
    in 27 (mselin/gta-c64#33). See the design's
    [Pickups](https://github.com/mselin/gta-c64/blob/main/specs/design.md#pickups): what there is, how often,
    what each does and what people drop.
  - **As big as the city draws them** (mselin/gta-c64#40). Pickups and the job markers (J, P, X) are drawn at
    the city's scale, not the people's: a pickup is a square 8 city pixels across in its colour, with a black
    edge of 1 and its letter filling it, and a marker is a flashing square of 12 with its letter in a black
    middle of 10. For a while after the browser game drew the city 2×, it drew them their old size on screen,
    half as big beside the streets, and the markers lost their letter. The C64 version has one scale, so
    they are simply that size: about a character each, the edge spilling into the next. A letter in one
    colour on a square of another is two colours in one cell, which hires characters cannot do; how (multicolour
    characters, extended background colour or sprites) is the C64 version's choice.
  - **Banners that fit the screen.** BUSTED, FLATLINED and the job banners put big text across the middle of the
    screen with a line or more under it. **BUSTED and FLATLINED** (done, the owner's choice of how): going down,
    everything stops for 3.2 seconds (160 frames), then the player is back at the police station or the
    hospital. The title, BUSTED in light blue or FLATLINED in red, is in letters twice the font's size, drawn as
    hi-res sprites (four or six, 24 pixels each) into the screen not shown, which is free while nothing
    scrolls; across the screen shown, a band of five rows, blank, with the reason in white in its middle (the
    design's black box would need a character the full character set has no room for, so it is the city's
    background colour). The reasons are the browser game's: BOXED IN. LIKE YOUR CAREER PROSPECTS., PLEASE
    STEP OUT OF THE STOLEN VEHICLE, YOU HAVE THE RIGHT TO REMAIN BROKE (on foot), A PEDESTRIAN. IN THIS
    ECONOMY? (a car), RESISTING ARREST. ALLEGEDLY. (a shot). The weapons, the police and the heat go the moment
    the player goes down; the fine or the bill, and where they are, when the pause ends. Only the title's
    sprites are shown in the pause, and the frame that goes down is late (drawing the title, with interrupts
    off). The job banners are still to come. By the design's
    [Banners](https://github.com/mselin/gta-c64/blob/main/specs/design.md#banners): a title of at most 19
    characters in double-size letters, and the text under it broken into even lines of at most 38 of the 40
    columns. The browser game used to let lines over 40 characters run off both sides (mselin/gta-c64#14). On
    the C64 the screen is 40 columns too, so the same limits hold.
  - **Changed in the browser game** (mselin/gta-c64#76): the police take the player's weapons, the knife and all
    the ammo, only when they are involved. They always do when they bust the player. They do when the player is
    wasted with the police about: a chasing car, a manned patrol car or an officer on foot who is not knocked
    down, within the distances they notice the player at. They do when an officer shoots the player dead, however
    far off. Wasted with no police about, in a crash or a car blowing up, the player keeps both. Before, the
    knife went however the player went down, and the ammo stayed whenever they were wasted. The busted line now
    ends YOUR WEAPONS ARE NOW "EVIDENCE", and when the police took them the hospital's ends THE POLICE KEPT YOUR
    WEAPONS AS "EVIDENCE". See "Wasted or busted" under the design's
    [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police).
- The status panel (done, not yet tried on real hardware), by the design's
  [The status panel](https://github.com/mselin/gta-c64/blob/main/specs/design.md#the-status-panel), in place
  of the demo text (#44). Row 1: money, heat, health, the car while in one, and what fire does, `AMMO12`
  (two digits, as ammo stops at 99) or `KNIFE` or `FIST` in columns 34-39. Row 2: the job. Row 3: messages,
  or the election fund. The browser game's positions between character columns are rounded to whole ones,
  the car's bar is 24 pixels rather than 26, a message scrolls a character every 6 frames rather than 70
  pixels a second, and the part of a bar that is not filled is dark grey only in whole characters, as a
  character has one colour. Nothing changes the money, health or ammo yet (heat, above): what does sets
  `status.changed`, and row 1 is drawn again. The jobs (#9) fill row 2.
- **The jail ending** (#194, done): busted with less than the fine for the heat at the arrest, the game is
  over, BUSTED AND BROKE, as in the browser game (the design's
  [Heat and the police](https://github.com/mselin/gta-c64/blob/main/specs/design.md#heat-and-the-police), "Wasted
  or busted"). Wasted short of the hospital's $500 bill goes as a bust, so it ends the same way. With exactly the
  fine, the player pays it all and plays on. The fine is taken as the player goes down (`police.down_io`), and
  with less than it the money goes to $0 and `police.down_kind` is 2. The screen is text only, in the band
  (`police.BAND`, the top six rows) with no title sprites: `BUSTED AND BROKE`, `NO MONEY. NO BAIL. NO LAWYER.`,
  `THE SYSTEM WORKS. FOR SOMEBODY.` and `FIRE: NEW GAME`. After the pause (`police.downed`) it waits for fire,
  then a new game: $0, full health, no weapons, no heat, in a fresh city (below), started as a game starts
  (below, #225). Where the C64 differs: the behind-bars picture is #11
  (below).
- **The winning end** (#11, done, in text; not yet tried on real hardware): with $25,000 the game is won, from a job's
  pay or any other money, as in the browser game (the design's
  [Jobs](https://github.com/mselin/gta-c64/blob/main/specs/design.md#jobs), "Done"). A job that runs ends with it. The
  screen is the jail ending's (above), with other words: `ELECTION PURCHASED`, `YOU ARE NOW MAYOR OF SLEAZEBURG.`,
  `NOTHING WILL CHANGE. CHEERS.` and `FIRE: NEW GAME`, over the city standing still, with the money on the panel. Then
  fire starts a new game, as after jail. Where the C64 differs: the mayor's office picture is still to come (#11), the
  border stays black, and `FIRE: NEW GAME` does not blink.
- **A fresh city for the new game** (#219, done): after the jail ending, the city is set up again as at the
  start, as the browser game does: no traffic and no one about (they come as ever), no car left, nothing
  dropped, and the pickups placed again in the order start places them (`police.jail_io`, `fresh_city`,
  `pickups.place_all`), and the jobs as at the start (`jobs.reset`: the first job next, the J's back). The room came from the
  packed copy's home and shared code (`docs/NOTES.md`, the fresh city). On Sleazeburg128 the GAGGLE cameras
  are put back up too (#223, `cams.renew`).
- **The new game after jail starts as a game starts** (#225, done): as the browser game's new game is a whole
  new start (`resetGame` then `startGame` in mselin/gta-c64's `js/game.js`), the C64's starts as any game
  starts, at St. Invoice hospital (#228, below), not at the police station. Big Honk goes back to the west bank
  at (808, 840), facing south, as the design's
  [Big Honk](https://github.com/mselin/gta-c64/blob/main/specs/design.md) says. `police.fresh_city` copies the
  start's car and Big Honk from a table. On Sleazeburg128 the last car's driver assistance and alarm go too
  (`assist.afresh`). Busted or wasted in a stolen police car, the new game starts with no heat: the stolen
  police car's heat no longer comes back in the frame that goes down (#230).
- **Every game starts at St. Invoice hospital** (#228, done): as the browser game starts each game, the first
  and each new one (`initWorld` and `startGame` in mselin/gta-c64's `js/game.js`; the design's "the car beside
  the hospital"), the C64's starts on foot outside St. Invoice hospital (304, 232), the window on it, with a light
  blue car standing 40 pixels east of it, facing east, parked as the player leaves one, with none of the
  driver assistance on Sleazeburg128. No pickup is placed by it. `police.fresh_city` sets the car and Big Honk,
  gets the player out as busted does (`police.step_out`) and puts them at the hospital (`put_at`). The game as
  shipped does it for the first game too: the build option `WAKE` (the Makefile sets it) starts the window and
  the car there (`main.asm`'s `START_CX`, `START_CY`) and runs `fresh_city` at the end of the start-up; a
  build without it, as most of the tests', starts the first game in the red car at the start tile (9, 8).
  Where the C64 differs: the first message is YOU WAKE UP OUTSIDE ST. INVOICE HOSPITAL alone, with no fund
  (the message row shows ELECTION FUND on foot once it has gone) and no jobs; the
  browser's whole line does not fit the room or the message buffer. The player faces east, as they get out of
  the car, where the browser's face south.
- Title screen, game-over and victory pictures.
  - **Changed in the browser game** (mselin/gta-c64#58): the title screen shows its text page for 10 seconds,
    then a sunset picture for 8, in turn: the owner's artwork with the SLEAZEBURG 64 logo, made C64-like, 320 ×
    180 in the 16 colours and double-wide pixels. The boot shows the same picture loading, a character row at a
    time while the border flashes, before READY. and RUN. See "The two pages" and "The boot" under the design's
    [Title screen and icon](https://github.com/mselin/gta-c64/blob/main/specs/design.md#title-screen-and-icon).
  - **The title page on the C64** (#11, `src/title-page.asm`): the game as shipped starts on the sunset
    picture, with PRESS FIRE TO COMMIT CRIMES blinking under it twice a second, until fire (held since the
    start, only once it has been let go). The browser game's picture (`assets/title-sunset.png`, a copy) is
    made a multicolour bitmap by `tools/picture.mjs`: 10 lines down a black screen, each 4 x 8 cell keeping
    black and its three most used colours (about 4 % of the pixels take the nearest of those), the text in
    the last character row in the font. It is packed, 8.8K, after the rest of the packed program file, and
    shown before anything is unpacked, from $c000 and $e000, which the game then writes over: it costs no
    memory in play. The owner chose this and a loading picture: `make` also writes a disk image,
    `build/sleazeburg64.d64`, whose first file, the loader (`src/loader.asm`), shows the same picture saying
    LOADING while the KERNAL loads the game, the second file, from the same drive. The web page still runs the
    `.prg` (its open-source ROMs cannot load a second file from a disk), and offers the disk to download. The browser game's text page and its taking turns with the picture are not
    copied: the C64's title page is the picture alone.
  - **Fixed in the browser game** (mselin/gta-c64#70): fire starts the game from the title screen, and fire
    also shoots, so a press still held when play began fired a shot at once, and the player started a bullet
    short. Now the press that starts the game is not a shot; fire shoots once let go of and pressed again.
  - **Changed in the browser game: the boot's pause** (mselin/gta-c64#78). Once the loading picture has all
    arrived, it stays 5 seconds before READY. and RUN and the title screen. See "The boot" under the design's
    [Title screen and icon](https://github.com/mselin/gta-c64/blob/main/specs/design.md#title-screen-and-icon).
  - **Changed in the browser game: a new picture** (mselin/gta-c64#105). The owner's new artwork: the car in it
    is now a purple supercar, which suits both difficulties. `assets/title-sunset.png` there is the new picture.
  - **Changed in the browser game: the difficulty** (mselin/gta-c64#85). The browser game's title screen has a
    setting, CLASSIC or MODERN. This entry was removed by #123, because the C64 version is the classic game
    only. The C64 version had a difficulty byte and a DIFFICULTY line on the title page that D turned (#118,
    #119). #123 took them out, and the title page is the picture alone again, as it was before #119.

## Milestone 4: sound and polish

- **Sizes: bigger cars, smaller people** (#126, the owner's request, 28 November 2026). People and riders
  looked as big as the cars. The cars' pictures grow from 19 by 10 to 20 by 11, the design's sedan and the
  most a sprite holds turned any of the 16 ways (22 by 12 does not fit). Everyone on foot or riding is drawn
  1/1.2 of the size (`FIGURE`, `tools/assets.mjs`), with a slightly longer half stride so every pose still
  differs; how big a target they are stays the design's. The body numbers follow the car (`people.asm`
  BODY_LONG, BODY_SHORT, PUSH_LONG, PUSH_OUT). Every car keeps the one picture: the design's sizes per model
  (van 22 by 12, limousine 28 by 11) do not fit a sprite.
- **Lit police cars** (#126, the owner's choice of 28 November 2026). The design's **Lights** (mselin/gta-c64#122):
  a police car chasing while there is heat, and from heat 3 every police car with an officer at the wheel
  (patrols too), is lit; never a wreck, one in the water, or the player's.
  A lit car stays white and shows the light bar over it (#171, 30 November 2026): a strip across the roof,
  turning with the car, light red (10) or light blue (14), swapping every 8 frames. A hires sprite has one
  colour, so the bar is a second sprite at the car's place, listed right after it (`police.lit_hit`), with a
  frame of the bar alone. The bar is the same for way k and k + 8 and mirrored top to bottom, so the program
  keeps one 37-byte table (`bar.bin`, `tools/assets.mjs`) and makes a way's bar frame from it
  (`police.lit_make`) into one of three sprites in bank 0 (`$0800`, where the BASIC line was, and `$0f80`,
  `$0fc0`): at most one a frame, only in a frame with time to spare, never one the frame on the screen shows.
  Till its frame is made (a frame or two) a lit car shows without its bar. Which sprite is in front: a lower
  hardware sprite is, so `sprites.plan` hands out sprites 7 down to 1 (it handed out 1 up to 7), and of two
  things at the same y the one listed later is in front. Where the count goes round (the earlier one on
  sprite 1, the later on 7), a thing whose colour has bit 6 set (`$40`, which the video chip does not read)
  swaps frame and colour with the one before it (`sprites.wrap`). The helicopter uses it too: its body is
  listed first and its rotor after, with `$40`. Where the C64 differs: the design's bar is red on one side
  and blue on the other, swapping; here the whole bar is one colour at a time. It is 3 pixels thick, not 2
  (the car's middle is a pixel, not between two). Each car has the
  design's switch (mselin/gta-c64#130), `police.lit_on`, worked out by `police.lit_switch` in every frame with
  heat: on for a chasing car, and from heat 3 for a patrol with its officer; it stays on once the officer is
  out (the car is then `traffic.wreck` 2, an empty police car, not a wreck: 1); off for a wreck or a flooded
  car, and, with the heat below 3, once the player is further than 150 pixels (NOTICE) from a car that is no
  longer switched on by the rule. At heat 0 `lit_shade` clears every switch as it unhooks itself. A lit car
  within NOTICE makes the siren wail, though only the police close flash the border. At the wheel of a police
  car the switch is the player's (`police.mine_on`, taken from the car's `lit_on` on getting in): the design's
  horn button is **Space** on the C64 (the joystick's one button is getting in and out and the handbrake), read
  once a frame only in a police car, at any heat, with the design's two messages; switched on, the siren wails
  even at heat 0. Getting out leaves the car an empty police car (wreck 2) with the player's switch, off at
  heat 0. Where the C64 differs: the player's own car shows no light bar (it is sprite 0, not a traffic car),
  only the siren and its messages. `police.lit_shade` works the colours out only in frames
  with heat (`police.make_lit` hooks it into `traffic.show`), so frames with no heat cost nothing more.
- **Carjacking a police car raises the heat to 2** (#8, the browser game's mselin/gta-c64#126). Taking a police
  car from its officer (or a patrol's) is 16 heat, and with heat below 2 it is as many points as reach level 2,
  so the heat goes straight up to 2 with the one announcement (`police.jack_heat`, called from `foot.take_io`).
  With heat 2 or more it only adds the 16. An empty police car taken is still no crime.
- **Officer down** (#8, the browser game's mselin/gta-c64#132 and mselin/gta-c64#133). A police officer killed by
  the player (shot, run over or stabbed) is the 28 heat (`people.crime`), then `police.officer_down` looks for
  someone who saw it: an officer on foot who is not down within 120 pixels either way (`FOOT_NOTICE`), or a
  police car with an officer at the wheel (on, chasing or on patrol, not a wreck, not going down) within 150
  (`NOTICE`). Seen, the heat goes up to at least 3, every such car chases (as a patrol car joining the chase
  does), and the panel says `RADIO: OFFICER DOWN. ALL UNITS, ALL OF THEM.` (scrolling: it is 44 characters).
  Unseen, it is the 28 and no more. Where the C64 differs: no banner (no sprites or room to spare for one), and
  no district in the message, the C64 city having no districts to name.
- **Flatlined without the hospital's bill is a bust** (#141, the browser game's mselin/gta-c64#118 and
  mselin/gta-c64#120). Wasted with less than $500 (`police.cant_pay`), the police take the weapons as they go
  down (`down_io`), and coming back (`back_io`) the player has full health and goes as busted (`busted_io`): the
  fine by the heat (#190, taken going down), out of the car if in one, at the police station. The banner still says FLATLINED. Where the
  C64 differs: the panel says only the forfeiture line, `BUSTED. YOUR WEAPONS ARE NOW EVIDENCE` (no room for
  the design's `CAN'T PAY ST. INVOICE? THE POLICE CAN.` before it). With less than the fine, the jail ending
  (#194), the banner then being the jail's.
- **Backup** (#139, the browser game's mselin/gta-c64#138 and mselin/gta-c64#139). An officer on foot chasing
  the player (`police.on_foot`, so not down, heat above 0, within `FOOT_NOTICE`) calls `police.backup`: if
  `police.backup_wait` is 0 it sends up to `BACKUP_CARS` (2) police cars on patrol with their officer (not
  chasing, not a wreck, not going down) to chase, as a patrol joining the chase does, says
  `RADIO: FOOT PURSUIT. REQUESTING BACKUP.`, and sets the wait to `RADIO_WAIT` (750 frames, 15 seconds at 50).
  With no car to send it says nothing and does not wait. Where the C64 differs: no district in the message; the
  cars sent are the first two idle patrols in slot order (highest slot first), not the two nearest the officer:
  there are at most five traffic cars, a patrol is 7 % of them, and there was no room for the distances; and
  the wait counts down only in frames with heat (`police.backup_tick`, from `lit_switch`), the call needing heat
  anyway. The flooding half has nothing to do here: only the player's car floods (below).
- **Backup is heard coming** (#178, the browser game's mselin/gta-c64#140 and mselin/gta-c64#141). A car a radio
  call sends (`police.respond`, from `backup` and from `officer_down`), one on patrol and not yet
  chasing, has its switch on at once and marked as answering the call: `police.lit_on` is $81, bit 7 the mark.
  `lit_switch` hears a marked car from twice `NOTICE` (`hear`: the difference halved before `within`), so its
  siren sounds from 300 pixels; only the police within `NOTICE` flash the border, as before. Switching on keeps
  the mark (`lit_set` ORs the 1 in); everything that turns a switch off writes 0 and so clears it too: with no
  heat (`lit_shade`'s `unhook`), flooded or a wreck, a new car, and the player taking the car (`take_cop` keeps
  only bit 0 for the player's own switch, so the car they leave is not marked). Where the C64 differs: the
  halving rounds down, so the reach is 300 pixels one way and 301 the other; and with no heat the switches go off
  the first time a car is shown, as the lights always have, so a marked car out of view while the heat goes and
  comes back before any car is shown keeps its mark (no room for clearing them in every frame with no heat).
- **Ramming** (#143, the design's crime table). The player's car hitting a traffic car at `RAM` (205/256 pixels a
  frame, the design's 40 a second) or faster is 9 heat for a police car with an officer in it, 2 for a car with a
  driver, 0.5 for one with none (`traffic.hit`). Where the C64 differs: the speed is the
  player's own on the axis of the hit, not the closing speed, traffic here never driving into the player; and
  the design's exception for a police car that rammed the player came with the police's ramming (#149, above).
- **A shot that hits a police car is 5 heat** (#145, the design's crime table): any car in `police.cop`, empty or
  a wreck too, as the browser game has it; any other car 1 (`gun.car_hit`).
- **Patrol cars are 7 % of traffic** (#147, the design's
  [Cars](https://github.com/mselin/gta-c64/blob/main/specs/design.md#cars), by mselin/gta-c64#116): with no heat
  a new traffic car is on patrol when a fourth random byte is below 18 (`police.ON_PATROL`), 7.03 %; it was one
  in eight. The design's other answers from mselin/gta-c64#116 hold here already: officers walk at 47 px/s
  (`people.COP_PACE`) and arrest a player on foot within 7 pixels (`police.ARREST`), at scale 1.
- **Drivers leave a flooding car** (#8, the browser game's mselin/gta-c64#128): nothing to do yet. Here only the
  player's car wades and floods (`water.asm`). Traffic keeps to its lanes, does not collide with other traffic,
  and is pushed only as a wreck, with nobody in it, which stops short of the water (`traffic.slide`). So a car with a
  driver never reaches the water, and the player's is the only car that floods. Passers-by do not swim either. If
  traffic with a driver is ever pushed or wades, the driver gets out into the water and swims for land: an officer from a police car, and a
  passer-by from any other.
- **The police car's own picture** (#171, the owner, 29 November 2026: "police cars didn't look like police
  cars yet, and sirens weren't blaring, nor red/blue lights blinking"): done. A check of a chase in VICE found
  the lights and the siren working, but a lit car gave up the white that marks the police for two of the
  civilian colours, so the cars that chase looked like traffic. Now a lit car stays white with its light bar
  over it ("Lit police cars", above). The siren sounds with the police within 150 pixels (NOTICE), or 300 for
  a car answering a radio call (#178, "Backup is heard coming", above).
- Sound effects, and two original tunes (#12, #172): the title page's, which plays on the sunset picture before
  anything is unpacked, and the car radio's, in a car. That is all the music the C64 version has, by the owner's
  decision (29 November 2026); the radio of several tunes is Sleazeburg128's (#176). The tunes and the effects
  share the SID's three voices: the siren has voice 1, the helicopter voice 2 and Big Honk voice 3.
  - **The title page's tune**: done. SUNSET DRIVE (`music/sunset.txt`), original, plays from the picture
    until fire, and its title and copyright are in the picture's top row. Our own tunes are text files in
    `music/`, committed like the code (GPL-2.0-or-later): `tools/tune.mjs` compiles one into the tables of
    our player (`src/player.asm`, 0.5 KB, and 0.4 KB for SUNSET DRIVE's tables: a step of SPEED frames, patterns with
    transpositions, instruments with a wave table and a pulse sweep, a hard restart before each note), and
    has a model of the player that `tests/e2e/player.test.mjs` holds it to, every frame, through the tune and
    once round its loop.
  - **The car radio's tune**: done. NEON MILE (`music/neon-mile.txt`), original, a 23 s round, plays while
    the player is in a car; on foot it stops where it is and lets its voices go, and in a car again it goes on.
    Its own small player (`src/radio.asm`, with `tools/radio.mjs` compiling the tune and a model of it that
    `tests/e2e/radio.test.mjs` holds it to every frame, and `radio-game.test.mjs` in the game): no filter, no
    pulse sweep, every voice's pulse width the siren's. Its code is in the city's characters 120-183 (the tile
    characters are now keyed by their pixels only, 54 of them), the tune and its variables in the page at $4400
    (the characters' colours, never read in play). It plays at the end of the main loop, in the time a frame has
    left, and holds a frame when that ends in the 25 lines before the bottom interrupt (225-249), too near it
    for the 1,400 cycles a frame of it may take: about a third of the frames at heat 5 flat out (#198; holding
    by the tick is #232). A voice the siren, the helicopter or Big Honk has is theirs: the radio puts back only
    what that sound set up, and its note there is silent till its next. In a car with no message, the panel's
    last row says `RADIO SID FM: NEON MILE` in light blue (it fits: no scrolling).
  - **Changed in the browser game: the radio's tunes come with the game** (mselin/gta-c64#154, by
    mselin/gta-c64#155). The browser game's radio streams HVSC tunes. Since 11 December 2026, HVSC's c64.org
    addresses have answered with another site's certificate, so browsers refused them and the radio went silent.
    The game now carries copies of its stations' tunes and plays those when HVSC cannot be reached. See "Only in
    the browser and desktop versions" in the browser game's
    [design document](https://github.com/mselin/gta-c64/blob/main/specs/design.md). The C64 version's two tunes
    are its own and need nothing from HVSC; this is for Sleazeburg128's radio of several tunes (#176) to know (#241).
    Checked here (#241, closed 17 December 2026): no build, test or page that CI runs or publishes reaches HVSC.
    Only the music test builds (`make music`, `make test-music`) fetch from it, and they and the credits'
    links now use www.hvsc.de, as the browser game does (`docs/NOTES.md`, The two SID tunes).
- Loading from disk for anything that does not fit in memory at once.
- NTSC support, if wanted.

## Alongside

- **Play it in a browser.** Run the `.prg` on a web page with a WebAssembly build of the VICE emulator, so the
  C64 version can be tried without hardware. Needs a look at which builds exist, how they are licensed and what
  they do about system ROMs. Once the emulator runs on our own page, that page should check the browser first,
  as the browser game does on its loading screen (its `js/compat.js`, described under "Only in the browser and
  desktop versions" in the design). It should say plainly when the emulator cannot run, and note what will not
  work, such as no sound or, on a phone, no full screen. For now the page links to VirtualC64 Web, which runs
  on its own site.
  - **Tested in every engine.** The page's tests should run in Chromium, Firefox and WebKit (Safari's engine, and
    that of every browser on an iPhone), as the browser game's do (mselin/gta-c64#35). Its
    `tests/e2e/helpers.cjs` picks the engine from `SLEAZEBURG_BROWSER`. What that turned up, which applies
    here too:
    - Run them on macOS. It is the nearest CI has to Safari, and it has a sound device; on a Linux runner,
      Firefox's sound never starts.
    - Wait on the emulator's own clock, not on seconds. Headless browsers draw without a graphics card and run
      slow, so "hold the stick for half a second" is not the same distance everywhere.
    - WebKit's phone mode cannot go full screen, like an iPhone, and Firefox has no phone mode at all.
    - Real phones need a device cloud on top.
    - Later, in the browser game: tests that waited a fixed time for something to happen failed on slow
      runners, and now wait until it has (mselin/gta-c64#60). The handbrake test, driving down a street while
      random traffic appeared, failed now and then until it kept the street clear while it ran
      (mselin/gta-c64#64).
    - And again (mselin/gta-c64#134, by mselin/gta-c64#135): two tests flaked in WebKit because a frame
      counts at most 0.05 s of game time, so on a slow runner the game's clock runs behind the wall clock. One
      gave the view a fixed 1.5 s to settle and now waits until it has stopped moving; the other allowed 8 s
      for a 3.2 s pause in game time and now cuts that pause short, as it is not what it tests.
  - **An on-screen joystick of its own.** Once the emulator runs on our own page, phones need a joystick and a
    fire button on it. These parts of the browser game's touch spec apply as they stand:
    - targets at least 44 CSS pixels (FR-11);
    - full screen where the phone allows it (FR-13);
    - nothing over the game area on a phone held sideways (FR-15);
    - the turn-your-phone notice when held upright (FR-17).

    Steering by finger does not carry over: the game reads a joystick, and the page only stands in for one.
  - **Publishing it.** The play page goes up from the `pages` job in `.github/workflows/build.yml`, which gives
    the deploy three tries, as the browser game's does. When GitHub Pages fails all three, as in GitHub's outage
    of 25 November 2026, the deploy step says to re-run it later. A re-run used to upload the page a second time
    under the same name and then stop: "Multiple artifacts named github-pages were unexpectedly found"
    (mselin/gta-c64#44, fixed in mselin/gta-c64#45). The upload is now named after the run's attempt, here as in the browser game, so
    re-running the failed job works. Running the workflow afresh on main (Actions, Build and test, Run
    workflow) works too.
  - **The browser game's icon is now the goose** (mselin/gta-c64#62): Big Honk in sunglasses and a gold chain on
    a sunset, in a circle, in the artwork's own colours, in place of the S. The play page's `site/index.html`
    names icons of its own, copies of the old S. See "Icon" under the design's
    [Title screen and icon](https://github.com/mselin/gta-c64/blob/main/specs/design.md#title-screen-and-icon).
  - **The title page on the C64** (#11, `src/title-page.asm`): the game as shipped starts on the sunset
    picture, with PRESS FIRE TO COMMIT CRIMES blinking under it twice a second, until fire (held since the
    start, only once it has been let go). The browser game's picture (`assets/title-sunset.png`, a copy) is
    made a multicolour bitmap by `tools/picture.mjs`: 10 lines down a black screen, each 4 x 8 cell keeping
    black and its three most used colours (about 4 % of the pixels take the nearest of those), the text in
    the last character row in the font. It is packed, 8.8K, after the rest of the packed program file, and
    shown before anything is unpacked, from $c000 and $e000, which the game then writes over: it costs no
    memory in play. The owner chose this and a loading picture: `make` also writes a disk image,
    `build/sleazeburg64.d64`, whose first file, the loader (`src/loader.asm`), shows the same picture saying
    LOADING while the KERNAL loads the game, the second file, from the same drive. The web page still runs the
    `.prg` (its open-source ROMs cannot load a second file from a disk), and offers the disk to download. The browser game's text page and its taking turns with the picture are not
    copied: the C64's title page is the picture alone.

## Sleazeburg128: the Commodore 128 version

The owner, 29 November 2026 (#173): a Commodore 128 version, called Sleazeburg128, with both of the browser game's
difficulties, classic and modern, and a radio of several tunes. The C64 version stays classic only, with two
tunes. It lives in this repository and is built from the same source with `-D C128=1`: a separate tree would
copy the whole game, and every later fix to classic would be made twice. Its page is
`https://mselin.github.io/Sleazeburg64/c128/`. If the owner makes a mselin/Sleazeburg128 repository, it can move.

- **A first build that boots in C128 mode** (#174). Done in its first form (30 November 2026): `make c128`
  builds the classic game, started from a BASIC 7 line at `$1c01`; a test runs it in VICE's x128 (title
  picture, C128 mode kept, 100 frames of driving held to the C64's models); its page is published at `c128/`,
  linked from the play page and from the owner's profile and mselin.github.io. How it is
  built and tested: `docs/NOTES.md`, "Sleazeburg128". Not yet tried on a real C128, nor loaded from a disk in a
  1571 other than in VICE. What the research in x128 found:
  - **Memory.** The game keeps the C64's layout in RAM bank 0, with `$ff00 = $3e` (RAM, I/O in) where the C64
    has `$35`, and `$3f` for `$34`. `$ff00`-`$ff04` are the MMU in every configuration, so the code at the top
    ends by `$feff`. In C128 mode `$01` picks the colour memory bank and the character ROM, not ROMs: written
    `$34` once at start.
  - **What the C128 gives.** RAM bank 1, 64K more, for the new code and the tunes. 2 MHz in the border, from the
    last drawn line to the first bad line, is about 5,800 more cycles a frame. A second bank of colour memory
    means colour memory can be double-buffered like the screens.
  - **Tests.** The e2e harness drives x128 with a few changes. It needs Commodore's C128 ROMs, which are never
    committed. A joystick in control port 1 at start makes x128 boot C64 mode, so it is set after boot. The
    display offsets differ. x128 is not x64sc's cycle-exact VIC-II, so the frame-time tests stay on the C64 build.
- **Play in the browser** (#200). Done (1 December 2026), not yet tried in a browser: the page's
  "Play in your browser" (`site/c128/play.html`) runs the disk in EmulatorJS 4.2.3 with VICE's C128, loaded from
  EmulatorJS's own site (cdn.emulatorjs.org), pinned to that release. The owner's choice (1 December 2026), as the
  core carries Commodore's C128 ROMs: this repository and its pages never serve them. `docs/BROWSER.md`,
  "Sleazeburg128".
- **Its own logo** (#181). Done (30 November 2026): the title picture's plaque says SLEAZEBURG 128 where
  Sleazeburg 64's says 64. `tools/logo128.mjs` draws 1, 2 and 8 on the browser game's picture as the C128's
  picture is made, painted as the 64 is (yellow, through orange to light red, then purple, a dark blue shadow
  under each underside), and takes columns from the middles of the stripes either side to make room. Sleazeburg
  64's picture is unchanged. If the browser game's picture changes, the plaque must still be where
  `tools/logo128.mjs` expects it (x 38-108, y 123-152 of the picture).
- **The modern difficulty** (#175). Done (2 December 2026), in VICE's x128 only: the title page's DIFFICULTY
  line with its D key (classic where a visit starts), and on modern the design's scooter riders, cursed driver
  assistance (anti-theft, lane assist and emergency braking, with their status lines), car alarms with their
  hazard lights, and the 17 GAGGLE cameras (sight, reports, reckless driving, the heat held while one watches,
  tampering, the alarm, down and back up). It runs in RAM bank 1, carried packed, and the main loop goes on at
  2 MHz in the border (#207). The C64 build has none of it, and its program file is unchanged. How it is built,
  and where it differs from the browser game: `docs/NOTES.md`, "Sleazeburg128's modern difficulty".
  Still to check: by ear (#212), by eye (#215, #218), and all of it on a real C128.
- **The radio** (#176). Done in its first form (1 December 2026), in VICE's x128 only.
  - **What it does**: several tunes to tune between in a car, as the browser game's stations, with the
    panel's `RADIO` line. The keys are the browser game's: R the next station, N the next tune, M music off
    and on.
  - **The stations**, in `music/stations.txt`:
    - SID FM: NEON MILE and HARBOUR LIGHTS;
    - HONK GOLD: BACKHANDER BOOGIE;
    - KICKBACK FM: ELECTION NIGHT.

    All four tunes are our own, credited in `music/README.md`. None comes from HVSC.
  - **Where it runs**: the tunes and their player are in RAM bank 1 (`src/bank1.asm`). They are called from
    the bottom interrupt at 2 MHz, through a short bridge in bank 0 (`src/dial.asm`). They use no zero page.
  - **Sharing the SID**: the radio gives way to the siren (voice 1), the helicopter (2) and Big Honk (3).
  - **Tests**: `tools/radio.mjs` models it, and `tests/e2e/radio128.test.mjs` holds it to the model every frame.
    How it is built: `docs/NOTES.md`, "Sleazeburg128's radio".
  - **Not yet tried on a real C128.**

## What will not carry over from the browser game

- **The modern difficulty on the C64** (the owner's decision, 2026-11-28, again 29 November 2026; the removal
  is #123). The C64 version is the classic game only; modern is Sleazeburg128's (#175, above). Everything the
  browser game keeps for MODERN stays out of the C64 version:
  - the difficulty setting itself, and the title page's DIFFICULTY line with its D key;
  - cursed driver assistance: lane assist, emergency braking and anti-theft, and their status lines;
  - car alarms, and their status lines;
  - the GAGGLE cameras;
  - scooter riders: the riders on the pavements are skaters, always.

  Done (#123): what had been built for modern came out again. That was the difficulty byte and its title
  line with the D key, the scooter riders' frames and their swap, and the driver assistance (anti-theft and lane
  assist) with its bits in `traffic.assist` and `car.assist`. The entries above for the difficulty and for
  cursed driver assistance say that #123 removed them. Changes the browser game makes later on modern only
  need no note here; changes to classic, or to both, still do.

- **The touch controls.** The browser game is played on a phone by holding a finger on the screen: you walk, or
  drive, towards it. Buttons fire, get in and out, and work the handbrake (`specs/touch-controls.md` there). A
  C64 is played with a joystick in port 2. On a phone, the play page opens VirtualC64 Web with its own on-screen
  joystick (`#touch=true`).

- **Choosing the scale.** The browser game draws the city 2 screen pixels to a city pixel by default, so that a
  person is nearer their real size beside a car, and lets the player switch between 1×, 2× and 3× (the design's
  [The scale](https://github.com/mselin/gta-c64/blob/main/specs/design.md#the-scale)). The C64 version has one
  scale, its own choice. At 2, cars would be expanded sprites and tiles 4 × 4 characters, but top speeds would
  halve at the same scroll rate. At 1, people stay as big as cars.

- **The browser check.** The browser game checks the browser on its loading screen and says what is missing.
  A real C64 has no browser to check. The nearest thing here is the title screen's note on an NTSC machine
  (`src/title.asm`), which says the game is written for PAL; NTSC support is in milestone 4.

- **The radio.** The browser game streams tunes from the High Voltage SID Collection. On a real machine each
  tune brings its own player code at a fixed address, takes all three voices, and would have to be shipped on
  the disk, which is redistribution. The C64 version gets its own music instead: a title page tune and a car
  radio tune (#172). Sleazeburg128's radio has several tunes of its own (#176). HVSC tunes can be tried
  in private test builds (`make music`, see `music/README.md`), which is also how the music code gets written
  before there is an original tune.
- **Skid marks and other decals.** The browser game paints them onto the map. Character mode has nowhere cheap
  to put them.
- **Crowds.** The browser game simulates about fifty cars. Here it will be a handful.
