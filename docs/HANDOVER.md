# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 29 November 2026: "do the spin

Also remove modern version, only classic version should stay with c64.

However begin work for c128 version, which should have modern and classic modes. Also c128 version should have
a radio with different tunes, where c64 version will have only title page tune, and car radio tune."

And then: "Also add links etc. to c128 version to mselin github profile and mselin.github.io page, as well as to
the Sleazeburg64 page. c128 version should be called Sleazeburg128"

Then: "Have the car sprites and people sprites changed in size? Also police cars didn't look like police cars
yet, and sirens weren't blaring, nor red/blue lights blinking."

## Plan

1. PR 9-18 (#152-#168): merged; the last were settling (#167) and the flooding check in car tests (#168).
2. PR 19 (closes #46's spin): free memory, then spin after a crash by the design's "Spin" (Car against car).
   Check: 9 builds fit; car model and test; full `make test`; CI. Status: started.
3. Modern on the C64: already out of the code (#123; `grep -i modern` finds only ROADMAP). Tidy the ROADMAP's
   modern notes into the C128 section. Check: grep. Status: to do (with step 4).
4. PR 20 (docs): ROADMAP section and issues for the C128 version (classic and modern, a radio of tunes) and the
   C64's two tunes (title, car radio). Check: every new item has an issue. Status: to do.
5. PR 21: a first Sleazeburg128 build that boots in C128 mode under x128, with a test, and its page on this
   repository's site (`site/`, linked from the Sleazeburg64 page). Check: CI, page deployed. Status: research by
   a subagent (docs/handover/c128.md).
6. Links to Sleazeburg128: mselin/mselin's README (profile) and mselin/mselin.github.io (`index.html` card,
   `README.md` table), each a PR there on branch claude/confident-euler-70sqzi (both reset to origin/main).
   Check: PRs merged. Status: to do, after PR 21's page exists. Decision: Sleazeburg128 lives in this
   repository (no new repository can be made from here); its page is `https://mselin.github.io/Sleazeburg64/c128/`.
7. The owner's police question. Sizes: changed by #126 (d63c8b0, 28 Nov: car 19×10 → 20×11, people 1/1.2).
   The police car's own picture (#126 asked for a bar cut into the roof and a body pattern) was never made: a new
   issue. Siren and lights in a real chase: checked in VICE by a subagent (docs/handover/police-check.md).
   Check: issue opened; findings answered. Status: answered in part; check running.

## Established

- **Where the rules come from.** The game's rules and look: `specs/design.md` in mselin/gta-c64, read as
  `git show origin/main:specs/design.md` (never changed from here: `.claude/CLAUDE.md`, "Stay in this
  repository"). Unclear or missing there: say so in an issue there. The two opened from here, mselin/gta-c64#108
  (officers' pace and arrest on foot) and #111 (the share of patrol cars), are answered by mselin/gta-c64#116
  (merged): officers walk at 47 × PERSON and arrest within 7 × PERSON; patrols are 7 % of traffic. At the C64's
  scale 1, `people.COP_PACE` (47 px/s) and `police.ARREST` (7) match; the patrol share is PR 7.
- **"The design doc" in the protocol.** Its finishing step moves lasting decisions into the design doc, but
  sessions here may not change mselin/gta-c64's `specs/design.md` (`.claude/CLAUDE.md`). Here they go into
  `docs/ROADMAP.md` (how the C64 does it, where it differs) and `docs/NOTES.md` (memory, tools, threads); a
  design gap goes to an issue in mselin/gta-c64.
- **Merging.** Branch, pull request, merge commit once every check passes, without asking; behind `main`: merge
  `main` in and wait again (`.claude/CLAUDE.md`). CI: `.github/workflows/build.yml`, checks `build` and
  `All checks passed`.
- **Testing.** `make test` runs everything in VICE (x64sc) with JavaScript models held to the program frame by
  frame (`tests/e2e/play.mjs` `World`, `pass()`); about 25 minutes. Last full run (29 November 2026, PR 14): 176 pass, tools 27 pass.
- **Memory is the constraint.** The map of it, and what is left where, is in `docs/NOTES.md` ("Commodore 64
  port"). Since 27 November 2026, code that runs now and then lives under the I/O area (`$d000`-`$dfff`) and
  runs through `io_gate` (`src/main.asm`), interrupts off; the panel's messages are there too
  (`status.say` copies one out). Code run every frame must fit the small gaps (`HIGH_CODE`, tile rooms, the
  stack page, `low_code`).
- **Frame time.** One screen test (`tests/e2e/screen.test.mjs`, "whatever is on the screen not shown") fails
  with about 15 more cycles in every frame with no heat: keep such frames as they are.
- **Done on the roadmap** (see `docs/ROADMAP.md` for each): the city, scrolling, the car, the panel, traffic and
  the multiplexer, the player on foot, passers-by and scooter riders, water, Big Honk, pickups and drops, the
  knife and the gun, heat, the police (chase, siren and its sound, busted, officers on foot who shoot and radio for backup, the
  stolen police car, patrol cars, the pavement, the paint shop), hurt and wasted, the BUSTED and FLATLINED
  banners, the title page and the disk loader, the play page.
- **Space for the siren switch.** The C64 reads only joystick port 2, and fire is getting in and out and the
  handbrake, so the browser's horn button is Space here: read once a frame only while in a police car, with
  CIA1's port A set to output for the scan and back to input after (`src/title.asm` leaves it input).
- **Part 3 as built.** Voice 2 ($d407-): `foot.init` sets freq hi and AD to 7 (YELLOW), `spawn2` SR to 0/1;
  `heli.chop` (in `police_high`, from `corner_y`) writes control $80 | ((clock & 2) >> 1) each frame it is about.
  A test that stops at a label mid-frame must `pass()` once with the same joystick before changing it, and
  extra frames early in the overhead test shift the drift: the chop check is at its end.
- **Part 2 as built.** Frames in `heli_frames` (`src/waiting.asm`): rotor at `$0300`/`$0340` (12, 13, hires
  LIGHT_GREY), body E/W `$0380`/`$03c0` (14, 15, multicolour BLUE), body N/S at `NS` = `$07c0` (31), turned
  over row by row (`heli.face`) when it turns round; `NS+7` bit 7 set = faces south. Rotor and body listed at
  in_view offset -14, rotor first; ring only at heat 5. To fit: `MORE_CODE` `$c8d1`, `each`'s tail in
  `heli_more`, `heli_a` raised from the program's end, packed copy at `PACK_HOME` (after what is unpacked).
  `pickups.in_view` had a carry slip with negative `mid_hi` (1 px low): fixed. Room left: see `docs/NOTES.md`.
- **The late frame** (foot, frame 118, a 315-line copy): `follow` publishes before the copy if it starts
  before line 160 (`EARLY`), else after it; `copyInTime` (tests/e2e/game.mjs) checks it. NOTES has it.
- **Not tried on real hardware:** everything C64 has run only in VICE. The owner tests on a C64 and a C128D.

## Changes

- Uncommitted until now, on claude/confident-euler-70sqzi: `io_gate` shares `police.io_open`/`io_close`
  (low_code) and `people.car_io` uses `io_gate_fast` (`src/main.asm`), for room. Not yet run through `make test`.
- PR 18 (#168) and PR 17 (#167): merged (the flood check in car tests; the car settles).

## Verification

- Gate change: 9 builds fit (`bash /tmp/claude-0/builds.sh`); full `make test` still to run (+15 cycles a call).
- PR 17: full `make test` 27 + 179 pass. Unverified anywhere: real hardware (owner's); sounds only as registers.

## Dead ends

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
  instead fails: the music test compares the moved game whole, and `ARROW_FRAME` relies on its zeros.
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

## Next

Read `src/car.asm` steer/settle and `tests/e2e/car-model.mjs`'s bounce; find where `spin` is set at a traffic
hit (`look` → `traffic.hit`) and where it decays and turns `angle` each frame; find room (above).

## Subagent files

- `docs/handover/c128.md`: C128 research (boot, x128 in tests, memory, modes); running.
- `docs/handover/police-check.md`: a chase in VICE, siren recorded to WAV, lights in pictures; running.
