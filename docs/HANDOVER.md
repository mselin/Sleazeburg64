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

1. Room: pack the panel's 23 messages 6 bits a character (their screen codes are all under 64), unpadded, and
   decode in `status.say`. Find the rest from a survey (`docs/handover/room-survey.md`). Check: `make` OK, room.sh
   shows enough free, the status and message tests pass. Status: in progress.
2. A compact radio player (`src/radio.asm`) and its format and model in `tools/tune.mjs` (or beside it), with tests:
   2-3 voices, fixed instruments, a short looped tune. Check: tools tests pass, and an e2e test holds the 6502
   player to the model every frame. Status: to do.
3. Idle-time playing: in `frame.wait` (`src/irq.asm`), once per frame, only after the pass has published and
   only while the raster leaves time before the bottom interrupt (line 250). On a late frame the tune holds for
   that frame. Check: the late-frame and frame-budget tests pass unchanged, with the radio on. Status: to do.
4. In a car only. An effect's voice is skipped while the siren (1), chop (2) or honk (3) owns it; the sequencer
   keeps time. Check: e2e: no radio on foot; voice skipped with the siren on. Status: to do.
5. The panel's row 3 `RADIO` line in a car when no message shows (light blue 14). Check: a picture test.
   Status: to do.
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
- Messages (`src/status.asm` ~600): 23, stored padded to 40 (1,067 bytes; 1,014 characters, 53 padding), in
  io_more (m0, m1), io_text (16), top_low (m18), status/EXTRA (m19-m21), heli_font (m4). They use 34 characters,
  all screen codes under 64. Byte-pair coding: 740 bytes with its table. Six bits: about 780, no table, a cheap
  decoder. `say` copies a message to `msg_buf` (64 bytes) with interrupts off, from under the I/O area.
- SID in play: voice 1 siren (`police.asm`, which also writes $d418 at :579), voice 2 chop (`heli.asm`), voice 3
  honk (`honk.asm`). PAL frequencies (985248 Hz).
- The design (`specs/design.md` ~863 in mselin/gta-c64): in a car with the radio on, row 3 shows `RADIO`, the
  station and what is playing, light blue (14), scrolling, when there is no message.

## Changes

None yet for part 2. Branch `claude/confident-euler-70sqzi` from main 21cb7e2.

## Verification

Nothing yet for part 2.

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

Pack the messages (plan step 1): a `tools/` helper or 64tass function that writes each message as 6-bit
groups, `msg_len` instead of `msg_most`, and a decoder in `say` that pads to 40 with spaces. Then read the
room survey and find the rest of the radio's room.

## Subagent files

- `docs/handover/room-survey.md`: play-time room survey (requested 30 November 2026).
