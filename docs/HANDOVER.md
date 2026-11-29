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

1. PR 9, the helicopter part 1 (mselin/Sleazeburg64#152): merged. PR 10, room for part 2 (#154): merged.
2. PR 11, a fix to part 1: at heat 5 with the helicopter out of view, `heli.light` took one off `sprites.n`
   (0 became 255: nothing listed, the sort ran on 255 and every frame was late). Check: the new police test
   ("coming at heat 5 while out of view") fails without the fix and passes with it (done); 9 builds (done);
   full `make test`, CI, merge. Status: verifying.
3. PR 12, part 2 (closes #153): the body and the rotor, laid out below (Established). Check: heli-model and
   police tests, 9 builds, full `make test`. Then part 3, the chop sound.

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
  frame (`tests/e2e/play.mjs` `World`, `pass()`); about 25 minutes. Last full run (29 November 2026, PR 10): 175 pass, tools 27 pass.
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
- **Part 2's plan (not built yet).** Frames: rotor "+" `$0300` (pointer 12), rotor "×" `$0340` (13), body E
  `$0380` (14), body W `$03c0` (15), body N/S `$07c0` (31: screen `$0400`'s row 24, hidden, and its unused
  sprite pointers; frame bytes 54-63 zero), turned over in place when the facing changes between N and S. The
  data (320 bytes) waits after `late_image` (`src/waiting.asm`) and two `raised` entries copy it, before
  `high_image`: one page to `$0300`, one page from 64 bytes on to `$0700` (its first `$c0` bytes are written
  over by the panel's page and video.init). `PANEL_CLEARED` becomes `$80` (`src/video.asm:27`). Each entry costs
  5 bytes of `boot`, which only `heli_a`'s 17 bytes of room after it absorb. The rotor (hires, LIGHT_GREY) and
  the body (multicolour, BLUE) are listed in `heli.light` at in_view offset -14, the rotor first (drawn on top).
  Facing every 8 frames from the change in `h` (zero page `$ee`-`$f7` is free); leaving, by the sign of `fs`.
  Runtime code wanted: about 90-100 bytes, in pieces: rooms in the default build are `low_code` 11 (autopilot 1:
  don't), `low_more` 9, `more` 8, `io_more` 19, `high` 17, `heli_a` 17, `heli_b2` 7, tile rooms 3/5/6 6 each,
  room 4 3, `gap` 3, the stack 2 (+32 with `STACK_KEPT` 32; police.test.mjs checks `stack_end <= 0x1c0`), `io_code`
  and `late` 0, `once_basic` 8, `late_once` 4. Boot itself is full.
- **Not tried on real hardware:** everything C64 has run only in VICE. The owner tests on a C64 and a C128D.

## Changes

- PR 11 (branch `claude/confident-euler-70sqzi`): `src/heli.asm` (`light`: out of view at heat 5, `beq done`),
  `tests/e2e/police.test.mjs` (the new test).
- Before: PR 10 (#154), PR 9 (#152), #150, #148.

## Verification

- PR 11: the four helicopter tests pass; the new one fails on the old code; 9 builds pass. Full `make test`:
  running (`/tmp/claude-0/full.log`). CI: pending.
- PR 10: full `make test` passed (emulator tests 175, tools 27); CI green; merged as 40dddaa.
- Unverified anywhere: the C64 program on real hardware (owner's to try).

## Dead ends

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
- `low_code` holds 11 bytes in the default build and 1 in the autopilot one (`tools/emulator-test.sh`, last step of `make test`): do not put code there.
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

Once the full `make test` passes: commit, push, open PR 11 (the fix), wait for CI, merge. Then PR 12, part 2,
as planned under Established.

## Subagent files

None.
