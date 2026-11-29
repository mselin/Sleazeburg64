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

1. PR 5 (ramming is a crime): merged, mselin/Sleazeburg64#144.
2. PR 6 (a shot that hits a police car is 5 heat): merged, mselin/Sleazeburg64#146.
3. PR 7 (patrol cars 7 % of traffic, mselin/Sleazeburg64#147): `police.new_car` rolls a fourth random byte
   below `ON_PATROL` (18). The new random sequence showed an old bug: passers-by go when far off only in
   frames with time to spare, and at full speed there are none, so CI failed ("nobody far off stays").
   Fix: in a frame that moves the screen (not colour memory) `people.update` looks at one of them by turns
   (`by_turns`) and drops them if far off; `people-model.mjs` `step(..., moves)` the same. Check: 9 builds,
   people and traffic tests, full `make test`, CI. Status: in progress.
4. Then police ramming from heat 3: make room first (see Next).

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
  frame (`tests/e2e/play.mjs` `World`, `pass()`); about 25 minutes. Last full run (28 November 2026, PR 6): 170 pass, tools 27 pass.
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
- **Not tried on real hardware:** everything C64 has run only in VICE. The owner tests on a C64 and a C128D.

## Changes

- PR 7 (mselin/Sleazeburg64#148, branch `claude/confident-euler-70sqzi`): `src/police.asm` (`ON_PATROL`,
  `new_car`), `tests/e2e/traffic-model.mjs` (`trySpawn` rolls the fourth byte), `src/people.asm` (`update`,
  `by_turns`), `tests/e2e/people-model.mjs`, `play.mjs`, `traffic.test.mjs`, `docs/ROADMAP.md`.
- PR 6 (mselin/Sleazeburg64#146, merged); before: #144, #142.

## Verification

- PR 7: 9 builds assemble (`extra` 176 free, was 210). First CI and full run: 169/170, the people far-off
  test (fixed above). People and traffic tests after the fix: running. Full `make test` again: not yet.
  `-D CROWD=0` does not assemble (police frames' `.cerror`), on `main` too: not from this PR.
- PR 6: full `make test` (28 November 2026): 170 pass, tools 27 pass; CI green.
- Unverified anywhere: the C64 program on real hardware (owner's to try).

## Dead ends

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
- `low_code` holds only about 6 bytes in the default build and fewer in the autopilot one (`tools/emulator-test.sh`, last step of `make test`): do not put code there.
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

PR 7: when the traffic and police tests pass, commit, PR (closes #147), full `make test`, merge when green.
Then police ramming from heat 3 (design "Ramming, from heat 3", mselin/gta-c64#119/#121). The traffic here is
lane-bound and only overlaps the player's car, so it first needs traffic pushing into the player's car; and room first
(`low_code` 10 bytes in the autopilot build, `low_more` 2, the waiting image full); look for code to move under
the I/O area. Jobs wait on mselin/gta-c64#117.

## Subagent files

None.
