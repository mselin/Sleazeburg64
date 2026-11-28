# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

"continue with implementation", and the owner's request of 28 November 2026 (Sleazeburg64#126): "Human and
skater (scoote?) sprites are bit too large compared to cars. Cars should be bit larger. Also police car should be
like a police car, and if chasing with lights on." The owner's choices: bigger cars, smaller people; a light bar
and flashing. And Sleazeburg64#123 (the owner's decision): the C64 version is the classic game only.

## Plan

1. PR S (#126): bigger cars (20 × 11), people and riders drawn 1/1.2. Check: full `make test`. Status: merged
   (#127).
2. PR M (#123): classic only (the difficulty, scooter riders and driver assistance out; PR E, #61, cancelled).
   Status: merged (#129).
3. PR P (#126): the police car's look. While lit (the design's "Lights": a chasing car while heat > 0, any police
   car with an officer from heat 3; never a wreck, which an empty police car is, nor the player's) the car shows
   a light bar and its colour swaps light red (10) / light blue (14) every 8 frames. The owner's choice: a white
   hires sprite cannot show the design's two-coloured halves. How:
   - The bar is "nubs": a strip across the roof, centred, poking 1.5 px out of both sides (`tools/assets.mjs`).
     Only pixels added, the same for k and k + 8, so 8 short lists of (byte, OR mask), about 60 bytes.
   - Three cache slots in bank 0 (`$0800`, `$0f80`, `$0fc0`: move `basic_code` to `gap_code`, and about 90
     bytes of the main code to the tile rooms, code starting at `$1000`). A slot is made from the car's frame
     plus the bar, at most one a frame, only in a frame with time to spare (`busy` clear, `screen_moves` clear),
     never one the last plan used. A lit car whose frame is not ready shows the plain one, still flashing.
   - `traffic.show`'s `jsr water.shade` is patched to `police.lit_shade` in a frame with heat (`police.watch`),
     and `lit_shade` puts it back when the heat is 0: no cycles in frames with no heat.
   Then a design-gap issue in mselin/gta-c64. Check: the models and a picture test of a lit police car, full
   `make test`. Status: code, models (`traffic-model.mjs` `makeLit`/`isLit`/`show`, `play.mjs` `pass` checks
   the lights' state) and docs done; the old police tests pass with it (23/23); new test "a chasing police car
   is lit" being run, then full `make test`, PR.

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
  frame (`tests/e2e/play.mjs` `World`, `pass()`); about 25 minutes. Last full run: 153 pass, tools 25 pass.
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
- **Not tried on real hardware:** everything C64 has run only in VICE. The owner tests on a C64 and a C128D.

## Changes

- PR M (branch `claude/confident-euler-70sqzi`, merging `classic-only`: a08bfa9 code, tools and tests; 70aaad2
  README, NOTES, ROADMAP). Most of it is #118-#121 reversed, file by file. `police.fit` never called `rnd` on
  classic, so the random stream and the models are unchanged. `foot.park` (tile room 4) keeps `out_here` small
  enough for HIGH_CODE. BRAKING stays (used elsewhere). Messages are 0-17 again. PACK_HOME `$b500` to `$b300`.
  `tests/e2e/assist.test.mjs` deleted.
- Merged #127, PR S: CAR 20×11, FIGURE 1.2, body numbers BODY_LONG 64*25/2, BODY_SHORT 64*8, PUSH_LONG 64*23/2,
  PUSH_OUT 8. Earlier: #121 lane assist, #120 anti-theft, #119 the difficulty, #118 riders (now taken out again).

## Verification

- PR M: full `make test` exit 0, e2e 156/156, tools 26/26, the three screenshots made; `make -s`, the 16-car and
  AUTOPILOT=1 builds assemble. Room gained: tile rooms 49/91/21/38/66/101 (now 79/64/109/103/72/58 used of 160),
  io_code 13, io_text 40, status 9, title_code 485 (not bank 0). Nothing in bank 0 itself.
- PR S: full `make test` exit 0 (e2e 164/164, tools 26), CI green.
- Unverified anywhere: the C64 program on real hardware (owner's to try).

## Dead ends

- People at 1/1.2 with the old shapes: the face vanished (front and back alike) and the half strides
  merged on diagonals (24 of 42 frames distinct). Fixed by the face from x > 1 and strides ±0.75.
- Two colour routines (3c1fa91): 20 raster lines too slow, 3 late frames. Do not retry for room.
- `low_code` holds only about 6 bytes in the default build and fewer in the autopilot one (`tools/emulator-test.sh`, last step of `make test`): do not put code there.
- Lane assist as a detour in every frame (`wheel` round steer, `lane` round anti): 27 cycles, a late frame.
- `TOP` really has 4 bytes (a 400-byte fill test overflowed it); zero page is full to `$df`. Branches cannot
  cross between sections in different rooms: glue pieces with `jmp`.

- A store to `$00ff,x` is a zero-page store that wraps round in page 0: it overwrote the CPU port at start.
  Copying into the stack page needs `sta @w` (`src/main.asm`, `lay_down`).
- Code waiting after the map must end before `HIGH_CODE` with `car.init` included: once it did not, and copying
  the code up wrote over `car.init` before it ran (the check in `src/waiting.asm` now covers it).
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

PR P is mselin/Sleazeburg64#131 (closes #126). It is green, but it fell behind main (#130, the browser game's
roadmap notes), so main is merged in; merge it when green again. The design gap is filed as mselin/gta-c64#136
(no two-coloured halves on a C64; the switch rules). Then: the roadmap's new browser-game notes (police carjack heat,
flooded drivers, the lights and siren switch, officer down), each needing an issue here; check the officers'
values against gta-c64#116; jobs wait on gta-c64#117.

## Subagent files

None.
