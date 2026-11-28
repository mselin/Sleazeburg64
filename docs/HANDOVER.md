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

1. PR R (room for the switch): merged, mselin/Sleazeburg64#136.
2. PR 1 (police lights, per car): merged, mselin/Sleazeburg64#137.
3. PR 2 (the player's switch): Space at the wheel of a police car switches it (`police.mine_on`,
   `police.own_switch`), the two messages (MSG 19, 20), the siren wails at any heat for it, kept when the
   player gets out (the car left is wreck 2 with `lit_on` set; at heat 0 it goes off). Check: 9 builds,
   `police.test.mjs`, full `make test`, CI. Status: in progress.

## Established

- **Where the rules come from.** The game's rules and look: `specs/design.md` in mselin/gta-c64, read as
  `git show origin/main:specs/design.md` (never changed from here: `.claude/CLAUDE.md`, "Stay in this
  repository"). Unclear or missing there: say so in an issue there. The two opened from here, mselin/gta-c64#108
  (officers' pace and arrest on foot) and #111 (the share of patrol cars), are answered by mselin/gta-c64#116
  (open on 27 November 2026): officers walk at 47 × PERSON and arrest within 7 × PERSON; patrols are 7 % of
  traffic. Check the C64 values against it once it merges.
- **"The design doc" in the protocol.** Its finishing step moves lasting decisions into the design doc, but
  sessions here may not change mselin/gta-c64's `specs/design.md` (`.claude/CLAUDE.md`). Here they go into
  `docs/ROADMAP.md` (how the C64 does it, where it differs) and `docs/NOTES.md` (memory, tools, threads); a
  design gap goes to an issue in mselin/gta-c64.
- **Merging.** Branch, pull request, merge commit once every check passes, without asking; behind `main`: merge
  `main` in and wait again (`.claude/CLAUDE.md`). CI: `.github/workflows/build.yml`, checks `build` and
  `All checks passed`.
- **Testing.** `make test` runs everything in VICE (x64sc) with JavaScript models held to the program frame by
  frame (`tests/e2e/play.mjs` `World`, `pass()`); about 25 minutes. Last full run (28 November 2026, PR 2): 166 pass, tools 27 pass.
- **Memory is the constraint.** The map of it, and what is left where, is in `docs/NOTES.md` ("Commodore 64
  port"). Since 27 November 2026, code that runs now and then lives under the I/O area (`$d000`-`$dfff`) and
  runs through `io_gate` (`src/main.asm`), interrupts off; the panel's messages are there too
  (`status.say` copies one out). Code run every frame must fit the small gaps (`HIGH_CODE`, tile rooms, the
  stack page, `low_code`).
- **Frame time.** One screen test (`tests/e2e/screen.test.mjs`, "whatever is on the screen not shown") fails
  with about 15 more cycles in every frame with no heat: keep such frames as they are.
- **Done on the roadmap** (see `docs/ROADMAP.md` for each): the city, scrolling, the car, the panel, traffic and
  the multiplexer, the player on foot, passers-by and scooter riders, water, Big Honk, pickups and drops, the
  knife and the gun, heat, the police (chase, siren and its sound, busted, officers on foot who shoot, the
  stolen police car, patrol cars, the pavement, the paint shop), hurt and wasted, the BUSTED and FLATLINED
  banners, the title page and the disk loader, the play page.
- **Space for the siren switch.** The C64 reads only joystick port 2, and fire is getting in and out and the
  handbrake, so the browser's horn button is Space here: read once a frame only while in a police car, with
  CIA1's port A set to output for the scan and back to input after (`src/title.asm` leaves it input).
- **Not tried on real hardware:** everything C64 has run only in VICE. The owner tests on a C64 and a C128D.

## Changes

- PR 2 (branch `claude/confident-euler-70sqzi`, no PR yet): `src/police.asm` (`own_switch`, `take_cop`,
  `own_alone`, `left_car`, `mine_on`, `space_down`; `watch` and `lit_switch` call them), `src/foot.asm` (`take`
  calls `police.take_cop`, `out_here` calls `police.left_car`), `src/status.asm` (MSG 19, 20), `src/c64.inc`
  (CIA1 port B, DDR A), `src/title.asm`, tests (`vice.mjs` Space as port-1 fire, models, `play.mjs`, two new
  tests in `police.test.mjs`), `docs/ROADMAP.md`, `docs/NOTES.md`.
- PR 1 (mselin/Sleazeburg64#137, merged); before: #136, PR D, #132.

## Verification

- PR 2: 9 builds assemble (default: below `$2000` 149 free, `EXTRA_CODE` 256, `HIGH_CODE` to `$bdf0`).
  `police.test.mjs` + `foot.test.mjs`: 51 pass. Full `make test` (28 November 2026): 166 pass, tools 27 pass.
  CI: pending.
- PR 1: 9 builds, full `make test` (28 November 2026): 164 pass, tools 27 pass.
- Unverified anywhere: the C64 program on real hardware (owner's to try).

## Dead ends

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

PR 2: merge its PR when CI is green. Also: check
the officers' values against gta-c64#116 once it merges; jobs wait on gta-c64#117.

## Subagent files

None.
