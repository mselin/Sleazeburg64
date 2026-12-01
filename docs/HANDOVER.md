# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 30 November 2026: "do #172, the two tunes". Issue #172: the C64's two tunes, the title page's and
the car radio's. Part 1 (the player, `tools/tune.mjs`, SUNSET DRIVE on the title page) is merged (#189).
This is part 2: the car radio tune, playing while the player is in a car. It needs room in play for a player and
the tune, raster time every frame, and a share of the SID (voice 1 the siren, voice 2 the helicopter's chop,
voice 3 Big Honk's honk). It must be original, with title, author and copyright (`music/README.md`). Part of #12.

## Plan

1. Room (from the survey, `docs/handover/room-survey.md`): (B) tile characters keyed by pixels only
   (`tools/assets.mjs:34`), 120 become 54 (64-117); chars 120-183 ($3bc0-$3dbf, 512 bytes) are the radio's
   code. (A) The game drops `char_colour` (`main.asm:829`, $4400, never read in play): $4400-$44ff (256) is
   the radio's data. Check: `make` OK, room.sh, tools tests, viewer and picture tests unchanged. Status: done.
2. A compact radio player (`src/radio.asm`), its compile check and model beside `tools/tune.mjs`, with unit
   tests and an e2e test holding the 6502 player to the model every frame (as `player.test.mjs`). Status: done
   (`src/radio.asm`, `tools/radio.mjs`, `tools/radio.test.mjs`, `tests/e2e/radio.test.mjs`, `music/neon-mile.txt`).
3. Idle-time playing: after `video.ahead` (`jmp main_loop` becomes `jmp radio.frame`), interrupts on, skipped
   only when the 9-bit raster R is in [250-SKIP, 250). On a skipped frame the tune holds.
   Check: the late-frame and frame-budget tests pass unchanged, with the radio playing. Status: done (SKIP 34).
   The first full e2e run failed one picture (pickups, north-east: see Established, the split); fixed by
   keeping the arrow and the S above the band. Full e2e 188/188 after it.
4. In a car only, and sharing the SID (busy mask, restore, police `quiet` fix; see Established). Check: e2e:
   no radio on foot; a busy voice left to its effect. Status: done (`tests/e2e/radio-game.test.mjs`).
5. The panel's row 3 `RADIO` line in a car when no message shows (light blue 14). Check: e2e
   `panel.test.mjs` (text and colour in a car, the fund on foot). Status: done (see Established, row 3).
6. An original tune (`music/*.txt`), credit in `music/README.md`. A VICE recording sent to the owner. Docs:
   ROADMAP, NOTES, HANDOVER. Full `make test`. PR "Closes #172", merged when green. Status: to do.

## Established

- The SUNSET player (`src/player.asm`) is too big and slow for play: 451 bytes of code + 48 of variables, and
  per frame a median of 816 and a max of 2293 cycles (scratch `radio/cycles.mjs`).
- Frame finish, in lines after the bottom interrupt (scratch `radio/finish.mjs`, traffic build, the long drive,
  1500 frames): max 302, median 207; 84 frames at or over 240, 1 at or over 300; at most 3 busy frames in a row;
  0 missed. `docs/NOTES.md` records 311 at worst. So publish is almost always before line 228.
- Lines 223-250 have no interrupt due (split at 213 waits to 216, panel at 221 to 222, bottom at 250).
  `video.ahead` uses spare time after publish and is done by line 228.
- Play-time room (room.sh after `make`): every region has 0-12 bytes free (EXTRA 12, $3800 hidden row 10, $2000
  10, $2600 9, $d600 9, IO_LATE 7, ...). Big numbers in room.sh (e.g. 3855 at $be01, 1744 at $c8d1, 265 at bss
  $0748, 135 at $aef2, 37 at $3748) are file-image, once-time or wrong-limit checks, not play-time room.
- Room survey (subagent, VICE): with tile characters keyed by pixels only, 110 pictures are pixel-identical;
  poisoning $4400-$44ff in play changed nothing. Message packing (about 280 bytes, a decoder) is not needed.
- The radio plays in normal RAM (code at $3bc0, data at $4400). R >= 250 means an early publish or a missed
  frame: the next bottom interrupt is far.
- Its most in a frame: 1,311 cycles (CIA timer, screen off, `tests/e2e/radio.test.mjs` test 2, `MOST` 1400), at
  the round's end where all three voices go round their lists. Hence SKIP 34: it holds when the main loop ends
  below the city's picture (216-249). From 215: 35 lines less the split's and panel's interrupts and five bad
  lines (223, 231, 239, 247 in the panel) is about 1,750 cycles (`tools/radio.mjs` comment).
- Where the main loop ends (scratch `radio/ends.mjs`, traffic build, long drive, 1500 frames): mostly 124-208;
  21 in [228, 250), 33 in [220, 250), 38 in [216, 250). With the radio in (scratch `radio/timing.mjs`): 0 missed,
  38 held, it never ran into the bottom interrupt; latest start line 212, ending 230; at most 27 lines.
- The pause after going down (`police.asm` downed) ends in `jmp radio.frame` too, so the radio plays on (or lets
  go on foot) rather than leaving a note sounding.
- Radio player design: tune text as `tools/tune.mjs`; no filter, no volume ($d418 is police init's 15); an
  instrument is ad, sr, pw, a wave of at most 2 entries (frame 1, then the rest) and `slide=` (signed, added
  to freq hi each frame from frame 3); no sweep; orders/patterns as SUNSET; read ahead with a hard restart;
  frequency worked out at ages 0 and 1 only. Voices: bass 1, drums 2, lead 3.
- SID owners: V1 siren (`police.asm` init :576-588 sets $d418=15, +2=0, +3=8, +5=0, +6=$f0; `wailing`
  :1036-1057 writes +0, +1, +4; `quiet` wrote +4=PULSE every frame with no heat: now `siren_off`, in the
  radio's room (police_high was full), writes it only as the siren stops, when `tone` was non-zero). V2 chop (`heli.asm`: +7=0, +8=7, +12=7 from foot.asm:101-102, +13
  0/1 at each spawn, :67, so the radio must not restore +13; `chop` :199-204 writes +11 every frame while about; about = `police.hook` is $4c). V3 honk
  (`honk.asm` :88-91 +14=0, +19=$04, +20=0; `honking` :136-153 writes +15, +18 while `flap` != 0).
- Sharing: a busy voice gets only its effect's setup registers back from the radio each frame (above); a
  free voice gets all 7. The radio never writes $d418. On foot the sequencer holds and free voices' gates go
  off; back in a car it resumes. An effect's first frame may use the radio's leftover ADSR: accepted (each
  effect soon gates off and on).
- The radio as built: code 511 of radio_code's 512 bytes (room.sh: 1 free at main.asm:816); the page at $4400
  holds the tune (199 bytes), `voff` (3) and the 47 bytes of variables, as they start (emitted by
  `tools/radio.mjs` from the model's constructor, so nothing clears or sets them at start), 10 free (main.asm:841).
  Room for row 3 came from: `read_event` and `next_pattern` inlined in `read_on`, the slide falling into `fhi`,
  `voff` in the page, no `note` variable (pnote stays till the step's last frame: SPEED 3 or more; the octave
  table's +1 is in i_n1/i_n2, `tools/radio.mjs` PLUS1), no `ostart` table. Most in a frame now 1,261 cycles.
- Row 3 (`status.asm` draw_row3 -> `radio.idle`, in radio_code: EXTRA_CODE has 0 free): with no message, on foot
  `status.fund` (dark grey), in a car `RADIO SID FM: NEON MILE` (23 characters: no scrolling needed) in light
  blue. Every change of `foot.on` that lasts goes through `foot.asm` hint, which says a message, so the line
  changes only when a message expires (redraw3). `radio.init` (once_sq) only sets voices
  2 and 3's pulse width to $0800; voice 1's is police init's. No instrument has a pulse width of its own.
- NEON MILE (`music/neon-mile.txt`): E minor, 125 bpm (speed 6), bass voice 1 (a bar, transposed), drums voice
  2 (a bar), lead voice 3 (eight bars of melody, four of rest): a 23.04 s round. Voices go round on their own
  (`sequence(tune, { ownRounds: true })`): the longest list is the round, the others must divide it.
- SID in play: voice 1 siren (`police.asm`, which also writes $d418 at :579), voice 2 chop (`heli.asm`), voice 3
  honk (`honk.asm`). PAL frequencies (985248 Hz).
- The split with fine scroll 7 (scratch `split/arrow.mjs`): sprites fetched early in line 215 can push the wait's
  read of the raster into the bad line's hold, so it ends at cycle 55-57 and the black write lands at line 216
  cycle 10-11, 4-5 cycles before the picture (x 31 at cycle 16). A sprite fetched on line 216 takes about 5 more:
  the band then starts a pixel late. Every sprite already ended by line 215 (sprite Y <= 194: traffic's LOWEST,
  pickups.in_view, the player's car and foot edges) but the paint shop's arrow (Y up to 200) and S (205). Now
  both <= 194 (`pickups.A_LOWEST`): the arrow's middle 16 pixels inside the bottom (the design's 10 elsewhere),
  the S's square 12. The radio only changed which cycle the split's interrupt starts on, and exposed it.
- VICE's monitor reads the SID's registers back as written (scratch `probe/probe2.mjs`: $d400-$d418 with side
  effects off gave the stored values), so e2e tests can check them with `vice.read(0xd400, 25)`. The program
  cannot (`police.asm:26`). The helicopter's voice 2 in a game build is not tested in-game (only the model test).
- The design (`specs/design.md` ~863 in mselin/gta-c64): in a car with the radio on, row 3 shows `RADIO`, the
  station and what is playing, light blue (14), scrolling, when there is no message.

## Changes

Branch `claude/confident-euler-70sqzi` from main 21cb7e2 (no PR yet).
- Step 1: `tools/assets.mjs` keys tile characters by pixels only (54 of them, 64-117) and checks they end by
  `RADIO_FIRST_CHAR` 120; page 4 of tiles.bin is left empty. `src/main.asm`: `.dsection radio_code` in chars
  120-183 ($3bc0, 512 bytes), `radio_page` with `.dsection radio_data` at $4400 (256) instead of char_colour.
  `tools/assets.test.mjs`: the per-character colour tests become "no two alike, end by 120" and "each tile
  one multicolour colour". `src/police.asm`: `quiet` is `jmp siren_off` (radio_code), which gates voice 1 off
  only as the siren stops (police_high had 0 bytes; now 14 free).
- Step 2 (uncommitted until this commit): `src/radio.asm` (frame, play, the sequencer, ages, output, read_event,
  next_pattern; init in once_sq), `tools/radio.mjs` (compileRadio, emitRadio, Radio, RESTORE, VAR_LIST, SKIP 22),
  `tools/tune.mjs` (`slide=`, which the title's compile refuses; `sequence` exported, with `ownRounds`),
  `music/neon-mile.txt`, the Makefile's `$(RADIO)` (build/radio-tune.inc) rule, `jsr radio.init` and the include
  in `src/main.asm`. Committed 3c90085.
- Step 3: `src/main.asm` ends the main loop with `jmp radio.frame` (the viewer keeps `jmp main_loop`);
  `src/police.asm` downed too. SKIP 34 (`src/radio.asm`, `tools/radio.mjs`, with `MOST` 1400 and the arithmetic).
  `tests/e2e/radio.test.mjs`: CIA 1's timer counts each frame (screen off); test 2, the most through a round.
  Committed 72d4dbb. Then `src/pickups.asm` (`A_LOWEST`: the arrow's and the S's lowest sprite position),
  `tests/e2e/pickups-model.mjs` (`A_HIGH` 194, 194), `src/irq.asm`'s header (what fine scroll 7 relies on).
  Committed a1e9e9b.
- Step 4: `tests/e2e/radio-game.test.mjs` (a game build, HONK 0, SPAWN 0): each frame the radio's variables are
  the model's (told foot and busy from `foot.on`, `police.wail|tone`, `police.hook`; played or held), every free
  voice's SID registers are what the radio means, $d418 15. Test 1: in a car, out, back in. Test 2: a police car's
  siren on (voice 1 = `police.note_lo/hi/gate[tone]`, 0, 8, 0, $f0) and off (voice 1 silent, then the radio's).
- Step 5: `src/radio.asm` (idle, the golf above), `src/status.asm` (draw_row3 -> radio.idle; `fund`, `spaces`),
  `tools/radio.mjs` (no `note`, PLUS1, `voff` emitted, no `ostart`), `tools/radio.test.mjs` (VARS 47),
  `tests/e2e/radio.test.mjs` (a `status` stub), `tests/e2e/panel.test.mjs` (tests 4 and 5: the radio in a car).

## Verification

- Step 1: `make` and `make c128` OK; tools tests 41/41; e2e city-viewer, screen, police, music 75/75
  (before the siren_off move); police and honk 51/51 after it.
- Step 2: `make` and `make c128` OK; tools tests 48/48 (radio 7/7); `tests/e2e/radio.test.mjs` 1/1: the 6502
  player equals the model every frame for 3712 frames (the tune more than twice through, with the raster at
  lines around the hold, on foot, and each voice busy now and then). Two deliberate breaks (the hold's line;
  voice 2's restore) were caught at frames 146 and 315. Not yet run: the full `make test`.
- Step 3: `make`, `make c128` OK (no new warnings but the radio's `SPEED` shadow, as the title's: the four
  others were on main); room.sh unchanged (radio_code 20 free); e2e radio 2/2 (most 1311 cycles, frame 1152);
  scratch timing as Established. Full e2e: 187/188, the one failure `pickups.test.mjs` "the picture
  north-east: the arrow" (x 31 line 216: colour 6, not 0). After the arrow fix: scratch `split/arrow.mjs` all
  five pictures right (north-east's write at 216 cycle ~11); `pickups.test.mjs` 9/9. Full e2e: 188/188.
- Step 4: `tests/e2e/radio-game.test.mjs` 2/2 (7 s). Three deliberate breaks in `src/radio.asm`, each caught:
  voice 1 not left to the siren (the model check), the radio writing voice 1 over the siren (the SID check), on
  foot gates $ff not $fe (let go). Not yet run: the full `make test` with it.
- Step 5: `make`, `make c128` OK; tools tests 48/48 (the model equal, frame by frame, to the one before);
  e2e radio 2/2 (most 1261 cycles), radio-game 2/2, panel 5/5. Not yet run: the full `make test`.

## Dead ends

- `radio.init` clearing and setting up the variables in once_sq: the packed copy ran 12 bytes into the
  interrupt vectors (main.asm:869). The variables are now in the file as they start.
- Per-instrument pulse width: 113 bytes over radio_code with the rest; dropped (every voice $0800).
- Earlier tasks' dead ends: `docs/NOTES.md`, Don't.

## Next

Step 6: credit NEON MILE in `music/README.md` ("Our own tunes"); a VICE recording of it in a car (scratch) sent
to the owner; ROADMAP (#172's entry, the arrow's 16 px), NOTES (row 3, the arrow's bottom, the radio's room);
HANDOVER trimmed; full `make test` and `make test-c128`; PR "Closes #172", merged when green.

## Subagent files

- `docs/handover/room-survey.md`: play-time room survey: done, read; its plan B+A is step 1.
