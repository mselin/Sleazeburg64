# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 1 December 2026: "do #175, the modern difficulty". #175 (part of #173): Sleazeburg128 gets the browser
game's two difficulties, CLASSIC (where a visit starts) and MODERN, set on the title page; modern brings driver
assistance (lane assist, emergency braking, anti-theft, their status lines), car alarms, GAGGLE cameras at
crossings, and scooter riders in place of skaters. The C64 build stays classic only (#123). The modern work #123
took out (a08bfa9) can come back under `C128=1`, with its tests; bank 1 holds new code and data.

## Plan

One pull request per stage, each merged when green.

1-4. **Merged:** the setting and the riders (#204); the bank-1 call path, anti-theft and lane assist (#206); the
   main loop at 2 MHz in the border (#208; #207); emergency braking in bank 1 (#210); the sounds through voice 3
   and bank 1 carried packed (#211; ear check #212); the radio's dial into bank 1 (#213); hazard lights on an
   alarmed car (#216; eye check #215).
5. GAGGLE cameras at crossings (design.md "GAGGLE cameras", ~752-785; js/cams.js in gta-c64, read-only).
   **Merged:** a) places and look, chars 118/119, lit while the clock (0-99) < 34 (#217; eye check #218);
   b) sight, reports, reckless driving, watching holds the heat (#221); b') bank 1 packed by tools/bitpack.mjs
   (#222). c) Tampering, alarm, down, back up: **pull request open.** The down look, SAID_TAMPER/SAID_DOWN,
   alarm.asm's warble, cams.asm's tamper/alarm/down/back up, every CAM_CRIME calls the next police car; the
   models; 9 cams128 tests; the cameras' time and braking's quarter squares under bank 1's code (below).
6. Docs: ROADMAP, NOTES (see Next); close #175. Not started.

## Established

- Bank 1: src/bank1.asm at BANK1_AT = game.RADIO_BRIDGE+3; c128.asm sets MMU presets A=$3e B=$3f C=$7e
  and RCR $d506=$0e: 8K common at the bottom ($0000-$1fff: car.sine/sin_lo/axis, `ignore` rti at $1056; bank
  1's NMI uses it) and the top ($e000-$ffff: people's on/down/x/y/spd/wait, traffic's TOP_CODE).
  `.cerror BANK1_AT < $2000`. Not common: SQUARES $bf00, city_map $4700, tile_kind $4500 (bank 1 has its own).
- The bottom interrupt (line 250) goes to 2 MHz at its start: src/irq.asm's panel_on points it at
  BOTTOM_IRQ = radio.bottom on Sleazeburg128 (src/dial.asm: `lda #1; sta VIC_CLOCK; jmp FRAME_BOTTOM`), the
  plain `bottom` on the C64. dial.asm's `irq` then calls `bridge` (bank 0 `sta MMU_LOAD_C`; bank 1 at +3
  `jsr entry; sta MMU_LOAD_A`; bank 0 at +9 `rts`). One fresh bottom IRQ per main-loop pass.
- Since 4b-i the bridge (radio.bridge $3c5a, BANK1_AT $3c5d) passes A = the keys pressed (dial.KEY_R/M/N) |
  KEY_ROW (idle asked for row 3's words), X = the flags; bank 1 returns A = 1 if the music is off. bank1.asm's
  `dial`: `turn` (the keys, before the tune), `after` (next tune; `row` if asked) at the end of entry.
- Modern ⟺ zp `$ff` (RIDER_COL) == 13 (SCOOTER); classic 15.
- Common RAM in use: `$073e-$0747` the assist bytes (hold, flip, fast, assist[6], car_assist); the braking bytes
  are 7 in dial.asm's top_low, $fecd-$fed3 (way_on, brake_by, latch, released, tell, speed_lo, look_dir). zp is
  full ($e0-$ff heli/arrow plus RIDER_COL); pages 2 and 3 are used (PAIRS_BACK, HELI_AT). car.box is reached
  through box_bridge (RADIO_BOX_BRIDGE $3c84, bank 1's half at the same address in bank1.asm).
- car.fwd is overwritten after radio.engine, so dial.asm copies speed_lo/fast/look_dir for bank 1.
- Assist byte: 0 none, 1 stopped, else 32-frame steps; bit 7 lane, bit 6 emergency braking (rnd<64, never
  police); masks `and #$3f`. police.fit rolls it on modern (police always armed, else rnd<51; lane if not police
  and rnd<51). traffic.rnd = 16-bit xorshift on seed (src/traffic.asm:154).
- Emergency braking (bank 1, src/brakes.asm, its header and brakes-model.mjs say how): per fresh frame, modern,
  in a car, bit 6; people, walls (a bank-1 bitmap) and cars ahead; brake applied by bank 0 (dial.asm engine),
  then the latch (lift off the gas, press again). Reset on foot.
- 64tass: `<`/`>` take the whole expression after them: `#>qs_lo + 1` is `>(qs_lo + 1)`. Write `#>(x + 256)`.
  (C64 code relies on it in car.asm and title.asm: leave those.) A list can't go on to a new line; far branches
  are an inverted branch + jmp (stayN).
- The hazard lights (4b-ii; src/alarm.asm `hazard`, dial.asm's shade/show): bank 1 draws HAZARD_FRAME ($3d80,
  pointer 246) and HAZARD_LIT ($3dbf) by RCR $0f; bank 0 lists them the next pass (assist-model.mjs's Sound).
- Bank 1 is carried packed. tools/build-c128.sh assembles twice: unpacked, then tools/bitpack.mjs (5b': my
  own bit-coded LZ, its header says how; tools/pack.mjs stays for the C64) packs BANK1_AT..bank1_top to
  build/sleazeburg128-bank1.bin, then again with `-D BANK1_PACKED=1 -D BANK1_PACK_FILE=...`, and diffs the two
  label files (bar bank1_end, BANK1_PA*, PACK_BANK1) so nothing moved. c128.asm's to_bank1 (188 bytes, ≤ 255)
  copies the packed bytes to PACK_BANK1 = $d000 - BANK1_PAGES*256 in bank 1 and bank1_unpack unpacks them to
  BANK1_AT. tests/e2e/game.mjs builds the tests' programs the same way, and must pack alike (with pack.mjs
  every C128 test hung at the title page). At 5c: 17441 bytes packed to 10066, 40 pages, bank1_end $f8e1
  (must stay below $ff00: 1567 bytes free), the prg 56546 bytes. brakes' wall_bits are RLE'd too (`walls_rle`,
  unpacked by init into its `.virtual` tables). c128.test's test 2 checks bank 1 unpacked against the build.
- Bank 1's own RAM from $2000 (brakes.LOW) to its code (BANK1_AT $3c5d) was unused: braking's quarter squares
  (q_lo..qs_hi, 10 pages, made by init) are there since 5c, out of reach under RCR_16K (alarm.asm and cams.asm
  read none of them then); `.cerror`s in c128.asm. Its other tables start at (bank1_top + 255) & $ff00 and must
  end by $d000.
- The cameras' time per pass (cams.asm's upkeep and watch; their comments say how): `troubles` lists the
  alarmed or down (only those are checked to come back up and for view); sight rams the camera it finds (the
  car's reach, ±13 px, is in that camera's square and no other's: tools/cams.test.mjs); the tile box only while
  a player's bullet flies; sight looks only at init's list for the player's column of 256 px (2-6 cameras).
  Probe (1500 passes of assist128 test 11): watch 4-8 lines, irq median 13, 0 late (main: 5-7, 14, 0 late).
- The look's time (brakes): GUARD_LINE 296 is the main-loop budget (don't raise it); src/brakes.asm says how.
- Status lines (src/status.asm): say(X) copies to msg_buf ($4050, bank 0); modern's lines are all ≤ 40
  characters, so bank 1 can write PANEL+ROW3 itself and point `text` at it with most=0.
- Stage 4a (merged #211; src/alarm.asm's header has the details): bank 1, per fresh frame on modern, in
  assist.frame after steer, before say (THEFT starts the alarm, LANE the chime, BRAKE the beeps). Voice 3 by a
  bank-1 `busy` byte that radio-player's voice3 honours; HONK first, then a cue, then the alarm. The alarm:
  1000 frames, notes of 12 (1250 Hz high, 850 Hz low), level by distance (quarter squares); its car in common
  `alarm_car` ($ff none, SLOTS the player's car, else a slot); it ends when the slot is off, flooded, no longer
  stopped, or at 1000 frames. assist-model.mjs's Sound models all three; pass() compares voice 3.
- A get-out pass straight after a screen swap can be late on Sleazeburg128, on classic too: #205.
- Bank 1's includes (src/bank1.asm): assist, alarm, cams, brakes. brakes stays last: its init writes tables
  into `.virtual` space from (* + 255) & $ff00 (d_cols first); c128.asm's `.cerror bank1_top > brakes.d_cols`.
- The title page in a test, classic: fire counts only once frame_up has run (got_keys' X = 1), so run to
  `title_page.frame_up`, then fire (cams128.test.mjs's run()). Modern: D for one got_keys read (riders128).
- 5b's bytes: build/cams128-sight.bin (tools/cams.mjs: 8 lists of 17, x, y, origin x, y as lo/hi; 17 tables of
  72 bytes, 24x24 cells of 8 px, bit at row*3 + (col>>3), mask $80>>(col&7)). Bank 0 (`.if C128 != 0`):
  status.heat_a `jsr boost`, common CAM_SEES $3d78 ($ff none), CAM_SAW $3d79 (bit 6 a line said since),
  CAM_CRIME $3d7a (bank 1 writes it only when 0; dial.done adds it), cam_flat, cam_least; said128; police
  add_flat unboosted. Bank 1 src/cams.asm (its header says how): `watch` in assist.frame after brakes.frame,
  before count; `frame` every bottom IRQ.
- The cameras' model (tests/e2e/cams-model.mjs, play.mjs's World({cams})) takes the clock from the program at
  the first pass, then steps it. Per pass: the program's pass, cams.done (crime, boosted), late cams.frames,
  assist.step (brakes, cams.watch, count, ...) or, cams-only modern, watch then car.fast = $80, then the fresh
  cams.frame. The player at STAND (230,262) is seen by camera 2, not 0: tests find it by place.

## Changes

- Sleazeburg64: stages 1, 2, 3a, 3b, 4a, 4b-i, 4b-ii merged (#204, #206, #208, #210, #211, #213, #216).
  5a merged #217 (29fc623), 5b #221 (4f51bb5), 5b' #222 (6ee1310). Branch `claude/confident-euler-70sqzi`:
  5c done (2147315, e52be52 and the time's commit), its pull request open. Issues: #205 (get-out
  late frame), #207 (3a), #212 (the sounds' ear check), #215 (hazard lights' eye check), #218 (cameras' eye).
- Web (the owner's "c128 sleazeburg web display proportions are wrong"): **merged #209** (d8a6f82). The core draws
  the 40-column screen at 2 pixels per C64 pixel but reports the one-pixel shape; site/c128/play.html's EJS_ready
  wraps EJS_GameManager's getRetroArchCfg to add RetroArch's 4:3. Unverified in a browser; asked on #200.

## Verification

- Stages 1-5b': each merged with `make test-c128` all green (32/32 at 5b') and the C64 prg byte-identical to
  $S/base; 3b's look traced (latest end at line 296.6); 4a's packed walls match car.box; 5b' bitpack round
  trips, and c128.test's test 2: VICE's bank 1 after the 6502 unpacker equals the unpacked build.
- Stage 5c: make and make c128 RC 0; the C64 prg identical; tools 78/78; `make test-c128` 36/36 in 2m29s;
  the probe above (a scratch test, not committed).
- Unverified by eye: the cameras' look (build/screenshot-c128-cam.png and -cam-down.png, CI artifacts),
  the hazard lights (#215); by ear: the sounds (#212), the alarm's warble. Not probed: the cameras' time while
  one is alarmed or down on a busy drive.
- Unverified: a real C128D (keyboard read, timing, the braking's feel); the play page in a browser (#200).

## Dead ends

- Brakes timing: a multiply per bisect probe (~8 lines a hit), wc_of by a ror loop (~160 cycles), a jsr guard
  per probe: all too slow. `abort` must leave by look_end (the timing test runs to look_end). Don't reorder the
  tune after the look (an ear judgement for the owner).
- In play, `title_page.difficulty` is gone (unpacked over); read RIDER_COL (a constant, so tests name the
  address, `RIDER_COL = 0xff`). `$01bc-$01bf` is not free: police's `rd` (src/police.asm:750-753).
- 64tass: `/` of integers is integer division (alarm.asm's pitch() needs `16777216.0`); case-insensitive
  (`ROW` clashes with `row`, `again` with `AGAIN`; an include's `TUNES` shadowed bank1.asm's `tunes`);
  `--labels` gives only top-level labels, `--vice-labels` scoped ones too (`al e0 .heli:d`).
- cams.asm after brakes.asm: braking's init wrote its tables over the cameras' looks (the glyphs read as a
  quarter-squares ramp); the release build hid it by page alignment. Hence the order and the guard.
- 5c's first upkeep looked closely at all 17 cameras each pass: 18-26 lines, 19 late passes in 1500 (assist128
  tests 4, 8, 9, 11 failed). The tile box for everything: still 18-25 lines. Sight over all 17: ~4 lines more.
- More bank-1 room by shuffling tables: packing bank 1 whole (build-c128.sh) is what made room.

## Next

Merge 5c's pull request when green (merge main in if it falls behind), then unsubscribe. Then stage 6: ROADMAP
(#175's items done), NOTES (the cameras' time and deviations from cams.asm's header, bank 1 packed by bitpack,
#205, #207, #212, #215, #218, the warble and down look's checks; a new game after jail keeps the city, the
cameras' alarms and downs too, where the browser's resetGame starts afresh), HANDOVER's finished state; a pull
request; close #175; remove the worktrees $S/base, $S/main128, $S/webfix and $S/headsrc.

## Subagent files

None.
