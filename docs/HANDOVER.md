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
   sprite frame for the hazard lights fits at $3d80. **Merged: #213.**
   b-ii) Hazard lights on an alarmed car (design.md: "With each high note its hazard lights flash: 3 × 3 city
   pixels in yellow (7), at its four corners"). **Done on the branch, PR to open.** Check: assist128's hazard
   test passes, `make test-c128` all green (27), the C64 prg byte-identical to $S/base.
5. GAGGLE cameras at crossings (design.md "GAGGLE cameras", ~752-785). Not started; design under Next.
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
- The hazard lights (4b-ii): tools/assets.mjs hazardFrame(k) makes build/hazard.bin (8 faces x 64; a face 8-15
  is the same turned round). Bank 1's alarm.asm `hazard` (after sounds.frame, every frame) lit = modern && left
  && hi; face = (ALARM_ANGLE+8)>>4 for the player's car, else traffic.face,x; &7. It draws HAZARD_FRAME ($3d80,
  pointer 246, bank 0) and HAZARD_LIT ($3dbf, its byte 63) by RCR $0f from code at $4000-$bfff, then RCR $0e.
  Bank 0 (dial.asm radio_data) reads them the next pass: `shade` (SHADE, from traffic.shade_at and police)
  lists the lights after the alarmed car (YELLOW|$40, its x/y); `show` (SHOW_PLAYER) for the player's car
  lists the car as traffic and makes sprite 0 the lights (yellow), and swaps a HAZARD_SPRITE NEXT_SP back to
  CAR_SPRITE before foot.show. A high note is 12 frames, a low 13: 24 lit frames in any 50.
- Models: Sound.hazard() in assist-model.mjs (drawn, lit; frameLit = the IRQ's, used by the next pass's list);
  play.mjs pass() takes the list's lights from frameLit before the step, `zeroHazard` for sprite 0; sprites()
  gives the lights hazardBitmap(sound.drawn). Traffic.show(cam, hazard) lists them after the alarmed slot.
- Free bank-0 RAM after 4b-ii: radio_code to ~$3d7f is in use; radio_data ($4400) has the shade/show code.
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

- Sleazeburg64: stages 1, 2, 3a, 3b, 4a, 4b-i merged (#204, #206, #208, #210, #211, #213). Branch
  `claude/confident-euler-70sqzi` from main d9c4f00: 4b-ii, the hazard lights (PR to open). Issues: #205
  (get-out late frame), #207 (3a), #212 (the sounds' ear check).
- Web (the owner's "c128 sleazeburg web display proportions are wrong"): **merged #209** (d8a6f82). The core draws
  the 40-column screen at 2 pixels per C64 pixel but reports the one-pixel shape; site/c128/play.html's EJS_ready
  wraps EJS_GameManager's getRetroArchCfg to add RetroArch's 4:3. Unverified in a browser; asked on #200.

## Verification

- Earlier stages (3a, 3b, 4a, 4b-i): each merged with `make test-c128` all green (26/26 at 4b-i, 2m16s) and the
  C64 prg byte-identical to $S/base; 3b's look traced (436 looks as the model, none gives up, latest end at
  line 296.6); 3a's 3000-frame drive 0 late frames; 4a's packed walls match car.box for all 196x196 cells.
- Stage 4b-ii: `node --test "tools/*.test.mjs"` 64/64; `make` + cmp: the C64 prg identical to $S/base; the new
  assist128 hazard test passes alone (the player's car: 50 frames, 24 lit, sprite 0 and the list, every frame's
  picture against the model; a car left, face 9: listed after it, its frame; the alarm ended: no lights);
  `make test-c128`: RESULT_PENDING.
- Unverified by eye: how the lights look; the player's car on a multiplexed sprite in front of or behind
  others with each note; a crowded line dropping it.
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

Ship 4b-ii (commit, push, PR "Part of #175: hazard lights on an alarmed car", merge when green). Then stage 5,
the GAGGLE cameras (design.md ~752-785; js/cams.js, CAM in js/config.js; read-only in /home/user/gta-c64): 17
crossings where 3*avenue + 2*street is a multiple of 5, at the first pavement/plaza corner round from the
south-east, 22 px each way; modern only. Its C64 note: a table of 17 places and a character or two each; what a
camera sees as a list of the characters it watches, worked out ahead. Pieces: the places table (a tools/*.mjs
and a unit test), the look (pole, camera, red light timing), sight (90 px, buildings/trees block, water not),
crime x1.5 and the next police car at once, reckless driving (crime 2: >125 road, >60 pavement, 4 s per
camera), watching holds the heat, CAM_SEEN words every 6 s, tampering (car >15 into it; the warble alarm
3 s, crime 4, CAM_TAMPER), dark (CAM_DOWN), back up after 120 s off screen. Likely several PRs. Then stage 6
docs. Remove worktrees $S/base, $S/main128, $S/webfix and $S/headsrc at the end of #175.

## Subagent files

None.
