# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

"continue with implementation": the next roadmap items, each on a branch, merged when green.

## Plan

1. PR 9-16 (#152-#164): merged; the last was Big Honk's honk (#163).
2. PR 17 (closes #165): the car settles onto a street's line. Room made in the main code (NOTES "Settling").
   Check: 9 builds fit; car tests pass (15); full `make test`; CI. Status: late frame fixed (below); car,
   viewer and foot tests, then `make test`, then the PR.
3. Then the next roadmap item that fits, or #166 (car tests and the water, south-east of the top street).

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
- **The late frame in foot's long session** (frame 118): the look-ahead (`video.ahead`) made the diagonal
  copy, the car was stopped by a wall in y, so `follow` made the whole right-hand copy and turned it round
  (`swap_pair`): about 175 lines, 315 in all. Fix: `follow` publishes before the copy if it starts before line
  160 (`EARLY`), else after it; always early, a copy from line 200 tore the viewer's picture. `copyInTime`
  (tests/e2e/game.mjs) checks a copy the bottom interrupt overtook ends before line 48. NOTES has it.
- **Not tried on real hardware:** everything C64 has run only in VICE. The owner tests on a C64 and a C128D.

## Changes

- PR 17 (branch `claude/confident-euler-70sqzi`): `src/car.asm` (`settle`, `steer`'s straight-wheel check,
  `place` into `boot`, `mul` into `mr`, shared `less`), `src/main.asm` (`inits` in `once_sq`),
  `tests/e2e/car-model.mjs` (the settle), `tests/e2e/car.test.mjs` (one test), ROADMAP, NOTES;
  `src/video.asm` (`follow` publishes, early if it can; one loop for both ways), `src/main.asm`,
  `src/police.asm` (no `frame.publish` after it), `tests/e2e/game.mjs` (`copyInTime`), car and viewer tests.
- Before: PR 16 (#164), PR 15 (#161).

## Verification

- PR 17: 9 builds fit (main code 23 free, 13 in autopilot; EXTRA+late 1); longest copy after an early publish
  157 lines (car), 143 (viewer). Full `make test` (before the fix): 1 fail, foot's long session, frame 118.
- Unverified anywhere: the C64 program on real hardware (owner's to try); sounds only as register values.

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
- The panel's messages longer than 40 characters scroll: test them with `includes()`, not `startsWith()`.
- The first frame after `putOnFoot` redraws the window and is late: count late frames from after it.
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
- `ARROW_FRAME` cannot hold run-once code: `arrow_copy` writes only 22 bytes and relies on zeros.
- People at 1/1.2 with the old shapes: the face vanished (front and back alike) and the half strides
  merged on diagonals (24 of 42 frames distinct). Fixed by the face from x > 1 and strides ±0.75.
- Two colour routines (3c1fa91): 20 raster lines too slow, 3 late frames. Do not retry for room.
- Room: `low_code` 23 bytes, 13 in the autopilot build (`make test`'s last step); EXTRA+late 1.
- Turning copies the right way round in spare time (`ahead`'s `none`) would save the miss 16 lines: 45 bytes,
  and EXTRA+late had 11.
- Lane assist as a detour in every frame (`wheel` round steer, `lane` round anti): 27 cycles, a late frame.
- `TOP` really has 4 bytes (a 400-byte fill test overflowed it); zero page is full to `$df`. Branches cannot
  cross between sections in different rooms: glue pieces with `jmp`.
- A store to `$00ff,x` is a zero-page store that wraps round in page 0: it overwrote the CPU port at start.
  Copying into the stack page needs `sta @w` (`src/main.asm`, `lay_down`).
- Code waiting after the map must end before `HIGH_CODE` (what start runs once included): once it did not, and
  copying the code up wrote over `car.init` before it ran (the check in `src/waiting.asm` now covers it).
- Writing the border black in every frame with no heat broke the timing-tight screen test (above).
- 64tass labels are case-insensitive: a constant and a label of the same letters clash (`GET_OUT`/`get_out`,
  `WINDOW`/`window`, `pace`, `down`, `px`). Macros' names clash with labels too (`put`, `gate`).
- The size check for the tile rooms names the table (0-6), not the room (1-6).
- `ARROW_FRAME` at `$2500` (after the passers-by's frames): that is their 21st, lying-down frame, and clearing
  it broke the picture tests. It is at `$0f40` now.
- `paint_near` ends in `arrow_round`, which uses X: the caller in `look_each` set X before the call and
  stored it after, so `turn` became $ff. It now loads X after the call.
- `status.digit` in `HIGH_CODE`: the build with sixteen cars (traffic tests) overflowed it by 18 bytes.
- Code under the I/O area must not call `crime` / `status.add_heat`: that is a second `io_gate`, whose
  return switches the I/O area back in under the caller, and the program hung. Use `status.heat_a`.
- No walls touch the roads (pavement between), and the car cannot be put within 8 px of the map's edge: the
  wall case of the push test is on the pavement by a building (330, 41), wall from y 48.
- The pickups tests ran someone over 10 px ahead of the car's middle, within the reach of their drop (11), so
  the car took it at once; they now hit them at 12 (`tests/e2e/pickups.test.mjs`, `runOver`).

## Next

Open PR 17 once `make test` passes; merge when green; then reset the branch to `main` and pick the next
roadmap item, or #166. Constants outside a `.block` are global: watch for `-Wshadow`.

## Subagent files

None.
