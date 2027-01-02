# Handover: Sleazeburg 64 (browser game and Commodore 64 port)

A briefing for whoever picks this project up next, person or assistant. Written by the repository owner
(GitHub user `mselin`) in the first person. Read it fully before acting.

## The two games

**1. Browser game (finished, live, in maintenance)**

- Repo: `mselin/gta-c64` (until 20 November 2026 the `gta-c64/` folder of `mselin/mselin.github.io`, the
  homepage's repository; it moved with its history). Live at https://mselin.github.io/gta-c64/, published by
  its own CI.
- A top-down crime satire styled as a C64 game. Original game, not a recreation of any existing one: keep it
  that way.
- Plain ES modules under `js/`, no build step, published with GitHub Pages after CI passes on `main`.
- Radio streams SID tunes from HVSC (https://www.hvsc.de since 11 December 2026, when the c64.org addresses
  showed browsers another site's certificate), played by USBSID-Player (WebAssembly, GPL-2.0-or-later, vendored
  in `usbsid-player/`), and plays its own copies of the tunes when HVSC cannot be reached (mselin/gta-c64#155).
  Playlist in `radio/stations.json`.
- Tests: `npm install && npm test` (66 unit tests including a headless soak test, 25 Playwright
  browser tests). A CI workflow runs them on pull requests.
- Licence GPL-2.0-or-later. Its `README.md` describes the layout, and `specs/design.md` the game's rules and look.

**2. Commodore 64 port (just started, the active work)**

- Repo: `mselin/Sleazeburg64` (this one). 6502 assembly in 64tass syntax.
- State: milestone 2 under way: traffic, the player on foot, Big Honk. The city in multicolour characters,
  scrolled smoothly to follow a car driven with a joystick in port 2, with the browser game's handling and
  collisions with buildings and trees. Up to six traffic cars follow the lanes and stop for what is in front
  of them, shown with a sprite multiplexer; the player's car bounces off them, and wrecks and knocks away one it hits hard.
  The player can get out, walk and swim, and get into any car, a passing one included. A raster split keeps
  the panel still on black. Big Honk, the goose crime boss from the new logos, wanders The Moat as a
  multicolour sprite, and a car that runs into him only makes him flap and run off. There are no other
  people and no sound yet. None of it has been tried on real hardware.
- The city comes from the same generator as the browser game (`tools/city.mjs`, checksum-checked).
- `make` builds `build/sleazeburg64.prg`; `make test` runs asset tests and a headless VICE run that saves
  screenshots. `make music` and `make test-music` do the same for the music test builds.
- CI (`.github/workflows/build.yml`) runs `make test` on every pull request and every push to `main`, and on
  `main` then publishes the tested `.prg` and `site/index.html` with GitHub Pages (the repository's Pages
  source is "GitHub Actions"). That `pages` job is the only thing that deploys the site: don't add another
  Pages workflow, such as GitHub's suggested Jekyll one, because two deploys race and the other lacks the
  built `.prg`. Its deploy step gets three tries, with a wait between them: GitHub's deploy action sometimes
  cannot find the page it was handed a moment before, and finds it a little later (seen on 21 November 2026
  in both repositories). The workflow's actions are pinned to release commits, kept up to date by Dependabot,
  the same way as in the browser game's repository. Branch protection should require the one check "All checks
  passed", so jobs can be added or renamed without changing the repository settings.
- `.github/workflows/ci-rerun.yml` re-runs the failed jobs of a "Build and test" run, at most twice, when a job
  was cancelled without ever getting a runner ("not acquired by Runner", no steps run) and nothing failed by
  itself, and only while that run is the newest for its branch. The same workflow guards the browser game's CI,
  where macOS jobs ran into this. Renaming "Build and test" means changing `workflows:` there too.
- `make test` also runs end-to-end tests (`tests/e2e/`) that drive the program in VICE through its binary
  monitor: joystick in, memory out, one frame at a time. Add to them with every feature.
- Read `README.md` and `docs/ROADMAP.md` first. The issues cover the roadmap.
- Memory: see the table in the README. ROMs are banked out; the program does not call the KERNAL. Three
  raster interrupts a frame (lines 213, 221 and 250); `src/irq.asm` explains the split.
- Build options: `VIEWER=1` has no car and no traffic and lets the stick move the view, as in 1b (the
  scrolling tests use it); `CARS` sets how many traffic cars (6); `SPAWN=0` stops traffic appearing by
  itself, for tests that place their own; `HONK=0` leaves Big Honk out (the car tests use it); `WAKE=1` starts
  the first game on foot outside St. Invoice hospital, as the shipped builds do (#228).
- Frame budget: with traffic, the tests' drives are done at worst 235 raster lines after the bottom
  interrupt with the car flat out, 266 with a tune too, of 312; the tests fail if any frame is late in
  their drives. A frame that moves the screen a character and the one after it, which works out colour
  memory, are the busy ones. Anything new that runs every frame has to fit in what is left, or move work out
  of those frames: traffic only moves its cars in a colour memory frame, and Big Honk stands still in a frame
  that moves the screen. Five cars and four passers-by is what fits (six cars before the passers-by).
  - Measured on the traffic tests' long random drive (2026-11-21, with the player on foot's code in): a frame
    that moves the screen is done at worst 306 lines after the bottom interrupt, a colour memory frame 290,
    and any other frame under 180. The late-frame checks catch it when something new does not fit.
  - Where the busiest frame's time goes: moving the screen about 145 lines, the car up to 100 on a rough
    drive (35 flat out in a straight line), the traffic 15 and then up to 25 more for deciding, looking ahead
    and new cars, the sprites 10. In the car's 100, steering takes up to 28 when the car's picture turns a
    step, which is when it looks whether the turn would put it into a wall. Those are the places to look for
    time.
  - Steering held to the grip (`car.hold_turn`) costs about 85-130 cycles a turning frame, and nothing at full
    grip below 52 sixteenths of a pixel a frame, where it cannot hold.
  - What made room for the passers-by (21 November 2026): one traffic car fewer (the owner's choice); the 3 by 3
    tiles round the car's middle surveyed once a tile and kept (`car.survey`), so the car's wall test and the
    water's look are next to free on open streets away from water; in a frame of colour memory a turn that would
    turn the car's picture a step waits a frame (it is when that turn has to be looked at); the status panel
    writes a new colour a frame after the new text; and the passers-by move only in a frame that neither moves
    the screen nor works out colour memory. With them, the long drive with traffic has its busiest frame ready
    310 lines after the bottom interrupt, of 312: the busiest frames still have almost no time left.
  - The speed-up pass (22 November 2026), all of it exact (the models did not change): the car's sine, cosine
    and multiplication tables are set only when its direction changes; update uses again the forward speed
    steer worked out when the turn leaves the direction as it was; the drag's and grip's shifts take two or
    three steps; nothing is multiplied by 0; and `car.lead` looks at a point's tiles only if its edge leaves
    its tile in the move (where it is in the tile, plus the move, says so). And the screen copy is made partly
    ahead (`video.ahead`): after `frame.publish`, a frame with time left guesses whether the next pass will
    cross a character, and which way, from where the car's speed (a little more, and either way when it is
    slow) takes the window, and copies as many columns of that as the raster says there is time for (6 lines
    a column is allowed 8, done by line 228) onto the screen not shown, carrying on over frames; the pass that
    crosses does only the rest (`pre_way`, `pre_next`), or the whole copy if it crosses some other way. The
    copy routines stop at a column given each run (`cpx`) for that, 2 bytes and 2 cycles a column more. A
    wrong guess costs only time a frame had spare. On the long drive with traffic (without jaywalking), the
    pass that was 25 lines late is in time, and the busiest frame is ready 299 lines after the bottom
    interrupt (13 to spare): a colour memory frame with the car moving by walls. Where a frame's time goes in
    the visible part of the screen, a cycle of work takes about 1.5 cycles, with the video chip's bad lines,
    the sprites' fetches and the multiplexer's interrupts.
  - The passers-by (25 November 2026): each walks every other frame (half of them a frame, by turns), two
    frames' worth at a time, and knows whether they are on a road from their last step, as a walk with the
    car test came to about 25 lines each. With four of them, jaywalking and cars solid for them, the long
    drive with traffic has no late frame and its busiest is ready 293 lines after the bottom interrupt.
  - The long drive with traffic's frame 355 (a colour memory frame in which the passers-by walk) was the
    busiest measured on 28 November 2026: ready 311 lines after the bottom interrupt, 17 cycles before the
    next. That frame is the place to look first when the next thing that runs every frame makes a frame late.
    The way to find it is to time each routine of the main loop in that pass (run to each in turn and read the
    raster), on main and on the branch.
  - Heat 5 at the wheel with the paint shop's arrow, flat out (#196, 1 December 2026): 17 frames of 600 were
    late, all while the car speeds up, none flat out after. The frames there go by twos: one moves the screen
    (its copy runs to about line 249), the next works out colour memory and is done about 219-249; together
    about 600 of 608 lines. A colour memory frame that ends at 249 lets the radio play after the bottom
    interrupt, the frame after it starts 18 lines late, and the colour memory frame after that is late. Three
    exact savings put it right (0 late in 600, the radio holding in 190 frames where main held in 188):
    - the two screens' swap (`video.swap_pair`) patches its `adc`/`sbc #3` with the carry, about 930 cycles;
    - the helicopter (`heli.lit`) asks whether it is in view once, for its body, and lists the rotor (and the
      ring at heat 5) from that;
    - `car.survey` reads a new tile's 3 by 3 from one pointer (since the third size pass, one for each row) and marks
      each one's kind in `kinds` (on `car.qx` to `car.t16`, which no caller of it keeps anything in across it):
      about 450 cycles where it was about 580, and a new tile comes every 4 frames flat out east.
    The police test holds every frame of that drive to time again. The margin is small (the busiest colour
    memory frame publishes at line 245, late at 249): the next thing that runs every frame at the wheel has to
    bring its own time. The radio holds in about a third of the frames flat out ("When it plays", below).
  - Flat out in circles at heat 5 (#233, 4 December 2026) frames are late. The worst drive found, from (600,24)
    heading east, the stick up and right: 70 of 400 on main. The colour memory pass reaches `ready` at about
    line 75 and must be done by about 248; its game part (to `video.follow`) took 171/190/204 lines (10th,
    50th and 90th percentile), at most 208. The copy pass (from about 266, 55-125 lines of copy) ends at 233
    (median) to 306 (90th pct), so moving work from one to the other does not help: together they need more
    than the 624 lines of two frames. In the colour pass, by routine: the car 73 lines turning, 37 straight
    (turning: steering 13, the trig and multiplies 16, the tyres 12, `move_y` 8), `police.watch` 37 (the
    helicopter about 20 of it), `sprites.plan` 24 (its sort about 12 with the helicopter's 3 sprites),
    `pickups.show` 16, water 8, status 5. Exact savings (part of #233): `sprites.plan`'s sort with no init loop
    and a fast way for a thing that keeps its place (as stable as before), its fill counting down; `mul_c` and
    `mul_s` take the value in X and A (which took `low_more`'s last 4 bytes, C64 and Sleazeburg128). The game
    part 164/183/198, at most 202; that drive 59 late; the probe of 120 drives (5 places, 4 headings, the stick
    up, up-left, up-right; heats 5 and 3) 262 late where main had 354, straight at heat 5 2 where it had 16.
    Still short in the colour pass: about 11 lines at the median, 26 at the 90th percentile. What is left gives
    something up, and the owner chose (5 December 2026) the helicopter's drift: at heat 5, in a frame that moves
    the colour memory (`busy`) it keeps its place from the player, taking the player's step alone, and the frame
    before one (`screen_moves`) closes a sixteenth of the gap where the others close a thirty-second, so it drifts
    as far, in steps every other frame (`heli.drift`, 30 bytes of main code: 48 are left below `PEOPLE_FRAMES`, 29
    on Sleazeburg128; `heli_b1` has 6 left, `heli_b2` none). That drive 50 late; the 120 drives 213 (heat 5 208
    where it was 257: straight 1, up-left 74, up-right 133; heat 3 5 as before). Then, as the owner chose (5
    December 2026), its sprites: with heat 5, in a frame that moves the colour memory, once it has been in view
    (`said`), those listed the frame before are listed again (`heli.look`: `sprites.n` is set to `heli.kept`, as
    it is listed first and `sprites.plan` leaves the list alone), still turning the way it goes (`face`); in
    other frames, and below heat 5, listed afresh (`lit`). 21 bytes of main code (27 are left below
    `PEOPLE_FRAMES`, 8 on Sleazeburg128), `heli_b1` has 3 left, and one byte of zero page (`heli.kept`; `$df` is
    the last free one below `$e0`). Where they are then is where listing them afresh would put them in most of
    those frames, and at most 4 pixels off (the worst drive: 76 frames listed again, 40 of them exact, mean 0.9
    pixels; straight on, 101 of 102 exact; measured on the model, which the program matched every frame),
    never shown or gone a frame late; the rotor's blades and the way the body faces are as the frame before, so
    either can change a frame late. Not judged by eye. That drive 39
    late; the 120 drives 144 (heat 5 139: straight 1, up-left 45, up-right 93; heat 3 5 as before). The police
    test held that drive to at most 39. Then, as the owner chose (16 December 2026), the steering and the tyres:
    in a frame that moves the colour memory (`busy`) the car neither steers nor settles onto a line, and its
    sideways speed is left as it is (the grip is still looked up, for the spin); `car.owed` says so, and the next
    frame turns at twice the rate, settles twice its step (at most the rest of the way) and wears the sideways
    speed down twice (`car.tyres`). Flat out the window crosses a character every other frame, so the car turns
    1,000 in one frame and none in the next where it turned 500 in each: the same turn, in steps of two frames,
    unlike the browser game's physics (`tests/e2e/car-model.mjs` does the same, and the tests hold the two to
    each other). A tap of the stick or a short slalom comes out within a few pixels of the old sums; over a long
    drive the small differences grow, as they do with any change to the sums. Not judged by eye. 16 bytes of
    main code fewer (43 left below `PEOPLE_FRAMES`, 24 on Sleazeburg128) and the last byte of zero page below
    `$e0` (`car.owed`). That drive 9 late; the 120 drives 39, all at heat 5 (straight 0, up-left 8, up-right
    31; heat 3 none). The worst of them is now the one from there heading north, the stick up and right: 20
    (21 before). The police test holds the drive heading east to at most 9. The owner chose to live with what
    is left (16 December 2026), and #233 is closed. The colour memory routine (`video.colour`, about 6,800
    cycles) and `mul` are near the floor.
  - The status panel (`src/status.asm`) writes only what changed, and only in a frame that does not move the
    screen: row 3 about 8 lines, 16 when its colour changes, and row 1 whole about 25, which also waits for a
    frame with no colour memory. The city viewer keeps the old readout (`src/panel.asm`, `src/digits.asm`).
  - Getting out of the car in the frame that works out colour memory, the one after the screen swaps (#205, 18
    December 2026). It costs about what driving on does in `foot.update` (the car's frame is not worked out then),
    but the panel's message (`status.say` and row 3, 13-14 lines where driving takes 2), the car left in the
    traffic and the player's picture come on top, in the frame with the least time. Probed on the C64's game build
    (traffic, Big Honk, passers-by, pickups), creeping at under 0.9 pixels a frame from 6 places in 4 headings and
    fire pressed in that frame (a pass is late past about 300 lines from its start): on main it published 220-283
    lines in at heat 0 (none late) and 199-451 at heat 5 (51 of 78 late). Now fire pressed in a frame of colour
    memory (`busy`) counts as pressed in the next (`foot.update` stores `fire_was` as 0 and takes no press), which
    never is one, as `stay` keeps the window in its cell then: getting out or in, a punch or a shot comes a frame
    later in those frames (`tests/e2e/foot-model.mjs` does the same, and `tests/e2e/foot.test.mjs` holds the two to
    it). The colour frame then drives on, 196-255 at heat 0, and getting out in the next takes 80-230. At heat 5
    the colour frame is late about half the time creeping like that whether or not fire is pressed (43 of 75,
    235-435), which is heat 5's own load in the game build, not the getting out (#247: none heading east); the
    frame getting out is late only after a late one. Sleazeburg128 has the same code; #207's 2 MHz in the border
    had already put that frame in time there. No room was taken: `HIGH_CODE` keeps its 1 byte, as `foot.update` no
    longer loads the stick twice and `foot.hint` uses the A = 1 that `status.say` returns.
  - The police cars' own checks in the frame that works out colour memory (#247, 18 December 2026). At heat 5 with
    five or six police cars near a slow car, `police.watch` takes 30-50 lines: each car's switch (`lit_switch`)
    12-16, and the cars' loop (getting out, ramming, who is near) 17-22. That frame was late in 87 of 204 (a probe
    of the game build at heat 5 in the car, under 0.9 pixels a frame, 6 places, 4 headings, 200 frames each;
    heading east the police happened to stay further off, 2 near where the others had 5-6, and it was late 3
    times). Where that frame's time goes: about 16 lines of the bottom interrupt, colour memory about 106 (7.3
    cycles a character: one load a tile, one store a character), the column or row that came into view 15-19, and
    the rest about 150 (median), of about 312. The frame before it, the one that swaps the screens, has about 11
    lines to spare (median), so nothing moves there, and no exact saving was worth having. As the owner chose (18
    December 2026), in a frame of colour memory (`busy`) the police cars' own checks wait for the next, which never
    is one. `lit_switch` stops after `backup_tick` and the player's own switch (Space, so that no press is missed):
    each car's switch waits, and `lit_near` stays as it was. `watch` skips the patrol cars (`patrols`: one near
    joins the chase) and the cars' loop (`get_out`, `shove`, who is near), so `around` and `patrol_near` stay as
    they were, with the siren and the border (`lit_switch` clears `around` in other frames with heat, `watch` with
    none). The lights' blink (`make_lit`) and the wait for backup go on. `tests/e2e/play.mjs` does the same, and
    `tests/e2e/police.test.mjs` holds the two to it. Creeping, that is about one frame in ten; flat out the window
    crosses a character every other frame, so it is nearly every other frame. Late: 87 of 204 then, 69 now (the
    probe again; the colour frame's publish 305 lines after the bottom interrupt at the median, now 287), and every
    frame of those runs 355 of 3598, now 338. The frames that swap the screens (46 of 204 late) and the others
    (about 220 of 3190, mostly with the car stuck against the top edge of the map or boxed in) are as they were.
    Room: `HIGH_CODE` keeps its 1 byte (`stx around` with no heat, `inc around` in the loop), and EXTRA_CODE's end
    has 1 left of 9. Sleazeburg128 has the same code. The owner chose to live with what is left, so #247 is closed
    (22 December 2026); Big Honk standing still in that frame too (about 14 fewer late, estimated) is not done.
- Room is short everywhere, and where things are is decided by what the video chip must see:
  - The paint shop's sprites (28 November 2026): the P at `$0ec0`, the S at `$0f00`, the arrow at `$0f40` (its
    way copied in when it changes, `pickups.arrow_copy`), then two of a lit police car's frames at `$0f80` and
    `$0fc0` (`COP_FRAMES`, `src/main.asm`; the third is at `$0800`), so code starts at `$1000`. Not `$2500`: that is the
    passers-by's lying-down frame (`people.bin` has 21 frames, `$2000`-`$253f`). `arrow_axes` is in tile room 4.
  - Below the screens (`$0ec0`-`$1fff`, after the car's, the pickups' and the skaters' sprites) there
    are about 150 bytes of code left (the skaters' five frames took 320 at `$0d80`, 25 November 2026).
    There were about 460 bytes of
    code left since what start runs once moved out (25 November 2026: `boot`, the title page, the unpacker and
    the copying up are in the program file at `$3000`, where the screens will be, and run from there before
    `video.init` draws the screens over them; `start` keeps only what comes after `video.init`). Before that,
    about 130 were left (the car's wall test moved to `MORE_CODE` for the pickups, and the car's sine table keeps only
    its low bytes: `car.sine` makes the high one). From `$2540` to the screens
    are the player on foot's sprite (`src/frames.asm`): two buffers, then from `$2600` the sixteen frames the
    program file holds, the tables and code that make the other 34 (mirror images; the table of pairs turned
    round is at `$0200` since 29 November 2026, when the punching frames joined these) into a buffer when the
    picture turns to one, and then code (the section `low_more`: what people drop and the gun) with about 10
    bytes free. Making one costs about
    30 raster lines, so it is done only in a frame with no colour memory and no screen copy; in another the
    picture stays as it was a frame longer. To leave time for that in the busiest pass, getting out of the car
    no longer works out the car's frame first (25 November 2026).
  - Four blocks of code are copied up at start. `EXTRA_CODE` (`$e000`-`$f2ff`, under the KERNAL ROM, which is
    switched out) took the status panel and the steering limit on 21 November 2026, when the owner chose to
    give the game the room the in-game test tune had, then drawing the city (`src/video.asm`, which left room
    for the passers-by's frames at `$2000`) and the passers-by: about 115 bytes are left there, since the officers on foot came (26 November 2026; about 170 when the messages moved out that day; the
    steering limit and grip moved to `TOP_CODE` when jaywalking came in). `HIGH_CODE`
    (`$aef2`-`$be00`, right after the colour routines: Big Honk, the player on foot, the passers-by's test for a car in their way, their arriving, punches and running) has about 140 left since the officers' check moved to the stack page (27 November 2026), about 20 when the officers on foot came (26 November 2026), about 240 when the heat messages moved out, about 40 after the police came (25 November 2026: `src/police.asm`, about 460 bytes, and busted), and had about 520
    since the multiplication's two tables became one (25 November 2026: n * n / 4 for n = -255..511, 1.5K at
    `$be01`, where the second table, moved along by 255, had taken 1K; dropping that half altogether, working
    out |a - b| in each multiplication, cost 19 raster lines in the worst screen-crossing frame of the long
    drive, so the table was extended below zero instead, for 2 lines), before that about 330
    since the colour routines were packed end to end (25 November 2026: each had had room for the longest,
    and the one after the map 600 bytes more);
    `MORE_CODE` (`$c8d1`-`$cfff`, right after the screen copies since 29 November 2026, 15 bytes more: the water, and the screen copy's helpers and
    variables, and more of the passers-by's car test, and since then the pickups and the passers-by's code) 8 (measured 26 November 2026; it had about 1180 when the screen copies were halved
    (25 November 2026: nine, one for each way, from screen A to B, each turned round in place, 42 high
    bytes 4 pages either way, when it is next used the other way round, about 950 cycles; measured, the
    tightest scrolling frame went from 55 to 51 lines spare driving and from 64 to 45 on foot, flat out from
    86 to 68); `TOP_CODE` (`$f300`-`$fff9`:
    the traffic, the car's grip and steering limit) about 100; below the screens, up to the passers-by's frames at `$2000`, about 140; and after the player's frames, up to the screens at `$3000`, about 15
    (`car.init`, which makes the multiplication tables, runs once from where it waits in the program file, as
    `src/frames.asm` does).
    All four are assembled with `.logical` and wait after the map in the program file; start copies them up
    before `video.init` writes the colour routines over where they waited.
    `src/frames.asm` and the sixteen frames it reads wait there too and run once from there.
  - Under the I/O area (27 November 2026, later): `io_code` at `$d000` waits where the passers-by's frames go
    (`$2000`, at most `$600`), and is copied up first, before them; `io_more` (the banner) at `$d600` waits after
    the map; the texts at `$dc00` wait with what start runs once. The pause after going down (`police.downed`)
    is switched on by writing a `jmp` over the `jsr input.read` at `ready`, so it costs other frames nothing.
  - The panel's messages are under the I/O area too (`.section io_text`, at `IO_TEXT`, `$dc00`, waiting with
    what start runs once), since 27 November 2026: `status.say` copies the one it is to show to `msg_buf` (64 bytes, in
    tile room 1, since 2 January 2027 with the panel's code), switching the I/O area out round the copy and putting the port back as it was, so that code
    under the I/O area can call it too. A message is at most 63 characters.
    Since 18 December 2026 (room for the jobs, #9) every message is packed six bits a character, its screen
    code 0-63, four characters in three bytes (`status.packed`, a macro, so the texts stay readable in
    `MESSAGES`, in `src/words.asm` since 2 January 2027), and `texts.said` unpacks it into `msg_buf`, three bytes to four characters at a time: a bit at
    a time was eight times the old copy's time and made frames late in the tests; this is about twice it. All are in `io_text` but `m4` (the font's spare
    room). That gave back, on the C64: `io_more` 26 bytes, the texts 20, `extra_late` 48 (`m19`-`m21`, less the
    unpacking), `TOP` 44 (`m18`).
  - The size pass (18-19 December 2026, room for the jobs, #9; the owner chose "a size pass over the code, giving
    nothing up"): exact savings only, none in code that runs every frame or in the busy frames made slower. About
    1330 bytes on the C64: car, water, sprites, frames 215; police 217; people, foot, gun, Big Honk 489; traffic,
    pickups, status, video, main 420. Room left after it (C64): low_code 224, io_code 63, io_more 208, the texts
    55, MORE_CODE 41, extra_late 132, HIGH_CODE 360, TOP 382, low_more about 65. What a later change has to know:
    - The car's sine table (`car.sin_lo`) holds directions 0-128; past half a turn `sine` negates
      (`car.test.mjs` builds the 256 from it).
    - `traffic.div12` is a subtract loop, not a table (only `enter` and `try_spawn` use it, now and then).
    - The gates under the I/O area in police.asm are one chain (`ldx #n` / `.byte $2c` into one gate, then
      `io_jump`'s table); other files' `#io_gate`s could join it (about 45 bytes).
    - Shared scratch: `people.nx`, `ny` and `foot.tx`, `ty` are `car.px`, `py`; police's chasing, shoot_io,
      make_banner and backup working bytes are shove's `rd`, on_foot's are `rk`; `police.first`, `second`,
      `bullet` are the panel page's last bytes after `panel_end` (a `.cerror` holds them).
    - `make_banner` draws its title a byte (8 pixels) at a time and reads `video.screen_hi + 1,x`: keep that
      table's three entries.
    - Left for later, each about 20-45 bytes: the banner's reasons packed, the message timings worked out in
      `said`, a two-axis `in_sight` in people.asm, the other gates joining police's chain.
  - The second size pass (22 December 2026, room for the limo job, #9; the owner chose "a size pass first, giving
    nothing up"): exact savings only, as the first. About 440 bytes on the C64 and 420 on Sleazeburg128: police
    and status 97, people, foot, gun, pickups and jobs 100, car, traffic and Big Honk 143 (57 of them in TOP),
    Sleazeburg128's own code 17. Room left after it (C64): low_code 63, io_code 11, the texts 26, MORE_CODE 113,
    io_more 100, extra_late 99, HIGH_CODE 66, TOP 144, low_more 25; what waits after the map has 511 bytes to
    HIGH_CODE (`wait_end`), which MORE_CODE, extra_late, HIGH_CODE and TOP all count against. Sleazeburg128:
    low_code 62, io_code 16, the texts 24, MORE_CODE 113, io_more 62, extra_late 103, HIGH_CODE 65, TOP 1 after
    `car_extra` and 141 in `top_low` below the MMU (`top_gap` to `$ff00`), what waits 352. What a later change
    has to know:
    - The title page's code waits right under the loader (`TITLE_HOME = $be00 - TITLE_ROOM`, its size rounded
      up: since the limo job, by the byte, not in whole pages), no longer from the end of what is unpacked, which
      moved it down a page when the program shrank while the packed title's end hardly moved. `tools/build-game.sh` compares the
      two passes' labels by value, as 64tass writes the number in decimal and the address in hex.
    - The messages' times are worked out in `said` (7 × length + 76 frames; a `.cerror` holds every message to
      `frames_of` and to 18-63 characters). `status.aim` and `status.unpack` are `said`'s unpacker, also used
      for the banner's reasons, packed in one table (`police.reasons`, index `status.MSG_LINES` of `msg_lo`/`hi`).
      `status.to` is `police.text_at` (`video.mp_loop`): free only after start, and never in an interrupt.
    - The gates of pickups, foot and gun are one chain (`ldy #n` / `.byte $2c`, then `io_go`'s table in
      `io_more`): Y selects, X goes through, the carry comes back, N, V and Z do not. A new gate is an entry and
      an `io_targets` element.
    - `people.car_way` is `foot.k` (`foot.way16`); `people.in_sight` reads `sight_lo`/`sight_hi`; `pickups.kind_of`
      (X row, Y column) is shared by `place_io` and `jobs.pick_drop`; the jobs have no `j_pay_lo` (every pay is whole
      hundreds); ROADWAY must stay 0.
    - `car.box` expects `tx0`, `tx1`, `ty0`, `ty1` and `qx`, `qy` in that order (`.cerror`s); `car.hits` takes the
      back point half a turn on.
    - On Sleazeburg128 `dial.asm`'s irq jumps to the bridge, which returns from it; `traffic.lanes`, `colours`
      are in `radio_data` (now full) and `police.io_open` in `radio_code` (6 left).
    - Left: a quarter sine table (about 50 bytes), `trig`'s address setup as a loop (30), `frames.order` worked
      out (120), each slower in busy frames; sharing the car-near checks in `patrols`, `get_out` and `hits` (20,
      a `jsr` every frame).
  - The deliveries (19 December 2026, #9, `src/jobs.asm`), after the size pass. The J's and the X are pickup
    slots after the twelve (`pickups.ALL`, kinds 5 and 6), so nearness, sight and reach are the pickups'; the
    J's never come back by `back` (`look_each` skips slots past `COUNT`). Its variables are the car's sprite
    frames' 64th bytes (`CAR_FRAMES + k * 64 + 63`), which the video chip does not show. The P, J and X share
    the paint shop's frame (`jobs.show_letter` writes the letter in when another is wanted), so the X is never put in
    sight of the paint shop. The arrow is the paint shop's: `arrow_round` takes its target from `pickups.t_lo`,
    `t_hi` (the shop, or `jobs.target`'s) and whether to show the S from `s_from`. `pickups.init` leaves the
    arrow off (`paint_tail` and `paint_hook` RTS) until the first round, as `player_at` is not set yet then. The
    arrow's frame is copied in during the pass that runs while the last frame is shown, so in the frame its way
    changes its lower lines can show the new way (`assertPicture` accepts either). Where it went: the main code
    in `TOP`, `tick` and the arrow's target in `HIGH_CODE`, `mark` and the data in `low_code` (not packed: the
    packed file was over `TITLE_HOME`), the texts `m24`-`m27` in `io_more`. Room left (C64): low_code 48,
    io_code 104, io_more 74, the texts 55, MORE_CODE 31, extra_late 48, HIGH_CODE 45, TOP 17; on
    Sleazeburg128 the packed file ends exactly at `TITLE_HOME` (no byte to spare in the packed area there).
  - SKATE OR DIE (22 December 2026, #9): a kill job is one whose `j_odds` is `KILL_ODDS` (128). `jobs.marker_reached`
    writes it into the operand of `people.odds` (the rider roll's `cmp #`), so the same byte is the passers-by's
    rider odds and the flag that a kill job runs (bit 7: `jobs.target` gives no arrow, `pickups.rider` counts);
    `jobs.ended` puts `RIDER_ODDS` back. Every kill by the player reaches `pickups.drop_io`, which already sends
    a rider to no drop; `pickups.rider` there counts one by adding 1 to the count's screen code on row 2 and is
    done when it equals the goal's two columns on (`COUNT_AT`), so the goal is only in the title's text
    (`"skate or die   0/3"`). On Sleazeburg128 the title page's D key swaps the title's first 15 characters with
    `job_title` and writes `jobs.j_msg + KILL_JOB` (MSG_JOB_2, or MSG_JOB_3, SCOOTER SEASON's words, which only
    Sleazeburg128 has), as it swaps the riders' frames. To make room, `jobs.marker_reached` moved under the I/O area
    (`io_code`: only `pickups.take_io` calls it), so that the packed file shrank; `m28` is with the texts. Room
    left (C64): low_code 18, io_code 3, io_more 74, the texts 19, MORE_CODE 31, extra_late 43, TOP 73; on
    Sleazeburg128 low_code 0, io_code 8, the texts 17, TOP 1, and the packed area 8 bytes under `TITLE_HOME`.
  - EXECUTIVE TRANSPORT (22 December 2026, #9), after the second size pass. A steal job is one whose `j_steal`
    is 1; `pick` takes its distances from `j_near` and `j_far` (written into its own `cmp #` operands), and
    `placed` then parks the limo (`limo_put`, `park_it`) and puts its ! (kind 7, `KIND_LIMO`, the marker's
    fourth glyph) a tile north of it, in the X's slot. The limo's setup shares `traffic.place_new` with
    `try_spawn` (moved out of `.if SPAWN`, so test builds with no traffic have it too); `foot.park` zeroes its
    speed. Its variables are the pickups' sprite frames' 64th bytes (`PICKUP_FRAMES + k * 64 + 63`): `limo`
    (its place, or $ff), `steal`, `in_limo`, `end_as` and `got`. `traffic.far_away` keeps `jobs.limo` as it
    keeps `mine`. The hooks: `foot.take_io` calls `jobs.car_taken` first (the crime with `status.heat_a`, as I/O is
    out there; the X moved to the chop shop) and `jobs.said_got` after the hint, so NICE LIMO is said over it;
    `foot.out_here` calls `jobs.car_left`, which keeps the limo and, if it flooded (`foot.sinking`), ends the job.
    The X reached at the wheel and the limo sunk both end the job in the next `tick` (`soon`, `end_as`), not in
    the pickups' or water's code: `chop` calls `foot.leave`, which must run with the I/O area in, and
    `pickups.take_io` runs with it out. `chop` reaches `done` through a gate of its own (`paid`): `done` pays
    with `pickups.pay`, which is under the I/O area. Where it went: `taking` and `pick`'s additions in
    `top_low`, `limo_put` and `apart`'s old room in `HIGH_CODE` (`apart` moved to `extra_late`: the autopilot
    build has no room for it in `low_code`), `park_it` and
    `paid` in `extra_late`, `chop` in `MORE_CODE`, `left` in `low_more`, `said_got` in `io_late`; `m29` in
    `io_more`, `m30` and `m31` with `say_more`. Room left (C64): low_code 14 (4 in the autopilot build), io_code 10, the texts
    10, MORE_CODE 7, io_more 61, extra_late 16, HIGH_CODE 6, TOP 11, low_more 0, what waits 203; on Sleazeburg128
    low_code 13, io_code 15, the texts 8, MORE_CODE 7, io_more 23, extra_late 17, HIGH_CODE 5, TOP 1 (+8 below
    the MMU), low_more 0, the packed area 73 under `TITLE_HOME`, what waits 177. The next jobs need another size
    pass, or Sleazeburg128's texts in bank 1.
  - GOING VIRAL, GNARLY AUDIT and ASSET RELOCATION (26 December 2026, #9). The room came from packing the texts
    tighter, not from a size pass: of the 64 codes six bits have, the texts used 38, so the rest stand for the
    commonest runs (`PAIRS` in `src/status.asm`, `RUNS` since 1 January 2027): a character, then a character or another run. That took the texts,
    row 2's included, from 1635 bytes to 1344, with about 75 more for the table and the code (`one_more`). A first
    version let both halves of a run be runs, by a routine that called itself: 8 bytes less, but 20 raster lines
    more for a long message, which made frames late in the foot and water tests. This one takes as long as before.
    Row 2's texts are packed the same way now (`jobs.row2`, index `status.MSG_WORDS`). The runs were chosen by
    trying every pair on all the texts, C64 and Sleazeburg128, the banner's and row 2's too; a new text packs a
    little worse than they do. A character with no code stops the build. Huffman codes would save about 80 bytes
    more, but take them a bit at a time, which was too slow before (above).
    A job with no marker has `j_steal` $ff, and `jobs.target` gives no arrow when the job's marker is away, not when
    `j_odds` has bit 7. `jobs.each_second` holds what `tick` does once a second: the limo's end, and GOING VIRAL's
    count, kept only as row 2's digits. The kill jobs' two titles are one piece, so that Sleazeburg128's title page
    swaps them with one loop. Room left (C64): low_code 34, io_code 1, io_more 3, the texts 40, extra_late 5,
    HIGH_CODE 12, MORE_CODE 1, TOP 3, what waits 191; on Sleazeburg128 low_code 1, io_code 6, io_more 3, the texts
    5, extra_late 3, HIGH_CODE 11, MORE_CODE 1, TOP 1 (+0 below the MMU), what waits 170. The cult and PARKING
    DISPUTE need another size pass, or Sleazeburg128's texts in bank 1.
  - The third size pass (26 December 2026, room for the cult, #9) is the map: 23 of its 98 rows of tiles on the C64
    and 17 on Sleazeburg128 (whose cameras make some differ) are the same as an earlier one, so each different row is
    in the program once (`src/waiting.asm`) and `video.row_lo` and `row_hi` point every row at it. That is 2254 bytes
    on the C64 and 1666 on Sleazeburg128, and the rest of the game is as it was. What a later change has to know:
    - A row of the map is no longer `MAP_SIZE` after the one above it. The three places that went down the map by
      adding look each row up now: the colour routines (`write_colour`), `draw_col` and `car.survey`. In the colour
      routines that costs about 35 cycles a frame of colour memory, which `draw_col` (two tiles a turn) and
      `draw_row` (a test that was never true left out) more than give back: on random drives the late frames are the
      same ones as before.
    - `row_lo` and `row_hi` have to be in one page (a check says so), for the colour routines' time; on the C64 74
      bytes are left empty before them for it.
    - The room is `gap_code`, from the map's end to the first colour routine. It is in the program file where it
      runs, so nothing copies it, and it is always in sight of the processor: the first place to put new code. What
      goes there takes as much from what waits after the map. Left on the C64: 1252 bytes there,
      527 in `EXTRA_CODE` and 176 in `MORE_CODE`, and what waits has 2218 for all of them; on Sleazeburg128 740,
      525, 176 and 1685. The other places have what they had.
    - Columns repeat too, and a tile's number needs 7 of its 8 bits: neither is used, as each would cost time.
  - THE CULT OF 6-7 (26 December 2026, #9), after the third size pass. The sign in the middle of the meeting is the
    jobs' marker with a kind of its own (`KIND_CULT`), which `jobs.clock_on` puts down; `jobs.target` gives no arrow
    to it. A member is a passer-by with `spd` 1 (`CULTIST`), and nothing else marks them: `people.walk` leaves such a one alone,
    `people.gather` puts them there and `jobs.break_up`, from `jobs.ended`, gives them a speed again. So no one else
    may have that speed. `gather` runs only in quiet frames, one member a frame, and only while their place is out of
    sight, so it needs a moment on the way there: the window put straight on the meeting would show it empty.
    Found: `jobs.cult_sign`, as the sign is listed (in sight, not in a frame of colour memory), since a pickup's own
    11 pixels are too few; `x_reached` has it too, for a player put right on it. The pay is capped at $9999
    (`jobs.settle`): a few laps on, it would have wrapped round before. The
    digits 6, 7, 1 and = took the places of
    four runs in `status.PAIRS`. The jobs' tables, the letters, the pay and the texts that no longer fitted are in
    `gap_code`, with 744 bytes left there on the C64 and 201 on the C128. Not `j_msg`: Sleazeburg128's title page
    writes it, before `gap_code` is unpacked, and in there that broke the packed program and hung the start on modern.
  - Car damage (27 December 2026, #267; `src/damage.asm`). One byte a car, `traffic.hp`, is its health in hundredths,
    then the frames left of its fire, then 0; the player's car is place `SLOTS` of it, which is also what the panel's
    CAR bar shows. What a later change has to know:
    - It costs next to nothing while no car is hurt, and has to: the long drive in the traffic test ends some passes
      a few lines before the deadline. So the fires' loop runs only when `damage.any` says there may be one,
      `water.shade` and `mine_tint` have a way past for a car as good as new, and `hurt` returns at once for 0. A
      test that puts a car on fire by writing `traffic.hp` has to write `damage.any` too (`play.mjs` does).
    - An explosion's frame is long but was not late in the tests, with three cars and two people near it.
    - The arrow's colour in `jobs.target` was chosen by `.byte $2c` (a `bit` past the next `lda`) with a `bne` after
      it. A `bit` sets Z from the memory it reads, here `$01a9`, so the arrow to a job's marker went out half the
      time once this change had moved the code there. A `bit` used to skip can't have a branch on Z, N or V after it.
  - PARKING DISPUTE (30 December 2026, #9). `damage.count_wreck` ends `damage.blow_up`, after the player has been
    hurt: if that wasted them, `jobs.on` is 0 by then and the wreck does not count, as in the browser game. It adds
    to the skaters' count on row 2 (`pickups.counted`), through a gate.
    - What did not fit was Sleazeburg128's program file, 84 bytes over with the job in it. `tools/pack.mjs` now says
      how far back a copy is in one byte when that is 127 or less, and in two, the high one first with its bit 7 set,
      up to 32767. That took about 700 bytes off the packed code and 400 off each picture, for 8 bytes more of
      unpacker, which the game and the loader now share as source (`src/unpack.asm`).
    - `video.row_lo` is on a page of its own in `gap_code`: code put before it there can cost a whole page, so
      `count_wreck` is in `src/damage.asm`, which is assembled after it.
    - Room left (C64): `gap_code` 552, extra_late 23, MORE_CODE 24, low_code 46, TOP 18, io_code 3, what waits 1355;
      on Sleazeburg128 1, 21, 21, 13, 16, 8 and 764, and 4 bytes between the title page's code and the loader
      (`TITLE_ROOM`, `$6b0` there).
  - The winning end (1 January 2027, #11). `status.update` looks at the money in every frame with time, after row 1 is
    drawn, and calls `police.game_won`: `go_down` with `down_kind` 4 (`WON`). `downed` and `back_io` tell the two ends
    (2 and 4) from busted and wasted by bits, so a new kind's number matters. `jail_io` clears the money, the ammo, the
    knife and the heat in the traffic's loop: they have to stay next to each other in `status`.
    - The texts' packing changed for the room: letters are codes 0-25, then `SINGLES`, a character each, then 16 `RUNS`
      (11 before, in `PAIRS`), as no code is spent on a character that no text uses. That took about 80 bytes off the
      texts. A new character in a text needs an entry in `SINGLES`, which costs a run.
    - `texts.lines` (then `police.reasons`) is read by X and is nearly 256 bytes long: the two ends share `fire_line` for that reason.
    - Room left (C64): `gap_code` 537, extra_late 21 (12 with the traffic tests' 16 cars, which `make
      check-builds` does not build), MORE_CODE 3, low_code 41, TOP 18, io_code 0, io_more 16, the texts
      39, what waits 1299; on Sleazeburg128 2, 3, 0, 9, 16, 5, 16, 3 and 724. The fourth size pass, next, made the
      room on Sleazeburg128.
  - The fourth size pass (2 January 2027), which is Sleazeburg128's: everything the game says is in RAM bank 1 there,
    the messages, row 2's texts and the banners' lines, packed as before, with their tables and the code that unpacks
    them. That gave bank 0 back about 1950 bytes. Nothing is given up, and the C64 runs the same code from where it was.
    What a later change has to know:
    - `src/words.asm` has the texts as written and the packing, and makes no bytes; `src/texts.asm` has the packed bytes
      and the code. The C64 includes both in the game, `src/bank1.asm` includes both for Sleazeburg128, whose bank 0 has
      only `words`, for the numbers. A new message goes in `words.MESSAGES`, and for the C64 its number in a list in
      `texts.asm`; on Sleazeburg128 they are all together.
    - `status.ask` is the one way to them: Y an entry of `status.asks`, X what is wanted. It is at `$e000` and up,
      which both banks see, and puts bank 1 in for the call, interrupts off, as they were off for unpacking before. The
      banner's lines are asked for one at a time, so that interrupts come between them.
    - What `texts.asm` writes has to be in the common RAM: so `msg_buf` is with the panel's code now, not in tile room 1.
      The banner is on the game's screen, and `bank1.asm` has `RCR_16K` in for it.
    - Modern's two rider jobs have row 2 texts of their own, and the title page changes their entries in `jobs.j_title`,
      no longer the texts.
    - Sleazeburg128's title page code is lower (`TITLE_TOP`, `$b800`): up to `$be00` the program file had only empty
      bytes, and bank 1's part, 2000 bytes longer, needs them. Braking's shifts and walls moved below bank 1's code
      (`brakes.LOW`), as the tables above it had reached `$d000`.
    - The C64 has nothing of the kind left: repeated code comes to about 20 bytes, and no memory lies empty but 46 bytes
      before `video.row_lo`. What is left there is listed under the second pass, and each costs time.
    - Room left (C64): `gap_code` 311, low_code 187, extra_late 28 (19 with 16 cars), MORE_CODE 18, TOP 42, io_code 0,
      io_more 41, the texts 7, what waits 1063. Sleazeburg128: 196, 186, 240, 93, 40, 5, 416, 832 and 1176; its program
      file has 672 bytes to `$ff00`, and the packed part 430 to `TITLE_HOME`, which is what a new feature counts against.
  - The whole-body run-over (28 November 2026, mselin/gta-c64#110) took about 85 bytes of `EXTRA_CODE` (its
    cosines, `people.turns`, are in tile room 1 now). To make room, `status.add_heat` runs under the I/O area
    through a gate (`status.heat_io`, in `io_late`; code already under the I/O area calls `status.heat_a`
    directly, without the gate), and the messages' times (`status.msg_left_lo`/`_hi`) are in `io_code`, read by
    `say` while the I/O area is switched out. That filled what start runs once (`boot`, with `io_late` and the
    texts' copy, from `$3000` to the character set at `$3800`), so two of the messages (`m0`, `m1`) are in
    `io_more` (from `$d600`, to `$d8ff`, now full). The traffic's body hurting the player
    (`police.hits`) took 20 more bytes of `low_more`, so `police.gate_shoot` moved to `EXTRA_CODE`. Left:
    `EXTRA_CODE` 10 bytes, `low_more` 7, `HIGH_CODE` 23 (1 in the build with sixteen cars, which the traffic
    tests make: `status.digit` there overflowed it), `boot` 10, `io_more` 1, `io_code` (`$d000`-`$d5eb`,
    waiting at `$2000`-`$25eb`, up to the player's frames at `$2600`) 20. `io_late` starts at `$d900` (the texts after it).
  - The push aside (28 November 2026, `people.push_io`, with `people.hunting` beside it as `people.car_under`,
    both behind one gate, `people.car_io`) is in `io_more`, which now runs to `IO_LATE` at `$dabd` (`$dac0` until the jail ending) (it need not
    start a page: the texts after it are copied up in whole pages, the last over the start of `EXTRA_CODE`,
    which is copied after them). Code there that adds heat calls `status.heat_a`, never `crime` or
    `status.add_heat`: a second gate would switch the I/O area back in under it. Left: `io_more` 19 bytes, the
    texts 55 (to `$dfff`), `EXTRA_CODE` 34 (moving `hunting` out gave it 14, and #123 10 more).
  - The jail ending (2 December 2026, #194) needed about 120 bytes with almost none anywhere. Where they came from:
    the panel's messages are no longer padded to 40 characters (`status.say` blanks `msg_buf` first, in `MORE_CODE`
    as `say_more`, which is now full, and `status.most_of` is negative for one shorter than the row: nothing to
    scroll); `m6` stays in `io_more` and the rest of those there moved to `io_text`; the title's tables
    (`police.title_lo` to `title_colour`) are in the last 10 bytes of the font's spare room (`heli_font`);
    `status.goal_text` is in `radio_data`; BUSTED is the jail's first line (police.asm's `BAND_LINES`); and
    `IO_LATE` went down 3 bytes, as the boot image's copy of `io_late` and the texts must end by `heli.ROWS_B`. The band's lines are one
    table (`police.line`: each line's place, its last character with bit 7 set, bit 6 too on the last line). The
    end of the pause was `police.come_back`, in two pieces; since #228 `back_io` puts `ready` back itself and
    downed's `back` gates to it. Left: the packed copy a few bytes (28370 unpacked, of 28416), the texts 3,
    `MORE_CODE` none, the font's spare room none. The autopilot build's `input.read` is 10 bytes longer, so it ran
    9 into `PEOPLE_FRAMES`: on the C64, `gun.own`, `who` and `high` went to `tile_room5` and `police.io_open` to
    `tile_room2` (both now full), which leaves `low_code` 12 bytes, 2 in the autopilot build.
  - The fresh city for the new game (2 December 2026, #219) needed about 50 bytes more. The packed copy now
    sits as high as it goes (`PACK_HOME = (COPY_END - size) & $ff00`, the C64's and Sleazeburg128's alike), so
    it may overlap the end of where it unpacks to (a `.cerror` checks the margin) and stops limiting the
    unpacked size. Three copies of the same few loads and stores became one each: `people.q_is_n` (with
    `far_car`, moved to `people_high`), `foot.at_foot` (in `car_more`: `where` and `police.station_at`) and
    `gun.set_v` (in `io_code`: `fire` and `police.aimed`); and the heat's cap in `status.heat_a` is one
    subtraction. The reset is in three pieces: `police.jail_io` (`io_code`: busted, then no traffic),
    `fresh_city` (`io_late`: no one about, no car left, nothing dropped) and `pickups.place_all` (`MORE_CODE`,
    placing them all again in `init`'s order). The car radio's page and the tile tables' pages have no room
    left for it. Left: `io_code` 1 byte (12 in Sleazeburg128), the texts 5 (3), `MORE_CODE` 1 (1), `HIGH_CODE`
    1 (0).
  - The new game as a game starts (3 December 2026, #225) needed about 40 bytes more in `io_code`. The start's car
    and Big Honk are tables after `police.fine_hi` (`car_start`, `honk_start`, in `io_late`), copied by
    `fresh_city`'s loop; the window was in that table too until #228. Room came from: the heat's level as a
    subroutine (`status.level_at`, used by the paint and calm code and the fine), `officer_out` reusing
    `foot.park`, the side check as one routine (`police.side_by`), the scare reusing `nudge_point`, and jail
    clearing the cars and people in one loop where the people's flags follow the cars' (`people.on + SLOTS <=
    people.yf`; the 16-car build keeps two). On Sleazeburg128 the driver assistance's reset would not fit
    `radio_code`, nor `car_extra` (whose copy is under 256 bytes), so bank 1 does it when it sees CAMS_FRESH
    (`assist.afresh`). Left: `io_code` 1 byte (9 in Sleazeburg128), the texts 7 (5), Sleazeburg128's `radio_code`
    and `toplow` none. Then `police.cruiser` skips the pass that goes down (#230: a stolen police car's heat came
    back to 2 there, after jail_io had taken it away). Its 5 bytes took the C64's `tile_room5`, so the pickups'
    drop timers (`dlife_lo`, `dlife_hi`) moved to `extra_late` on the C64 only. Left: the C64's `tile_room5` 1 byte
    and `extra_late` 2; Sleazeburg128's 0 and 1.
  - Every game starts at the hospital (3 December 2026, #228). The shipped builds pass `-D WAKE=1` (the
    Makefile); a test build without it starts where it did, at START_X/Y. With WAKE, boot puts the window and
    the car at the hospital (`START_CX`, `START_CY` in main.asm, which the pickups' START_COL/ROW follow), and
    `inits` ends with `police.fresh_city`, as the new game after jail does: the car to the hospital
    (`car_start`), then `awake`: `step_out` (getting out as busted does: a free place, `water.at_car`, which
    parks the car as `traffic.mine`), MSG_WAKE and `put_at` the hospital. Room came from: `come_back` gone
    (above), `gate_officer` moved to `low_code`, busted_io's way out of the car shared as `step_out`, and three
    pairs of messages sharing a letter (m0/m2, m3/m15, m11/m1); m23 is "you wake up outside " running into m10.
    Left (C64/Sleazeburg128): `io_code` 1/6, the texts 3/1, `extra_late` 9/16 or more, `low_more` 4/4,
    `tile_room3` 0/0.
  - Officer down (28 November 2026, #8) needed about 150 bytes where there were few, so the inits that start
    runs once moved into three places written only later: the police cars' frames at `COP_FRAMES` (`$0f80`,
    128 bytes, written only once a lit car's frame is made there: `status.init`, `people.init` and `gun.init`,
    run last, after `video.init`; `.section late_once`), the panel's message `msg_buf` (64 bytes in tile room 1,
    first written by the `say` in `status.init`: `traffic.init` and `frames.init`; `.section once_msg`, used
    nested in `.section tile_room1`) and the BASIC page after the BASIC line, up to `CAR_FRAMES` (`$0840`,
    written once a lit car's frame is made at `COP_FRAME_0`: `foot.init`; `.section once_basic`). Checks stop
    each from running past its end. The arrow's frame cannot hold code: `arrow_copy` writes only 22 of its bytes
    and relies on the rest being 0. Officer down itself is in `EXTRA_CODE` (`police.officer_down`, `off_x`,
    `off_y`), `HIGH_CODE` (its call to the cars, `respond`) and the main code (`unit`); its message `m18` is in `TOP`
    (`car_extra`). Left after it, measured: `EXTRA_CODE` 11 bytes, `TOP` 2, `HIGH_CODE` 1, the main code below
    `$2000` 21 (5 in the autopilot build), `low_more` 21, `io_late` 35; the once places: `COP_FRAMES` 8,
    `msg_buf` 8, the BASIC page 8.
  - A fourth once place (28 November 2026, for the lights and siren switch): the multiplications' table,
    `SQUARES_START` (`$be01`) to the screen copies at `$c400` (1.5K), is made by `car.init`, which now runs
    last of all, from `COP_FRAMES` (`.section late_once`, 4 bytes left there). Before it, start runs from there
    `video.init` with what only it calls (`write_copies`, `write_colour`, `emit`, `delta_lo`/`_hi`),
    `frame.init`, `sprites.init`, `pickups.init`, `honk.init`, `status.init`, `people.init` and `gun.init`
    (`.section once_sq`, waiting where `car.init` waited, below `HIGH_CODE`, and copied up after `HIGH_CODE`,
    whose last page spills over it). About 930 bytes, about 600 left. That gave `EXTRA_CODE` 640 bytes, the main
    code below `$2000` 149 (133 in the autopilot build) and `HIGH_CODE` 40. Nothing before `car.init` may
    multiply (`car.place` does not); the city viewer keeps all of it with its code.
  - The spin (29 November 2026, #46) took about 80 bytes of every-frame code. To make room: the gates to
    `police.seat_officer` and `police.down_io` moved from `low_more` to `extra_late` and `police_high`;
    `traffic.hit` reads the velocity itself (from `car.vel_off`) and leaves it in `car.mv` for `car.spin_hit`;
    the stick's decode is a 4-byte table (`car.stick`) in tile room 3, with `car.spin` and `car.spin_way`;
    the drops' `dy_hi` is in tile room 6 and `dlife_lo`/`_hi` in room 5; and the cash pickups' `cash_lo`/`_hi`
    moved from `io_code` to `io_more` (getting in clears the spin there). The spin turns through the steering's
    own `car.way`, so a turn into a wall, the steering's or the spin's, stops the spin as well (the car is
    against the wall). Left, measured in the game build: the main code below `$2000` 15 (the autopilot build 5),
    `low_more` 7, `late` 6, `HIGH_CODE` 4 (the sixteen-car build 18), `io_text` 12, `TOP` 2, `more` 1,
    `io_code` none, `io_more` 7, `gap_code` 3, `stack_code` 4, and the tile rooms 1 5, 2 1, 3-6 none.
  - Weight in crashes (26 December 2026, #46): `traffic.hit` gives a car hit hard a `dir` and `sp` the way it was hit
    (`push`), and the code that rolls a wreck to a stop does the rest. So a wreck's `dir` is the way it slides, and
    how it lies is its `face`, which is what `bump`, the passers-by and emergency braking go by. `slide` stops one
    before a wall or water: at the hit, and each time it is in another tile. Nothing runs in a frame without a wreck
    sliding into one: over 30,000 passes of random drives on Sleazeburg128 its late frames were 3 and before 5, and
    getting out 1,413 times was never late. To make room, the look ahead for passers-by, which was written out for each of the four ways,
    is one loop (`look_people`), and tiles are worked out by `car.tile_of`. That is less code but packed worse, and
    Sleazeburg128's file ran 61 bytes into the loader's place: `tools/pack.mjs` now works out the shortest
    packing of its format instead of taking the longest copy at each place, which made the packed part of each
    program about 800 bytes smaller. The 6502's unpacker did not change.
  - The tables by tile (`$4000`-`$46ff`) have room for 96 tiles (`TILE_ROOM`; the city has 78, and
    `tools/assets.mjs` refuses more than 96): the rest of six of the seven pages is `.section tile_room1`-`6`,
    160 bytes each (128 from 26 November 2026, measured as the one room with no cost left; 160 on 28 November
    2026 for driver assistance, which #123 took out again). The panel's messages are in rooms 1-4, and the
    officers on foot have room 5, room 6 and what was left of 2 and 4. Since the lit police cars (#126) the
    rooms are nearly full: left, measured, room 1 3 bytes, 2 14, 3 3, 4 6, 5 7 and 6 6; `HIGH_CODE` 15 (29 in
    the sixteen-car build), `EXTRA_CODE` 9, the stack page 2, the main code below `$2000` 27 (11 in the
    autopilot build). The lights' code is in rooms 1-4; the light bar's table (`police.bar`, 37 bytes) is in `HIGH_CODE`,
    but not in the sixteen-car test build, which has no room and never has heat. Since the bar became a sprite
    of its own over the car (#171, 30 November 2026): `lit_want`, `lit_used` and `lit_blink` are in zero page
    (none left below `$e0`), `lit_shade` in room 2, `lit_hit` in 4, `make_lit` and `lit_dir` in 1, `lit_make`
    with `lit_pointer` and `lit_bit` in 3, `sprites.wrap` and `heli.corner_y` in 5 (the city viewer has a
    `tile_room5` for them). Left, measured: rooms 1 7 bytes, 2 1, 3 1, 4 3, 5 5, 6 0; `HIGH_CODE` 3 (18 in
    the sixteen-car build). The main code below `$2000` gained 6 bytes (39 are left in the game build), and `io_text`
    has 55 left. Zero page is full (to `$df`). The sixteen-car build had no room for the table in bss. Room 3 also holds the passers-by's shirts (moved from `people_high`, which the sixteen-car test build ran a byte
    past on 28 November 2026; `gap_code` and `basic_code` had no room left for them then). Any code or data can go there:
    it is in the program file where it runs, and nothing is copied. Two more places for code since 27 November 2026, the first copied in by the byte at the end of start's
    copying (`lay_down` in `src/main.asm`; `src/waiting.asm` has them): the stack page but its top 64 bytes
    (`.section stack_code`, `$0100`-`$01bf`: the stack went 16 bytes deep at most in 6000 frames of random
    play with heat, officers and arrests, measured then; the officers' check `police.on_foot` is there, 2 bytes
    left since #126, and a test checks the stack never reaches it); from the end of the map to the first colour
    routine (`.section gap_code`, much bigger since the third size pass, and no longer copied). Where the BASIC line was (`$0800`-`$083f`:
    `video.init` clears the panel's screen only up to `$07ff`) is a lit police car's frame since 28 November
    2026; the code that was there (`basic_code`) moved to the tile rooms. Mind that a store to `$00ff,x` is a zero-page store that wraps round in page 0: copying
    into the stack page needs a full address (`sta @w`). Code under the I/O area since 27 November 2026 (the owner's choice): `.section io_code`, at `IO_CODE`
    (`$d000`-`$dfff`, 4K, about 3.2K left), copied there at start with the I/O area switched out. It waits with
    what start runs once, where the screens will be (`boot`: about 1.1K left there), not after the map: what
    waits after the map, `car.init` included, must end before `HIGH_CODE` (a check says so; on 27 November 2026
    it did not cover `car.init`, which the code copied up then wrote over). It runs only
    through a gate (`io_gate` in `src/main.asm`): interrupts off and the I/O area out while it runs, so it must
    touch nothing there (no video chip, SID, CIAs or colour memory; no routine that does), and it must be what
    happens now and then, never every frame: busted, wasted, an officer getting out, an officer's shot, a patrol
    car joining the chase and taking a car (`foot.take`) are there. `police.init` runs from the start-only code. The frames it
    runs in were measured with the tests' frame counts: none late but the one that draws the screen afresh.
    Other room measured and not used: all of RAM under the I/O area for any code, for code only with every interrupt setting the
    port back (a few raster lines a frame); and two colour routines in place of four (about 6.6K freed, tried
    28 November 2026, commit 3c1fa91): measured, it costs about 20 raster lines in the worst colour memory frame
    (the long drive with traffic went from about 235 to 255, with 3 frames late), so it was shelved.
  - The helicopter (`src/heli.asm`, 29 November 2026) is in pieces where there was room, joined by `jmp`:
    the city screens' rows 21-24, which the panel hides (`heli_a` in screen A's, copied there at start;
    `heli_b1`, the ring's frame and `heli_b2` in screen B's, where they are in the program file), the font's
    blank characters 27-31 and 59 (no text uses them), and the tile rooms (`TILE_ROOM` 80 since then: the city
    has 78), and since its body and rotor came (part 2) the end of `heli.each` at `MORE_CODE` (`heli_more`).
    `heli_a` waits at the very end of the program file and is raised to screen A's rows like the rest (a page,
    after the text image that waits there is up: `raised` in `src/main.asm`); the boot area before screen B's
    rows had no room left for it. Its five frames wait there too: the rotor's two and the body east and west at
    `$0300`-`$03ff` (pointers 12-15), the body north or south at `$07c0` (pointer 31, the panel screen's row 24,
    never shown), turned over row by row when it turns round. Its variables are in zero page from `$e0`, which
    the game leaves free (not the music viewer), and the paint shop arrow's after them (#195: both once started
    at `$e0`, and with heat 5 at the wheel each wrote over the other). Left, measured: `heli_b1` 0, `heli_b2` 4, `heli_a` 8, the font
    0, rooms 1 0, 2 1, 3 3, 4 0, 5 6, 6 3; `MORE_CODE` 1; after the chop (part 3), `police_high` about 5 and
    the run-once code before the car's frames (`foot.init`) 2.
    The packed copy now starts right after what is unpacked, over the title page's code, which is done with by
    then (`PACK_HOME`): from the page after the title page's code it ran 36 bytes into the interrupt vectors. It works out the window's corner itself (`heli.corner`), as
    `police.make_lit` uses `traffic.cx` and `cy` before `traffic.show` sets them.
  - Big Honk's honk (29 November 2026, #163) is in `EXTRA_CODE` (`honk.honking`, 32 bytes) and `honk.show`
    (`seen`, 4 more, paid for by a shorter `picture`). To make room, two tables read only by start's run-once
    code moved into `once_sq`: `status.row2_text` (40 bytes) and `video.first_row` (9). Left, measured:
    `EXTRA_CODE` up to `TOP_CODE` 11 bytes (13 with sixteen cars), `HIGH_CODE` 4. Look for more data read
    only from `once_sq` before the next squeeze. 64tass only warns (`-Wwrap-pc`) when code runs past `$ffff`,
    so a full `TOP` can look as if it fits: watch the warnings, not only the exit code.
  - Settling onto a street's line (29 November 2026, #165): `car.settle`, about 125 bytes in the main code
    below `$2000`. To make room: `inits` (the init calls) and `car.place` moved into run-once sections
    (`once_sq`, `boot`), `car.mul` no longer copies a product it leaves in `mr`, and two of `update`'s tails
    are shared. Left, measured: the main code 23 bytes (13 in the autopilot build, which
    `tools/emulator-test.sh` builds), `EXTRA_CODE` up to `TOP_CODE` 1 (after the next item). The check for
    "on a way" in every frame with the wheel straight costs about 10 cycles.
  - Published before the copy (29 November 2026, with #165): a guess `video.ahead` got wrong (the diagonal
    copy, and the car stopped by a wall in one direction) left the pass the whole copy of the other way, and
    turning that copy round (`swap_pair`, about 16 lines): 315 lines in all on foot's long session. `follow`
    now publishes the frame before it copies when it starts before line 160 (`EARLY`, or from line 256 on,
    which reads as 0 on): the longest copy, about 191 lines, is then done before the city's first row is
    fetched (line 48 at the earliest) in the frame that shows that screen, as it goes a column at a time down
    every row. Later, it publishes after the copy, as before (a frame late if need be): published early from
    line 200, a copy was still going when the city was drawn, a torn picture in the viewer's tests. The
    car's and the viewer's long drives check every copy against that line (`copyInTime`, `tests/e2e/game.mjs`).
    `follow` checks both ways in one loop, for the room.
  - A timing edge (26 November 2026): `tests/e2e/screen.test.mjs`, "whatever is on the screen not shown ...",
    fails by one pixel (column 39, line 114) with about 15 more cycles in every frame with no heat (writing
    the border black in `police.watch` did it; 8 more did not). Keep the frames with no heat as they are, and
    look there first if that test fails after a change that adds work to every frame.
  - Zero page is full: it is used up to `$d7`, and up to `$df` in the city viewer's music build, whose tune
    has `$e0` on.
  - `$e0`-`$fe` (#195, 1 December 2026): the helicopter's (`heli_zp`, 19 bytes), then the arrow's
    (`arrow_zp`, 12), with 1 byte free (`src/main.asm`'s `.cerror`); unpack's `$f8`-`$ff` are free once it
    has run. The arrow's working for its sum once a round (`a_t` to `a_off`, 12 bytes) is on the car's
    `car.qx` to `car.mp` (`$66`-`$71`). That holds only while every user of those writes them before reading
    them, no interrupt touches them, and `arrow_round` calls nothing of the car's: check all three before
    sharing zero page again.
    New variables go in the panel screen's rows 0-20, which the video chip never shows (`.section bss`, from
    `$0400`, up to `$0640`): 1 byte is left there (measured 29 November 2026). From `$0640` to `$073f` is code
    (`.section panel_code`, `PANEL_CODE`: busted, its counter and its message, 26 November 2026, the owner's
    choice), copied there at start with the rest; `video.init` clears the panel screen but for that page. A
    test build with sixteen cars has its variables over it (it never has heat, which is what runs it). About
    2 bytes are left there (officers on foot took the rest; measured 29 November 2026). The gun's bullets are listed by the pickups' code (`pickups.in_view`), which saved
    about 45 bytes below the screens. (The status panel's money, heat, health and ammo are kept with its
    code, at `EXTRA_CODE`.)
  - The program file is packed (the owner's choice, with `$e000`): `tools/build-game.sh` assembles the game,
    packs what waits after the tiles (`src/waiting.asm`: the map, the code start copies up, the player's
    frames) with `tools/pack.mjs`, an LZ of literal runs and copies, and assembles it again with
    `PACKED=1`, where that part is assembled only for its labels and the packed bytes take its place. Both
    builds must put everything in the same place, which the script and the tests' `assemble` check: so the
    unpacker is assembled in both, and called only in the packed one. At start it moves the packed bytes to
    just past where they unpack to (`PACK_HOME`) and unpacks them from `city_map` up, in about half a second;
    while it does, all of memory is RAM, as the packed copy can reach into the I/O area's (up to `$e000`).
    The title page's code (`src/title-page.asm`, `.section title_code`) is in the file after the picture, at
    `TITLE_HOME` (the page past `program_end`, `$b200`), and runs from there: nothing writes over it before fire.
    `PACK_HOME` is the page past it (`$b300`), and the packed copy moved there reaches `$f80a`: about 2K are
    left before the interrupt vectors, the nearer of the two limits (the file ends at `$b299`, below the
    loader's `$be00`; measured after #123 took out the difficulty).
    The game file went from 33K to 25K (28K with the passers-by),
    and the music title build, which carries it, from 45K to 39K, well below the `$d000` it must LOAD under.
    Since the helicopter's body (29 November 2026) the test build without a tune ran 286 bytes past `$d000`:
    where the game's data starts right after the helicopter's rows, `src/title.asm` now carries as much of it
    as fits with them, below the tune (`EARLY`), and copies it first; it ends at `$cc01` with this.
    The tests build the game packed too (`tests/e2e/game.mjs`), and `tests/e2e/pack.test.mjs` checks the
    unpacking byte for byte.
- Sprite data must be where the video chip can see it, in the first 16K and not `$1000`-`$1fff`. Big Honk's
  eight frames are in the character set's characters 184-247 (`$3dc0`), after the tile characters, which
  `tools/assets.mjs` checks; there is no more room there for tiles without moving him. The player on foot's
  frames took the place of code, which moved up (see above); more sprites (police, people, an arm held out)
  will need more code moved the same way, or fewer frames.
- Bit 7 of a colour listed with `sprites.add`, or of sprite 0's (`frame.next_sc`), makes that sprite
  multicolour. All multicolour sprites share black and yellow (`foot.init` sets them), so a police officer's
  light blue, or skin, has to be a sprite's own colour.
- Getting in and out is one press of fire with the stick centred (`src/foot.asm` has the rule). That is my
  decision to confirm or change: the browser game has a key for it, and a C64 joystick has one button. It
  leaves fire with a direction, and fire held, free for the handbrake now and for fists and weapons later,
  but standing still by a car it will always mean "get in".
- Space is the second input, only at the wheel of a police car (its siren switch): CIA1 port A goes to output
  for the scan of row 7 and back to input after (`police.own_switch`). The tests press it as a port-1
  joystick's fire, which pulls the same line (`tests/e2e/vice.mjs`, `JOY.SPACE`).
- Sprites cannot be cut off part way down: switching one off only stops it starting, so a sprite carries on
  over the black band and the panel, and its fetches take cycles the split's timed writes need. So traffic is
  only shown while all of its sprite is above the band.
- 64tass counts anonymous labels (`+`, `-`) in the branch of an `.if`/`.else` that is not assembled. Don't let
  an anonymous branch cross an `.else`; use named labels (a macro called with a label has its own scope).
- The end-to-end tests compare VICE's actual picture with a model pixel by pixel, which is how the timing of
  the split was got right. Keep that for anything that draws.

**3. Sleazeburg128 (the Commodore 128 in C128 mode, just started)**

- What it is: `docs/ROADMAP.md`, "Sleazeburg128" (#173-#176). `make c128` builds `build/sleazeburg128.prg` and
  `build/sleazeburg128.d64` (one file, `sleazeburg 128`; `RUN"SLEAZEBURG 128"` in C128 mode). Its page is
  `site/c128/index.html`, published at `https://mselin.github.io/Sleazeburg64/c128/` by the same `pages` job.
- **One source.** The game is built with `-D C128=1` (`tools/build-game.sh`, `build/labels128.txt`), and
  `src/c128.asm` puts it behind a BASIC 7 line at `$1c01` (`2026 SYS 7181`) and a mover. The mover takes the
  machine below `$4000` (where `SYS` in BANK 15 can run it): `sei`, `$ff00 = $3e` (RAM bank 0 everywhere, I/O
  in: the C64's `$35`), the MMU's presets A `$3e`, B `$3f` (all RAM, the C64's `$34`), C `$7e` (bank 1 and I/O,
  for later), common RAM `$d506 = $04`, and `$01 = $34`. It copies itself to `$fe00` and the game image down to
  `$0801`, and starts it there as the C64's BASIC line would. From then on the game is the C64's.
- **The two memory configurations** are the macros `io_in` and `all_ram` (`src/c64.inc`), at every place the
  game wrote `$35` or `$34` to `$01`. On the C64 they are those two writes. On the C128 they are `sta $ff01` /
  `sta $ff02`, a write that loads a preset into `$ff00` whatever A holds, so A goes through (on the C64 it is left
  holding the value). Where the game reads the configuration back (`status.say`), it reads `MEMORY`
  (`src/main.asm`: `$ff00` or `$01`).
- **`$01` in C128 mode** maps no memory. Bit 0 picks the colour memory bank the processor sees, bit 1 the one the
  video chip shows, and bit 2 = 0 lets the video chip see the character ROM at `$1000`/`$9000`. The KERNAL leaves
  colour bank 1; `$34` gives bank 0 for both and no character ROM, and nothing in the game writes `$01` again.
- **`$ff00`-`$ff04` are the MMU in every configuration**, so nothing may be written or loaded there:
  - `TOP_CODE` (`$f300` up) has a hole: `src/waiting.asm` fills `$ff00`-`$ff04` with `.fill MMU_END - *` after
    `top_low` (which must end by `$ff00`: a `.cerror`), and `car_extra` comes after. Start copies `TOP_PAGES`
    whole pages up to `$ff00`, then the rest from `$ff05` (`lay_down`, `src/main.asm`). To make the part below
    `$ff00` fit, `car.grip_of`, `status.m18` and (C128 only) traffic's `lanes` and `colours` (into the car
    radio's page, `radio_data`, since size pass 2; `police.io_open` is in `radio_code`) moved; the C64 build's
    bytes in `TOP_CODE` are in another order for it, the same code. `top_low` has room from the label `top_gap`
    to `$ff00` (70 bytes at size pass 2), which `top_end`'s room past it does not show.
  - `COPY_END` (`$ff00`, or `$fffa` on the C64) is where what start copies, and the packed copy, must end. The
    packed copy's home is `PACK_HOME = (COPY_END - size) & $ff00`: it may overlap the end of where it unpacks to, as
    the unpacker writes there only once it has read all but about as many bytes (a `.cerror` checks the margin).
  - The title picture goes the other way round (`tools/picture.mjs`, `layout(koala, true)`; `title128.bin`):
    the bitmap at `$c000` and the screen and colours at `$e000`, as a bitmap at `$e000` would reach `$ff00`.
    It says 128 on the plaque for 64 (#181): `tools/logo128.mjs` draws it on the browser game's picture before
    it is made a bitmap (`picture.mjs ... c128`), and `tools/logo128.test.mjs` and the x128 test hold it.
  - The program file ends by `$ff00` too (`src/c128.asm`'s `.cerror`): a load there would land in the MMU.
- **Tests in x128** (`tests/e2e/c128.test.mjs`, `make test-c128`; `make e2e` runs it). `Vice.start(prg,
  { machine: 'c128' })` (`tests/e2e/vice.mjs`) runs x128 `-40col` with Commodore's C128 ROMs, fetched at test
  time from the VICE svn mirror at a pinned commit and checked by SHA-256 (`C128_ROMS`; never committed; there
  are no open ROMs for the C128). Every national KERNAL and character ROM flag points at the international ROMs,
  or x128 will not start. A joystick device in port 1 at start makes x128 boot C64 mode, so only port 2 is
  given, and `joystick()` refuses `JOY.SPACE` there. The display's offsets differ (x 32, y 36). The test checks
  the file (BASIC 7 at `$1c01`, ending by `$ff00`), the title picture pixel by pixel, that the machine stays in
  C128 mode (`$d505` bit 6 = 0) with `$ff00 = $3e`, and 100 frames of driving held to the C64's models
  (`play.mjs` `World`, made at the first `ready` after fire: one frame later and it is a frame behind). It saves
  `build/screenshot-c128-title.png` and `build/screenshot-c128.png`, which the page shows.
  A test also autostarts the published disk, as an emulator given it does: with `+drive8truedrive -virtualdev8`,
  VICE's virtual drive, as there is no 1571 ROM here (with true drive emulation and no drive ROM the C128 waits
  for the drive for ever, at `$e3ba` with the BASIC banner showing).
- **Play in the browser** (#200): `site/c128/play.html` runs the disk in EmulatorJS 4.2.3 with VICE's C128 core
  (`EJS_core = 'c128'`, `vice_x128`), all of it loaded from `https://cdn.emulatorjs.org/4.2.3/data/`. The owner's
  choice (1 December 2026), as the core has Commodore's C128 ROMs built in: never host EmulatorJS's cores or data
  here. `EJS_pathtodata` must be the CDN's folder, or its loader looks for the rest on our site. The core's
  defaults suit the game (PAL, joystick in port 2, 40 columns, autostart, a 1571, B fire = the X key), so the page
  sets none. Its code runs in the mselin.github.io origin, which the browser game's settings (`localStorage`)
  share. `tools/site.test.mjs` holds the page's settings and the workflow's copy; nothing here can run the page
  (the CDN answers 403 and a browser run was refused), so only the owner can try it.
- x128 is not x64sc's cycle-exact video chip (VICE 3.7.1 keeps the older core for it), so the timing tests stay
  on the C64 build. A real C128 must still confirm `$01`'s colour memory and character ROM bits.
- **For later**, from the research in x128 (29 November 2026; measured there, not on a real C128):
  - **RAM bank 1** (preset C, `$7e`) is the new room: 48K with the bottom 16K common (`$d506 = $07`), about 62K
    with 1K. Zero page is bank 0's in every configuration, so bank 1 code uses the game's own (the stack page was
    not tried). A bridge below `$4000`: `sta $ff03 / jsr x / sta $ff01 / rts`.
  - **Interrupts while bank 1 code runs**: the processor reads `$fffa`-`$ffff` from its current bank, so bank 1
    needs its own vectors, to a stub in common RAM that saves `$ff00`, writes `$ff01` and enters the game's
    handler (about 25 bytes and 40 cycles). A tune played from inside the bottom interrupt needs none of it.
  - **2 MHz** (`$d030` bit 0) only from the last drawn line to the first bad line, switched in the raster
    interrupts, never in cycle-counted code: from line 251 to 40 it gave about 5,800 cycles a frame (92 lines).
    A test must check `$d030` against the raster line: at 2 MHz x128 still draws normally.
  - **Colour memory** has a second bank (`$01` bits 0-1), so it could be double-buffered like the screens.
  - **The radio**: an ordinary SID tune took about 27 lines at worst (the Nemesis test tune), about 14 of the 92
    at 2 MHz. A player's zero page must be saved round each call (the game's is full), or given its own
    (`$d507`/`$d508`, not tried). (#176 did neither: its players keep their variables in bank 1, "Sleazeburg128's radio" below.) The tunes must be ones that may be shipped (`docs/ROADMAP.md`).
  - **Loading**: a 58,113-byte file (`$1c01`-`$feff`) loaded whole from a `.d64` in x128's true 1571. An
    autoboot sector (track 1 sector 0, `CBM`) could start it at power-on; one disk for both machines is open.
  - Not tried: CIA timers at 2 MHz; SID writes at 2 MHz; why a port 1 device sends x128 to C64 mode.

## What to do next

Milestone 1 (smooth scrolling, the raster split and the car) is done in the emulator. It decides whether the
port is practical, so trying it on the C64 and the C128D is still mine to do. Milestone 2 has started with
traffic, the sprite multiplexer and the player's car running into traffic. Next: the player on foot, and
getting in and out of cars. Sprites steal cycles on the lines they are on, so the split's timed writes and the
frame budget need checking as sprites are added: the pixel tests and the late-frame tests show both. The
issue "Play the C64 version in a browser with a WebAssembly build of VICE" is done in its first form:
VirtualC64 Web runs the program correctly, and CI publishes the tested program and a play page with GitHub
Pages after every merge to `main`, at
<https://mselin.github.io/Sleazeburg64/>; I have played it from there, on VirtualC64 Web's Open ROMs. See
`docs/BROWSER.md`.

### The two SID tunes: in test builds only

Decided: the two Rob Hubbard tunes are used in **test builds**, not in the published program.

- *Skate or Die (intro)*, 1987 Electronic Arts (https://www.hvsc.de/search?sid=139169), on the title
  screen. *Nemesis the Warlock*, 1987 Martech (https://www.hvsc.de/search?sid=130260), in the game until
  21 November 2026, when the game took `$e000`-`$f2ff`, where it plays from, for code (the owner's choice, to
  make room for pedestrians). The end-to-end tests still build a made-up tune into the city viewer.
- `make music` builds them; `make test-music` runs them in the emulator. See the README and `music/README.md`.
- **Rights.** The tune files are fetched from HVSC (www.hvsc.de: its c64.org addresses showed browsers another
  site's certificate from 11 December 2026, #241) into `.cache/` at build time and are never committed. The
  programs built with them are for my own machines and are not published; CI does not build them. Title,
  author and copyright are kept for every tune, both in `music/tunes.json` and on screen. The same goes for
  any tune that is ever stored in the repository as an asset.
- **Skate or Die (intro)** is an RSID tune with sampled sound. It takes over the interrupts and loads at
  `$1000`–`$5150`, right across the game, so the title screen is a separate program (`src/title.asm`) that
  moves the game into place on fire.
- **Nemesis the Warlock** is an ordinary PSID tune at `$e000`, called once a frame, about 27 raster lines at
  worst. It uses all three SID voices. The game no longer has room for it (above); a tune in the game again
  would need a smaller one, somewhere else, and frame time the game no longer has.
- **Not yet heard by anyone.** The emulator test only shows that both tunes produce sound. How they sound,
  and how the sampled drums in the title tune come out on a real 6581, is for me to check on hardware.

### Our own two tunes (#172)

The published C64 version has two tunes of our own and no others (my decision, 29 November 2026): SUNSET DRIVE
on the title page and NEON MILE on the car radio. Both are text files in `music/`, credited in
`music/README.md`. Sleazeburg128's radio of several tunes is #176.

- **SUNSET DRIVE**: `tools/tune.mjs` compiles it for `src/player.asm`, which plays it on the title picture
  before anything is unpacked, so it costs nothing in play.
- **NEON MILE**: its own smaller player, `src/radio.asm` (511 bytes of code in the city's characters 120-183,
  freed by keying tile characters by their pixels only; the tune and its 47 bytes of variables in the page at
  $4400, the old `char_colour`, which play never read). `tools/radio.mjs` compiles it and refuses what that
  player cannot do (filter, volume, pulse width or sweep, a wave of more than two entries, speed under 3).
- **When it plays**: at the end of the main loop, in the time a frame has left, unless that is in the `SKIP`
  lines before the bottom interrupt (225-249), where a frame of it could run into that interrupt; then the tune
  holds a frame. `tools/radio.mjs` works `SKIP` out from `MOST` (1,400 cycles; the dearest frame is 1,261):
  read on line 224 it has 1,446 cycles to the interrupt, on 225 1,383, less the panel's bad lines. Flat out the
  frames go by twos: one that colours the city mostly ends in 225-249, so the tune holds; one that copies the
  screen ends about line 249, and it plays after the interrupt. So it holds in about a third of the frames at
  heat 5 flat out (1,840 of 5,600 on 14 straight drives; 1,943 with the old 216-249) and a quarter at heat 3
  (1,427). Late frames are the same either way (#198). Holding by the tick (a cheap tick 2-4 plays nearer the
  interrupt) would hold a quarter at heat 5, but adds late frames: the owner's call (#232). Playing it from
  the bottom interrupt would make the copy frames late (their pass has no slack). The late-frame and
  frame-budget tests pass with it playing.
- **Sharing the SID**: the siren has voice 1, the helicopter's chop voice 2 and Big Honk voice 3. While one of
  them sounds the radio puts back only what that sound set up, and its own note there stays silent till its
  next. The siren's `quiet` used to gate voice 1 off every frame with no heat; it now does so only as the siren
  stops (`siren_off`). The volume is the siren's 15; the radio never writes it.
- **The panel**: in a car with no message, row 3 says `RADIO SID FM: NEON MILE` in light blue. The design's line
  scrolls when too long; this one fits in 23 characters, so it does not.
- **The paint shop's arrow** found a flaw the radio only exposed: a sprite fetched on line 216 can make the
  split's black band a pixel late. The arrow and its S now keep 16 pixels in from the bottom (the design's 10
  elsewhere), above the band, as every other sprite does.
- **Not yet heard on hardware**: I have a recording from VICE. How it sounds on a real 6581, with the siren
  over it, is for me to hear.

### Sleazeburg128's radio (#176)

Done in its first form on 1 December 2026, in VICE's x128 only.

- **What it plays**: three stations of our own (`music/stations.txt`), credited in `music/README.md`:
  - SID FM: NEON MILE and HARBOUR LIGHTS;
  - HONK GOLD: BACKHANDER BOOGIE;
  - KICKBACK FM: ELECTION NIGHT.

  The station names are ours, not the browser game's (those name HVSC composers). The keys are the browser
  game's: R the next station, N the next tune, M music off and on (there is no OFF station). Each station
  remembers its tune. A tune plays the fewest whole rounds that last a minute (`tuneLength`), then the
  station's next. A change of tune is a hard restart: a paused frame with the gates off and ADSR 0.
- **Where it lives**: `src/bank1.asm`, in RAM bank 1 from `BANK1_AT` (3 bytes into the bridge). It holds one
  copy of the player per tune, as the player addresses its tables absolutely. The player is `src/radio-player.asm`,
  shared with the C64's `src/radio.asm`: `BANK1` picks the C128's flags and `rts`.
  - At start, `c128.asm`'s `take` copies bank 1's part with `to_bank1`, a loop in common RAM at `$0300`: it
    reads in preset B, all RAM (so it reads under `$d000`), and writes in preset C, bank 1. The vectors at
    `$fffa`-`$ffff` are bank 0's there too, in the common RAM.
  - The file carries bank 1's part packed, in a stream of its own with counts and flags in bits
    (`tools/bitpack.mjs`, about a quarter smaller than `tools/pack.mjs`'s byte tokens on it): `to_bank1`
    copies it to the top of bank 1 under I/O and its `bank1_unpack` unpacks it to `BANK1_AT`.
    `tools/build-c128.sh` assembles the file twice to pack it. The C64's program keeps `tools/pack.mjs`.
  - `c128.asm`'s file now runs past `$d000`, and must end by `$ff00`.
- **The bridge**, `src/dial.asm`'s `radio`, in bank 0:
  - `irq` is called from the bottom interrupt in place of its `lda #1 / sta VIC_IRQ`: 3 bytes for 5, as the
    C128's main code had 0 free. It acknowledges the interrupt, gathers the flags and the keys pressed, goes
    into bank 1 with `sta $ff03` and comes back with `sta $ff01`.
  - `frame`, in a car, turns presses of R, N and M into `request`.
  - `idle` sets the panel's row 3 light blue and asks bank 1 for its words (`draw`).
- **The dial** is bank 1's (`bank1.asm`'s `dial`, since #175's hazard lights needed the room in bank 0): it
  applies the keys, moves to the next tune when one ends, and, asked, writes `RADIO <STATION>: <TITLE>` into
  the panel's row 3 (common RAM), after the tune and the driver assistance. It says whether the music is off
  for `idle`.
- **No zero page**: the players' variables are in bank 1.
- **Interrupts while bank 1 is in**: the bottom interrupt never runs `cli`, so no IRQ comes then. An NMI
  (RESTORE) returns at once.
- **Sharing the SID**: as the C64's radio, with voice 1 the siren, 2 the helicopter and 3 Big Honk.
- **Model and tests**:
  - `tools/radio.mjs` models it as `Radio128`, `Bank1` and `Dial` (`node --test tools/`).
  - `tests/e2e/radio128.test.mjs` (`make test-c128`, x128) holds the SID to the model every frame, with the
    keys, on foot and against the game's sounds. It also checks the panel, and that a drive has no late
    frame.
  - `tests/e2e/vice.mjs` reads and writes bank 1 as `ram01`.
- **The packing check**: `src/main.asm` checks the C128's packing only where the unpacked game reaches the
  packed copy. With `SPAWN=0` it had fired falsely, because 64tass wrapped the negative difference to 65721.
- **Not yet heard or run on a real C128**: 2 MHz in the border, bank 1, and how the tunes sound are for me to
  try on the C128D.

### Sleazeburg128's modern difficulty (#175)

Done on 2 December 2026, in VICE's x128 only, in eleven pull requests (#204, #206, #208, #210, #211, #213,
#216, #217, #221, #222, #223).

- **What it is**: the title page's DIFFICULTY line with its D key (classic where a visit starts). On modern:
  scooter riders for skaters; cursed driver assistance (anti-theft, lane assist and emergency braking) with
  their status lines; car alarms with their hazard lights; the 17 GAGGLE cameras. The setting is the riders'
  colour in zero page `$ff` (`RIDER_COL`): 13 on modern, 15 on classic. The C64 build has none of it, and its
  program file stays byte for byte as it was.
- **Where it lives**: RAM bank 1. `src/bank1.asm` includes `assist`, `alarm`, `cams` and `brakes`, braking
  last, as its init writes tables just after its own code (with the cameras after it, over their looks). The
  bottom interrupt calls it once a main-loop pass, through `src/dial.asm`'s bridge. Each file's header says how
  it works and where it differs from the browser game. The models (`tests/e2e/assist-model.mjs`,
  `brakes-model.mjs`, `cams-model.mjs`) hold it to that in `make test-c128`.
- **2 MHz in the border** (#207): the main loop goes on at 2 MHz from the bottom interrupt to `TOP_LINE`, as
  emergency braking's look ahead needs the time. `brakes.GUARD_LINE` (296), where a look gives up, is the main
  loop's budget: don't raise it to fit more in.
- **Bank 1 is carried packed** (#222), by `tools/bitpack.mjs`, and must fit: at #223, 17441 bytes packed to
  10066 (40 pages), with 1567 bytes left below `$ff00`. Braking's quarter squares are in bank 1's own RAM from
  `$2000` up to its code (`brakes.LOW`); `.cerror`s in `src/c128.asm` guard both.
- **The cameras' time**: looking closely at all 17 cameras every pass took 18-26 raster lines and made 19 late
  passes in 1500. Now `troubles` lists only the alarmed or down; sight rams only the camera it found (a car's
  reach, 13 pixels either way, lies in that camera's square alone: `tools/cams.test.mjs`); the tile box is
  looked at only while a player's bullet flies; and sight looks only at the 2-6 cameras whose squares reach the
  player's column of 256 pixels. That is 4-8 lines, with no late pass in 1500 (measured in x128).
- **Where the cameras differ from the browser game** (`src/cams.asm`'s header): speed is the car's forward
  speed, without the slide; ramming takes the sedan's box whatever the car; a bullet is looked for once a pass,
  and one spent on a passer-by first is gone; the tampering line is said at once, over the others.
- **A new game after jail puts the cameras back up** (#223, with #219's fresh city): every camera up and working,
  none flashing, a line free at once, as the browser game's new game places them afresh; the cameras' clock goes
  on, as the browser's does. `police.jail_io` stores $ff at CAMS_FRESH ($07ff, the never-shown last byte of the
  helicopter's fifth frame, in the common RAM); bank 1's next entry sees it before the driver assistance and calls
  `assist.afresh` (#225: the player is in the start's car, so the last car's driver assistance, lane assist's hands
  on the wheel and alarm go), which goes on to `cams.renew`, which clears it.
- **Still to check**: by ear, the alarm, the chime, the beeps and the cameras' warble (#212); by eye, the hazard
  lights (#215) and the cameras, up, flashing and down (#218); all of it on the C128D. (Getting out just after
  a screen swap, #205, is in time: Frame budget.)

## Setting up the environment

```bash
apt-get update && apt-get install -y 64tass vice xvfb
```

- Ubuntu's VICE package has no Commodore ROMs (copyrighted). The tests fetch the C64 ones into `.cache/`
  from the VICE project's own repository (https://github.com/VICE-Team/svn-mirror) at a fixed commit and
  check their SHA-256 (`tools/vice-lib.sh`,
  `tests/e2e/vice.mjs`), and run `x64sc` under `xvfb-run`. `VICE_ROMS=open` uses the MEGA65 Open ROMs
  instead. Do not commit ROMs.
- Emulator screenshots can be used to check graphics. An assistant cannot hear the SID or feel the controls,
  and should say so rather than guess.
- Network access may be restricted. The cloud environment allows the HVSC hosts (`www.hvsc.de`, from which
  `make music` fetches its two tunes, and `hvsc.de`, `hvsc.c64.org`, `www.hvsc.c64.org`) and `mselin.github.io`,
  and its setup script installs the packages above. GitHub raw files were reachable too; other hosts may not be.

## How I like to work

- Work on a branch and open a pull request. An assistant may merge its own pull request without asking once
  CI has passed on its latest commit. The exceptions, where it says so in the pull request and waits for me:
  a change that can only be judged by eye, ear or on real hardware (how something sounds, feels or looks on
  a real machine), a decision that is mine to make, and anything touching rights or licences.
- Every change comes with tests that would catch it breaking. For the C64 program that means the end-to-end
  tests in `tests/e2e/`, which run it in VICE. A pull request that weakens, skips or deletes a test to get
  CI green is not mergeable without me.
- Report honestly: what was tested, what was not, and what could not be verified. Do not claim something works
  on real hardware or sounds right without it having been tried there.
- Lead with the result, keep it short, and flag decisions that are mine to make.
- Commit messages and pull request descriptions should explain what changed and why. A commit an assistant
  helped with ends with a `Co-Authored-By:` line that names the model. That line is the only place for it: no
  AI model names in the rest of the message, in pull request descriptions, or in code.
- I own a C64 and a C128D and will test `.prg` files on real hardware. Target PAL.
- I care about security and tidy DevOps: CI on every repo, no secrets in repos, pinned or minimal dependencies.

## Changes to these rules

- **2026-11-19.** The commit rule used to say "No AI model names in commits or code". Changed at my request:
  the `Co-Authored-By:` line of a commit now names the model, and the ban covers everything else.
- **2026-11-19.** Merging used to wait for my word every time. Changed at my request, now that end-to-end
  tests run in CI: an assistant may merge its own pull request once CI is green, with the exceptions listed
  under "How I like to work".
- **2026-11-20.** The tests used the open-source Open ROMs because the Commodore ones are copyrighted. At
  my request they now fetch the Commodore C64 ROMs at test time, from the VICE project's own repository (the
  same files as in asig/vice-roms, which I suggested first). They stay out of both
  repositories and are never published; a page playing the game in a browser would still use the Open ROMs.

## Open threads

- **Sleazeburg128 in the browser (#200):** the play page loads EmulatorJS from its own site, which could not be
  reached or run from the assistant's environment. For me to try: that it loads, the title picture comes up, the
  cursor keys and X steer and fire, and the touch pad on my phone.

- **Phone audio (browser game):** choppy on my Pixel 10 Pro with GrapheneOS. The likely cause is Vanadium
  running WebAssembly without JIT. The game now has an economy mode and a "SID player" load figure on its
  information page (press I). I have not yet reported what that figure shows on the phone.
- **Balance (browser game):** I am happy with the difficulty. Do not retune it unasked.
- **C64 on real hardware:** the smooth scrolling and the split have only run in VICE (x64sc, cycle exact). I
  have not yet tried them on my C64 and C128D.
- **Getting in and out with one button (C64):** fire with the stick centred. Mine to try and to confirm or
  change; see "Commodore 64 port" above.
- **The walk (C64):** the player's legs follow the browser game's nine steps a second, a new pose almost every
  frame. Whether that reads as walking or as a blur on a real screen is for me to see.

## Don't

- Don't commit copyrighted SID tunes or Commodore ROMs to either repository, and don't publish a program or
  recording that contains the tunes (`build/sleazeburg64-music.prg`, `build/sleazeburg64-ingame.prg`,
  `build/sound-*.wav`), or anything that contains the Commodore ROMs (CI's artifacts hold only this program,
  screenshots and logs). EmulatorJS's cores carry them too: the C128 play page loads EmulatorJS from its own site.
- Don't rename or rebrand the game after any existing commercial game.
- Don't push to `main` in either repo except through a merged pull request.

What was tried and failed in earlier work, so nobody retries it:

- Counting the hardware sprites down (7 to 1) without changing `sprites.used` (which switches sprites on):
  with fewer than seven listed the wrong ones were on, and every such picture failed. Change both together.
- The first room.sh printed nothing when the build had errors (64tass stops before warnings): it now turns
  the checks into warnings. Lines with `?` (car.asm's ternary check) are left as they are.
- x128 started with joysticks on both ports booted in C64 mode: give it port 2 only (`tests/e2e/vice.mjs`).
- Making the models' World at fire left it a frame behind the C128 game: make it at the first `ready` after fire.
- Putting a new label (`way`) on a line that was an anonymous `+` moved the target of an earlier `bpl +`:
  every forward turn went wrong. Name the branch's target instead (`bpl way`).
- The helicopter's ring lagged a pixel behind while the window moved: `pickups.in_view` measures from
  `traffic.cx`/`cy`, set only in `traffic.show` (after the ring is listed) and used as scratch by
  `police.make_lit`. `heli.corner` works the corner out itself. Making `traffic.show` call a shared corner
  routine put what waits after the map 1 byte over, and costs every frame 12 cycles: don't.
- `pass()` does not compare the sprites' list, only the pictures do: a wrong `sprites.n` showed up only as a
  late frame. In the middle of the city the helicopter starts out of view; at the top (200, 24) it does not.
- A branch "always" after `adc` (`bcc` then fall through) was not always: the leaving code fell into the
  following code going up. Check the carry on both ways.
- The title with the game (`make music`) must end by $d000 (LOAD stops there): watch it when the program file grows; check with `src/title.asm`'s `.cerror` turned to a `.warn` of `*`. The helicopter's rows
  ($3748-$37f1) now wait in the title screen's room below its tune (about 1.4 KB left). Skipping zero runs
  fails: the music test compares the moved game whole, and `ARROW_FRAME` relies on its zeros. So since car damage
  (#267) the code's and the frames' zeros wait there as counts (`squeezed`) and are written again as the game is
  moved, which saves about 1000 bytes. 555 bytes are left with the whole game.
- 64tass `--labels` writes only labels outside blocks: `src/title.asm` cannot see `heli.*`, so main.asm has
  `heli_rows` (and the viewer build its own).
- Room in `low_more`: data costs the same anywhere, so a table moved to `low_code` frees its bytes (PR 6).
- Ramming's code in `TOP_CODE` or `car_extra`: both are in the waiting image, which is full (and `TOP` had
  8 bytes). It went to `low_code` / `low_more`. `ram` as a label clashes with `RAM`.
- The busted and wasted tests hung after `status.init` moved out: they wrote `bcd(7)` (3 bytes) to the one-byte
  `status.ammo`, and the third byte, past `status.knife`, is now `status.say` (it was the spent `init`). They
  write one byte now (`tests/e2e/police.test.mjs`). Write a variable's own size only.
- A `.dsection` declared inside a `.section` is that section's child: `.section once_msg` alone is "not
  defined"; nest it in `.section tile_room1`. A dotted section name is a syntax error.
- Two colour routines (3c1fa91): 20 raster lines too slow, 3 late frames. Do not retry for room.
- Turning copies the right way round in spare time (`ahead`'s `none`) would save the miss 16 lines: 45 bytes,
  and EXTRA+late had 11.
- `TOP` really has 4 bytes (a 400-byte fill test overflowed it); zero page is full to `$df`. Branches cannot
  cross between sections in different rooms: glue pieces with `jmp`.
- A store to `$00ff,x` is a zero-page store that wraps round in page 0: it overwrote the CPU port at start.
  Copying into the stack page needs `sta @w` (`src/main.asm`, `lay_down`).
- Code waiting after the map must end before `HIGH_CODE` (what start runs once included): once it did not, and
  copying the code up wrote over `car.init` before it ran (the check in `src/waiting.asm` now covers it).
- Writing the border black in every frame with no heat broke the timing-tight screen test (above).
- 64tass labels are case-insensitive: a constant and a label of the same letters clash (`GET_OUT`/`get_out`,
  `WINDOW`/`window`, `pace`, `down`, `px`). Macros' names clash with labels too (`put`, `gate`).
- `status.digit` in `HIGH_CODE`: the build with sixteen cars (traffic tests) overflowed it by 18 bytes.
- Code under the I/O area must not call `crime` / `status.add_heat`: that is a second `io_gate`, whose
  return switches the I/O area back in under the caller, and the program hung. Use `status.heat_a`.
- No walls touch the roads (pavement between), and the car cannot be put within 8 px of the map's edge: the
  wall case of the push test is on the pavement by a building (330, 41), wall from y 48.
- An interrupt comes with decimal mode as the main loop has it, and the 6510 does not clear it: `sprites.mux`'s
  line + 2 came out as `$10` from line `$a8` on, and the rest of the frame's interrupts were lost. The interrupts that
  count (`frame.bottom`, `sprites.mux`) start with `cld`; a new one that adds or subtracts must too.
- 64tass's `size(label)` is the size of the label's own line only, not of the lines after it.
