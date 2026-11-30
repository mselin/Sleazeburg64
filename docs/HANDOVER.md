# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 30 November 2026: "do #172, the two tunes". Issue #172: the C64's two tunes, the title page's and
the car radio's. The title page tune plays on the sunset picture until fire (the title page runs before
anything is unpacked, so it costs nothing in play if it is gone by then). The car radio tune plays while the
player is in a car: room in play for a player and the tune, raster time every frame, and a share of the SID
(voice 1 the siren, voice 2 the helicopter's chop; voice 3 is Big Honk's honk). Both original (or shippable
with their authors' leave); HVSC tunes only in private test builds. Title, author and copyright travel with
each tune (`music/README.md`). Part of #12.

## Plan

Two pull requests: the player and the title page tune first (no room needed in play), then the radio.

1. `tools/tune.mjs`: the tune format, its compiler (tables and an `.inc`) and a model of the player;
   `tools/tune.test.mjs`. Check: tools tests pass. Status: done (8 tests).
2. `src/player.asm`. Check: its state every frame equals the model's (`tests/e2e/player.test.mjs`, 4,608
   frames: the tune's start and twice round its loop). Status: done.
3. The title tune, original (`music/sunset.txt`, SUNSET DRIVE); credit in the picture's row 0. Check: a VICE
   recording sounds right; `tools/picture.test.mjs` credit test. Status: done (recording sent to the owner).
4. `src/title-page.asm`: plays once a frame, the SID quiet on fire. Check: `make`, `make c128`, title page
   and C128 e2e tests (their pictures now built with the credit). Status: done.
5. `music/README.md`, ROADMAP (#172 part 1 done). Full `make test`. PR "Part of #172", merge when green.
   Status: tests pass; PR #189 open, waiting on CI.
6. Second PR: the car radio. Find about 1 KB in play (room.sh shows 0-12 bytes free in each region), the
   radio tune, voices shared (an effect's voice skipped, the sequencer keeps time), the panel's row 3 `RADIO`
   line in a car (design: light blue 14). Status: to do.

## Established

- Title page (`src/title-page.asm`): unpacks the picture to $c000 (screen) and $e000 (bitmap; the other way
  round in Sleazeburg128), then loops once a frame at raster 251 blinking row 24 until fire. Its code is
  `title_code`, at TITLE_HOME = $b600 in the file (`src/main.asm` ~860-880); `file_end` $b699 before the tune ($ba4a with it); the loader
  needs `game.file_end <= $be00` (`src/loader.asm`:35). Zero page and the game's variables are not in use yet.
- Memory in play is full: C64 police_high 0, more_end 1, top 2, low_code 10, bss 1 byte before PANEL_CODE.
- SID use in play: voice 1 siren (police.asm), voice 2 chop (heli.asm, set up by foot.init), voice 3 Big
  Honk's honk (honk.asm); `police.asm`:579 writes $d418. Frequencies are PAL (985248 Hz).
- The browser game's design: in a car with the radio on, panel row 3 shows `RADIO`, the station and what is
  playing, light blue (14), when there is no message; the HVSC radio is not expected on the C64 (`specs/design.md`).
- `music/README.md` rules: tune files of others never committed; title, author, copyright shown on screen.
  README.md:333 "Copyright (C) 2026 mselin." Credit chosen for the original tunes: author "mselin, written
  with Claude Code", copyright "2026 mselin", GPL-2.0-or-later like the code (the owner can change it).

## Changes

Branch `claude/confident-euler-70sqzi` from main 43c05a4 (PR to open):
- `tools/tune.mjs` (new): format (a `#` comment needs a line start or a space before it: `c#4` is a note;
  `voiceN+` continues a voice's list; notes checked as their line is read, so errors give it), `compile`,
  `emit` (`.inc`), `Player` model, CLI `tune.mjs in out`. `tools/tune.test.mjs` (new).
- `src/player.asm` (new): `init`, `play`; needs `SID`, `ZP` (2 bytes) and the `.inc` in the same block.
  451 bytes of code, 48 of variables; SUNSET DRIVE's `.inc` 424 bytes.
- `music/sunset.txt` (new): 44.8 s before it goes round, a 256-step (35.84 s) loop.
- `tools/picture.mjs`: `credit(pixels, tuneText)` writes `TITLE (C) RELEASED` in row 0, light grey (15);
  sixth CLI argument the tune file. `tools/picture.test.mjs`: the credit test.
- `Makefile`: `build/song-%.inc` from `music/%.txt` (`build/tune-%` is sid.mjs's, for HVSC); `SONG` a
  prerequisite of the game, C128 game and the tests; both title pictures get the credit.
- `src/title-page.asm`: `music.init` before the loop, `music.play` each frame (X, Y kept), SID $d400-$d418
  zeroed on fire (police.init sets the volume again at boot); the `music` block with `ZP = unpack.src`.
- `tests/e2e/player.test.mjs` (new); `title-page.test.mjs`, `c128.test.mjs`, `disk.test.mjs`: the title
  page's picture with the credit (not the loader's LOADING picture: no tune plays there).
- `music/README.md`: our own tunes' table; `docs/ROADMAP.md`: #172's title tune done, the radio to do.

## Verification

- `make` OK (C64 file_end $ba4a, under the loader's $be00); `make c128` OK (file_end $ba49).
- `node --test tools/*.test.mjs`: 40 pass. `tests/e2e/player.test.mjs` and `title-page.test.mjs`: pass.
- VICE recording of the title page: not silent; sent to the owner.
- Full `make test` (with `make c128` first): 185 of 186 pass; the disk test failed (its title page lacked
  the credit, 1394 pixels), fixed and rerun: pass. `tools/emulator-test.sh`: pass; the title screenshot shows
  SUNSET DRIVE (C) 2026 MSELIN across the top. Known before: `make test-music` fails on main (the
  chain shows the MSG_CAR hint at 80M cycles where the direct start shows ELECTION FUND); CI does not run it.

## Dead ends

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

Merge PR #189 when green (merge main in first if it is behind). Then #172 part 2, the car radio: start
with `tools/room.sh` to find the 1 KB.

## Subagent files

- None for #172.
