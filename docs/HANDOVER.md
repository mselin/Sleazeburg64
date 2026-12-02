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

1. The setting and the riders. **Merged: #204.**
2. The bank-1 call path, then anti-theft and lane assist. **Merged: #206.**
3. a) The main loop at 2 MHz in the border (#207). **Merged: #208.** b) Emergency braking in bank 1 (the look,
   src/brakes.asm; dial.asm's brake and latch; the models; six braking tests). **Merged: #210.**
4. a) The sounds: car alarms, lane assist's chime, braking's beeps, through the radio's voice 3 in bank 1
   (src/alarm.asm), and bank 1 carried packed. **Merged: #211**; the ear check is #212.
   b-i) Room in bank 0: the radio's dial (keys applied, next tune, row 3's words) moves into bank 1, so a
   sprite frame for the hazard lights fits at $3d80. **Done, PR open** ("Part of #175").
   b-ii) Hazard lights on an alarmed car (design.md: "With each high note its hazard lights flash: 3 × 3 city
   pixels in yellow (7), at its four corners"). Not started.
5. GAGGLE cameras at crossings. Not started.
6. Docs: ROADMAP, NOTES (mention #205, #207); close #175. Not started.

## Established

- Bank 1: src/bank1.asm at BANK1_AT = game.RADIO_BRIDGE+3; c128.asm sets MMU presets A=$3e B=$3f C=$7e and
  RCR $d506=$0e: 8K common at the bottom ($0000-$1fff: car.sine/sin_lo/axis, `ignore` rti at $1056; bank 1's
  NMI uses it) and the top ($e000-$ffff: people's on/down/x/y/spd/wait, traffic's TOP_CODE).
  `.cerror BANK1_AT < $2000`. Not common: SQUARES $bf00, city_map $4700, tile_kind $4500 (bank 1 has its own).
- The bottom interrupt (line 250) goes to 2 MHz at its start: src/irq.asm's panel_on points it at
  BOTTOM_IRQ = radio.bottom on Sleazeburg128 (src/dial.asm: `lda #1; sta VIC_CLOCK; jmp FRAME_BOTTOM`), the
  plain `bottom` on the C64. dial.asm's `irq` then calls `bridge` (bank 0 `sta MMU_LOAD_C`; bank 1 at +3
  `jsr entry; sta MMU_LOAD_A`; bank 0 at +9 `rts`). One fresh bottom IRQ per main-loop pass.
- Since 4b-i the bridge (radio.bridge $3c5a, BANK1_AT $3c5d) passes A = the keys pressed since the last pass
  (dial.KEY_R/M/N) | KEY_ROW (idle asked for row 3's words), X = the flags (F_PAUSED on foot, siren, heli,
  honk); bank 1 returns A = 1 if the music is off (bank 0's `off`, for idle). bank1.asm's `dial` block: `turn`
  (the keys, before the tune), `after` (next tune when one ends; `row` if asked), at the end of entry, after
  assist and sounds, so the look's GUARD_LINE timing is unchanged. `row` writes nothing if a message is up
  (STATUS_LEFT ≠ 0) and sets status.redraw3 if on foot or off. The words come in the bottom IRQ after idle
  asks, the colour one pass later still (row3_colour). radio128.test reads the dial from bank 1 and waits for
  radio.draw == 0 before it checks the row.
- Modern ⟺ zp `$ff` (RIDER_COL) == 13 (SCOOTER); classic 15.
- Common RAM in use: `$073e-$0747` the assist bytes (hold, flip, fast, assist[6], car_assist); the braking bytes
  are 7 in dial.asm's top_low, $fecd-$fed3 (way_on, brake_by, latch, released, tell, speed_lo, look_dir). zp is
  full ($e0-$ff heli/arrow plus RIDER_COL); pages 2 and 3 are used (PAIRS_BACK, HELI_AT). car.box is reached
  through box_bridge (RADIO_BOX_BRIDGE $3c84, bank 1's half at the same address in bank1.asm).
- car.fwd is overwritten after radio.engine, so dial.asm copies speed_lo/fast/look_dir for bank 1.
- Assist byte: 0 none, 1 stopped, else 32-frame steps; bit 7 lane, bit 6 emergency braking (rnd<64, never
  police); masks `and #$3f`. police.fit rolls it on modern (police always armed, else rnd<51; lane if not police
  and rnd<51). traffic.rnd = 16-bit xorshift on seed (src/traffic.asm:154).
- The look (bank 1, per fresh frame, modern, in a car, bit 6): fwd u = (vel.cos + vel.sin)/256 at angle+1;
  detect if u > 154 or u < -51; reach by u>>5 (max(2L, stopping)) ahead, L back; people (on, not down):
  along/across, |across| < 9, dist = along - 11.5, moving = spd and not wait; walls: a bank-1 98x13 bitmap, the
  C64 box test exactly, skipped if the car is already in a wall; cars: the front bumper's 3 points against each
  slot's box; tries 2,10,18... (STEP 8), then a bisect of 4,2,1. Sees = moving or rnd<90 (about one in three);
  forget after 50 frames. Brake = u^2/(512 d) - u/128, d = max(0.25, left-3), capped 60 / 27; ends at v <= 3,
  then the latch (lift off the gas, press again). Bank 0 (dial.asm engine) applies it. Reset on foot.
  Messages: EMERGENCY BRAKING ENGAGED; LIFT OFF THE GAS, THEN PRESS AGAIN (beeps in stage 4).
- The look's time: at 2 MHz, 126 CPU cycles a line (VICE LIN/CYC count 63 VIC cycles). It gives up at
  GUARD_LINE 296 (the main-loop budget: don't raise it), checked before each try and each probe, so a look can
  end ~3 lines past it. Tries start on lines ~263-276 (after sprites.show_frame and the radio player). All the
  speed-ups are exact (brakes-model.mjs is unchanged by them); src/brakes.asm's comments say how (per-direction
  tables, walls by cell, `prune`, the bisect, people by quarter squares).
- 64tass: `<`/`>` take the whole expression after them: `#>qs_lo + 1` is `>(qs_lo + 1)`. Write `#>(x + 256)`.
  (C64 code relies on it in car.asm and title.asm: leave those.) A list can't go on to a new line; far branches
  are an inverted branch + jmp (stayN).
- Bank-0 free space after 4b-i: radio_code ends $3d44 (park's `jmp foot.park`), free to $3dbf (charset +
  HONK_CHAR*8): a sprite frame at $3d80-$3dbf, pointer 246, for the hazard lights. radio_data ($4400) ends $4472.
- An idea for bank 1 writing bank-0 RAM: from $4000-$bfff, `lda #$0f; sta $d506` (16K common at both ends),
  write $0000-$3fff, `lda #$0e; sta $d506`.
- Bank 1 is carried packed (stage 4a). tools/build-c128.sh assembles twice: unpacked, then tools/pack.mjs
  packs BANK1_AT..bank1_top (from the labels, decimal or hex) to build/sleazeburg128-bank1.bin, then again
  with `-D BANK1_PACKED=1 -D BANK1_PACK_FILE=...`, and diffs the two label files (bar bank1_end, BANK1_PA*,
  PACK_BANK1) so nothing moved. c128.asm's to_bank1 copies the packed bytes to PACK_BANK1 = $d000 -
  BANK1_PAGES*256 in bank 1 and unpacks them to BANK1_AT. Now (4b-i): BANK1_AT $3c5d, 12348 bytes packed to
  9823, 39 pages ($a900), bank1_end $f7b5 (must stay below $ff00), the prg 56246 bytes. brakes'
  wall_bits are RLE'd too (`walls_rle`, unpacked by init to `.virtual` $b400-$b8f9). c128.test's test 2
  checks the unpacked bank 1 against the unpacked build.
- Status lines (src/status.asm): say(X) copies to msg_buf ($4050, bank 0); modern's lines are all ≤ 40
  characters, so bank 1 can write PANEL+ROW3 itself and point `text` at it with most=0.
- Stage 4a (merged #211; src/alarm.asm's header has the details): bank 1, per fresh frame on modern, in
  assist.frame after steer, before say (THEFT starts the alarm, LANE the chime, BRAKE the beeps). Voice 3 by a
  bank-1 `busy` byte that radio-player's voice3 honours; HONK first, then a cue, then the alarm. The alarm:
  1000 frames, notes of 12 (1250 Hz high, 850 Hz low), level by distance (quarter squares); its car in common
  `alarm_car` ($ff none, SLOTS the player's car, else a slot); it ends when the slot is off, flooded, no longer
  stopped, or at 1000 frames. assist-model.mjs's Sound models all three; pass() compares voice 3.
- A get-out pass straight after a screen swap can be late on Sleazeburg128, on classic too: #205.

## Changes

- Sleazeburg64: stages 1, 2, 3a, 3b, 4a merged (#204, #206, #208, #210, #211). Branch
  `claude/confident-euler-70sqzi` from main d9386e8: 4b-i (src/dial.asm, src/bank1.asm, tools/radio.mjs's
  emitDial without TUNES, radio128.test, NOTES' bridge). Issues: #205 (get-out late frame), #207 (3a), #212
  (the sounds' ear check).
- Web (the owner's "c128 sleazeburg web display proportions are wrong"): **merged #209** (d8a6f82). The core draws
  the 40-column screen at 2 pixels per C64 pixel but reports the one-pixel shape; site/c128/play.html's EJS_ready
  wraps EJS_GameManager's getRetroArchCfg to add RetroArch's 4:3. Unverified in a browser; asked on #200.

## Verification

- Stage 3b, the look's time: test 10's drive traced ($S/tr, scratch): all 436 looks give the same found/what as
  the model, none gives up; the latest ended at line 296.6, its last guard check at ~293.8.
- assist128 test 7 (a person ahead) caught the 64tass `>` bug in `q_at` (bases one page low, so no person found);
  fixed, and the traced run of test 7 passes. Test 10's drive had no person in the lane, so it missed it.
- Stage 4a, the packed walls: `make test-c128` 23/23 (1m48s) with the new test that bank 1's cells match car.box
  for all 196x196 cells; the decoded walls_rle is byte-identical to the old wall_bits; the C64 prg identical.
- Stage 4a, the sounds: `make test-c128` 26/26 in 2m02s (assist128 13/13, with the chime's and the beeps' registers
  frame by frame, and two alarm tests: its notes and gate frames, the radio held, its level at 100-295 px,
  its word at frame 351, its end at 1000 frames, the police car's word, its end when the car floods).
  `make` + cmp: the C64 prg is byte-identical to $S/base.
- Stage 3a: 3000-frame drive: busiest pass publishes 223 lines after the bottom interrupt, 0 late frames.
- Stage 4b-i: `make c128` builds (prg 56246 bytes, bank 1's 12348 bytes packed to 9823); the C64 prg identical to
  $S/base; `node --test "tools/*.test.mjs"` 63/63; `make test-c128` 26/26 in 2m16s.
- Unverified: a real C128D (keyboard read, timing, the braking's feel); the play page in a browser (#200).

## Dead ends

- Brakes timing: a multiply per bisect probe (~8 lines a hit), wc_of by a ror loop (~160 cycles), a jsr guard
  per probe: all too slow. `abort` must leave by look_end (the timing test runs to look_end). Don't reorder the
  tune after the look (an ear judgement for the owner).
- `64tass --labels` gives only top-level labels: add `--vice-labels` for scoped ones (`al e0 .heli:d`).
- In play, `title_page.difficulty` is gone (unpacked over); read RIDER_COL. `L['people.RIDER_COL']` is
  undefined (a constant), so tests name the address (`RIDER_COL = 0xff`).
- `$01bc-$01bf` is not free: police's `rd` (src/police.asm:750-753).
- 64tass `/` of integers is integer division: alarm.asm's pitch() needs `16777216.0` (else the SID low byte
  is off by one against the model's).
- More bank-1 room by shuffling tables: packing bank 1 whole (build-c128.sh) is what made room.
- 64tass is case-insensitive: a constant `ROW` clashes with a label `row`, and an include's `TUNES` shadowed
  the `tunes` block inside bank1.asm's dial (so emitDial no longer writes TUNES).

## Next

Merge 4b-i's PR when green. Then 4b-ii: the hazard
lights' frame at $3d80 (pointer 246), drawn by bank 1; squares at the car's rotated corners (render.js ±8,
±3.5); 8 faces (the pattern is 180° symmetric). Remove worktrees $S/base, $S/main128, $S/webfix and $S/headsrc
at the end of #175.

## Subagent files

None.
