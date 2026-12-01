# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 1 December 2026: "do #176, the Sleazeburg128 radio". Issue #176 (part of #173): a car radio of several
tunes to tune between, as the browser game's stations; tunes and player in RAM bank 1, called through a short
bridge; 2 MHz in the border; zero page is full; voices shared with the siren (1), the helicopter (2) and Big Honk
(3); the panel says `RADIO`, the station and what is playing; tunes original or allowed (never HVSC on the
published disk), title, author and copyright with each.

## Plan

1. `tools/radio.mjs`: several tunes from a list of stations (`music/stations.txt`), each tune's length (a whole
   number of rounds, at least a minute), the bank-1 include and the bank-0 dial's include, and a model of the
   whole radio (`Radio128`: tune wanted, pause, the hard restart on a change, the length). Check: unit tests.
   **Done** (tools/radio.test.mjs, 53 tool tests pass; the C64's include byte for byte as before).
2. `src/radio-player.asm`: the player out of `src/radio.asm`, shared; `BANK1` picks the C128's flags and `rts`.
   Check: build/sleazeburg64.prg byte for byte as before. **Done** (every prg byte for byte as before: sleazeburg64,
   sleazeburg128, ingame, music, test-*).
3. `src/bank1.asm` (in c128.asm's file, copied to RAM bank 1 by take, with an NMI vector there): the bridge's
   other half, `entry`, a player per tune. take copies it with a loop in common RAM ($0300): `sta $ff02` (preset
   B, all RAM: reads under $d000), `lda`, `sta $ff03` (C, bank 1), `sta`; then bank 1's $fffa-$ffff to an `rti`,
   `sta $ff01`. Check: `make c128`, bank 1 read back in x128. **Done** (c128.test.mjs reads bank 1's code and
   vectors back after the game starts).
4. `src/dial.asm`, the C128's `radio` block in bank 0: `irq` (acks the bottom interrupt in place of irq.asm's
   `lda #1 / sta VIC_IRQ`, 2 MHz, applies the keys M, R, N, the flags, the bridge, next tune on an end), `frame`
   (in a car, keys R/N/M as the browser's: edges into `request`, only irq changes the dial), `idle` (`RADIO
   <STATION>: <TITLE>`, light blue). Check: room.sh -D C128=1 nothing over; `make test-c128`. **Done** (room: main
   code 2 free, radio_code 205, the $4400 page 226; `make test-c128` 2 pass, 100 frames of driving to the models).
5. New original tunes (about three) and stations; `music/README.md` credits. Check: they compile; recordings.
   **Done**: HARBOUR LIGHTS (SID FM, after NEON MILE), BACKHANDER BOOGIE (HONK GOLD), ELECTION NIGHT (KICKBACK FM);
   69-81 s each; `make c128` file ends $dbe7 (< $ff00), bank 1 14 pages from $3c58; room: radio_data 131 free;
   `make test-c128` 2 pass.
6. `tests/e2e/radio128.test.mjs`: the SID every frame against the model in x128, with the keys, on foot, the
   game's sounds; the panel; no missed frames on a drive. Check: passes. **In progress**: written, in
   `make test-c128`; runs being fixed (title page start, no player before frame 1, the opening tip: done).
7. ROADMAP, NOTES, `make test`, PR "Closes #176", merged when green.

## Established

- C128 room (room.sh -D C128=1 on dc89c9d): main code 0 free (main.asm:733), so irq.asm's hook must cost no
  bytes: `jsr radio.irq` (3) in place of `lda #1 / sta VIC_IRQ` (5). radio_code 1 free and the $4400 page 10 free
  with the C64 player in; without it, about 490 and 256 (police.asm's `siren_off` stays in radio_code).
- irq.asm `bottom` (lines 206-268): the ack comes after `jsr sprites.show_frame`; `shown` after; it saves A, X,
  Y only. The main loop always has I/O in, so $ff00 is $3e when it runs; `sta $ff01` puts that back.
- c128.asm `take` presets: A $3e (bank 0, I/O), B $3f, C $7e (bank 1, I/O); $d506 = $04 (bottom 1K common:
  zero page and stack shared, nothing else). After `sta $ff03` the next opcode comes from bank 1.
- The game file is $0801-$ba49 (labels128.txt `file_end`); c128.asm's file may run to $ff00, so about 12K after
  the image is free for what goes to bank 1. labels128.txt has top-level labels only: a nested one c128.asm needs
  is given a top-level name in main.asm.
- Keys (C64 matrix, read as police.asm `own_switch`, ~838): R row 2 ($fb) bit 1; N row 4 ($ef) bit 7, M bit 4.
  tools/radio.mjs `KEY` = {R: $02, M: $10, N: $80} (the two rows' port B ORed).
- status.asm row 3: `draw_row3` calls `radio.idle` when there is no message; `redraw3 = 1` redraws it next frame;
  `fund`, `spaces` (blank from X to 40), `row3_colour`.
- radio128.test.mjs, found in its first runs: the title page starts only on fire pressed after it saw fire up
  (title-page.asm `frame_up`), so a test runs to `title_page.frame_up` before FIRE; at `ready` frame.count is
  0 (no radio frame yet); the game opens with a tip on row 3 (`FIRE: HANDBRAKE. STANDING STILL: GET OUT`,
  status.left 355 frames), so the radio shows on row 3 only after it (`shows` waits status.left + 10).
- VICE's monitor names C128 RAM banks `ram00` and `ram01`; `vice.read(addr, n, 'ram01')` reads bank 1
  (tests/e2e/vice.mjs `banks`, checked: bank 1 at $1c01 is not bank 0's BASIC line).
- Station names are ours: the browser's (HVSC composers) are not copied. `SID FM` (the chip) is the C64's already.
- Decisions: one player copy per tune in bank 1 (the C64 player addresses its tables absolutely; zero page is
  full); a change of tune restarts it with a paused frame (gates off, ADSR 0: a hard restart); keys as the
  browser's: R next station, N next tune, M music on/off (no OFF station); each station remembers its tune; a
  tune plays the fewest whole rounds that last a minute (`tuneLength`), then the station's next.
- 64tass has no case here (no -C): `HONK` is `honk`, `COMMON` is `common`, `BANK1` is `bank1`. So dial.asm's
  flags are `F_PAUSED` ... `F_HONK`, bank 1's block is `tunes`, c128.asm's loop is `to_bank1` at `COMMON_AT`.
- c128.asm's file now runs past $d000 (bank1_image $ced7-$d279, after the game image); take's loop reads it in
  preset B (all RAM). BANK1_AT = radio.bridge + 3 = $3c58 (the bridge is in radio_code, the characters).
- The bottom interrupt has no `cli`, so no IRQ comes while bank 1 is in (its IRQ vector is an `rti`, which would
  loop on an unacknowledged VIC interrupt); an NMI (RESTORE) returns at once.
- tools/radio.mjs: `compileRadio(t, {page:false})` for bank 1; `parseStations`, `tuneLength`, `emitBank1` (a
  `tuneN .block` per tune with `.include "radio-player.asm"`, `start`, `credit`; plays/resets/lengths tables),
  `emitDial` (first, name_at, title_at, texts in screen codes ending $ff); models `Bank1`, `Dial`, `Radio128`;
  CLI `--c128 list bank1.inc dial.inc`.

## Changes

Branch `claude/confident-euler-70sqzi` from main dc89c9d.
- `tests/e2e/vice.mjs`: `banks()` and `read(start, length, bank)` (f3fa97f).
- `tools/radio.mjs`, `tools/radio.test.mjs`: step 1 (6525139).
- `src/radio-player.asm` (new): `play` … `put` out of `src/radio.asm`, which includes it with `BANK1 = false` (96218bc).
- Steps 3-4 (d90dda0): `src/bank1.asm`, `src/dial.asm`, `music/stations.txt` (new); `src/c128.asm` (take
  copies bank 1 with `to_bank1` at $0300), `src/c64.inc` (`MMU_LOAD_C`, `VIC_CLOCK`), `src/main.asm` (dial.asm
  for C128, `RADIO_BRIDGE`, `RADIO_HONK_AD`), `src/irq.asm` (`jsr radio.irq` for C128), Makefile ($(RADIO128)),
  tools/radio.mjs (`now` in the dial include), tests/e2e/c128.test.mjs (bank 1 read back).
- Step 6 (uncommitted): `tests/e2e/radio128.test.mjs` (new), `make test-c128` runs it; `tests/e2e/vice.mjs`
  `write(start, bytes, bank)`; `tools/radio.mjs` `Bank1` keeps bank1.asm's flags and ended; `src/main.asm`:
  the C128's packing check only where the unpacked game reaches the packed copy (it fired falsely with SPAWN=0:
  64tass wrapped the negative difference to 65721; the normal build byte for byte as before).
- Step 5: `music/harbour-lights.txt`, `music/backhander-boogie.txt`, `music/election-night.txt` (new),
  `music/stations.txt` (three stations), `music/README.md` (credits).

## Verification

- The bank probe (scratch `probe/banks.mjs`): ram00/ram01 differ at $1c01 as they should.
- `node --test tools/*.test.mjs`: 53 pass. `node tools/radio.mjs music/neon-mile.txt` = build/radio-tune.inc.
- After steps 3-4: `make` leaves the C64 files byte for byte as before (loader, ld, sleazeburg64-ingame and
  -unpacked, against scratch copies); `make test-c128` 2 pass. Not yet checked: the SID against the model frame
  by frame (step 6), the keys, the panel's row 3, frames missed.

## Dead ends

- Earlier tasks': `docs/NOTES.md`, Don't. `radio.init` setting up variables in once_sq overflowed (#172).

## Next

Plan step 6: `tests/e2e/radio128.test.mjs` in x128: the SID each frame against tools/radio.mjs `Radio128` (with
R/N/M, on foot, the siren/heli/honk voices), the panel's row 3 (`RADIO <STATION>: <TITLE>`, colour 14), no
missed frames on a drive. Model it on the C64's radio test (tests/e2e/radio*.test.mjs) and c128.test.mjs.
Recordings of the new tunes: scratch `rec128/` (rec.asm: bank1.asm on a C64, x64sc to wav).

## Subagent files

None.
