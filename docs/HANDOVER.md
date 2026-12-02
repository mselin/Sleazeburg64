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
   a) Places and look. **Merged #217** (eye check #218): tools/cams.mjs (camSpots), tools/assets.mjs's
   map128/tiles128/chars128.bin (tiles 78/79, chars 118/119) and cams128.bin (the looks); bank 1's
   src/cams.asm draws them on modern, lit while its clock (0-99) is below 34.
   b) Sight, reports (x1.5, the next police car at once, CAM_SEEN every 6 s, flash 1 s), reckless driving
   (crime 2: >125 road, >60 pavement, 4 s per camera), watching holds the heat. **In progress** (Next).
   c) Tampering (car >15 into it, a bullet), the warble alarm 3 s, crime 4, CAM_TAMPER, dark (CAM_DOWN), back
   up 120 s later off screen. Not started.
6. Docs: ROADMAP, NOTES (#205, #207, #212, #215, the cameras' eye check); close #175. Not started.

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
- Emergency braking (bank 1, src/brakes.asm, its header and brakes-model.mjs say how): per fresh frame, modern,
  in a car, bit 6; people, walls (a bank-1 bitmap) and cars ahead; brake applied by bank 0 (dial.asm engine),
  then the latch (lift off the gas, press again). Reset on foot.
- The look's time: at 2 MHz, 126 CPU cycles a line (VICE LIN/CYC count 63 VIC cycles). It gives up at
  GUARD_LINE 296 (the main-loop budget: don't raise it), checked before each try and each probe, so a look can
  end ~3 lines past it. Tries start on lines ~263-276 (after sprites.show_frame and the radio player). All the
  speed-ups are exact (brakes-model.mjs is unchanged by them); src/brakes.asm's comments say how (per-direction
  tables, walls by cell, `prune`, the bisect, people by quarter squares).
- 64tass: `<`/`>` take the whole expression after them: `#>qs_lo + 1` is `>(qs_lo + 1)`. Write `#>(x + 256)`.
  (C64 code relies on it in car.asm and title.asm: leave those.) A list can't go on to a new line; far branches
  are an inverted branch + jmp (stayN).
- The hazard lights (4b-ii; src/alarm.asm `hazard`, dial.asm's shade/show): bank 1 draws HAZARD_FRAME ($3d80,
  pointer 246) and HAZARD_LIT ($3dbf) by RCR $0f; bank 0 lists them the next pass (assist-model.mjs's Sound).
- Free bank-0 RAM after 4b-ii: radio_code to ~$3d7f is in use; radio_data ($4400) has the shade/show code.
- Bank 1 is carried packed (stage 4a). tools/build-c128.sh assembles twice: unpacked, then tools/pack.mjs
  packs BANK1_AT..bank1_top (from the labels, decimal or hex) to build/sleazeburg128-bank1.bin, then again
  with `-D BANK1_PACKED=1 -D BANK1_PACK_FILE=...`, and diffs the two label files (bar bank1_end, BANK1_PA*,
  PACK_BANK1) so nothing moved. c128.asm's to_bank1 copies the packed bytes to PACK_BANK1 = $d000 -
  BANK1_PAGES*256 in bank 1 and unpacks them to BANK1_AT. Now (5a): BANK1_AT $3c5d, 13115 bytes packed to
  10190, bank1_end $f924 (must stay below $ff00), the prg 56613 bytes. brakes'
  wall_bits are RLE'd too (`walls_rle`, unpacked by init into its `.virtual` tables). c128.test's test 2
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
- Bank 1's includes (src/bank1.asm): assist, alarm, cams, brakes. brakes stays last: its init writes tables
  into `.virtual` space from (* + 255) & $ff00 (q_lo first); c128.asm's `.cerror bank1_top > brakes.q_lo`.
- The title page in a test, classic: fire counts only once frame_up has run (got_keys' X = 1), so run to
  `title_page.frame_up`, then fire (cams128.test.mjs's run()). Modern: D for one got_keys read (riders128).
- The cameras' model (tests/e2e/cams-model.mjs) takes the clock from the program at the first pass (it runs
  on the title page, which the models don't follow), then steps it each frame; play.mjs's World({cams}).

## Changes

- Sleazeburg64: stages 1, 2, 3a, 3b, 4a, 4b-i, 4b-ii merged (#204, #206, #208, #210, #211, #213, #216).
  5a merged #217 (29fc623). Branch `claude/confident-euler-70sqzi` at main 29fc623: 5b. Issues: #205 (get-out
  late frame), #207 (3a), #212 (the sounds' ear check), #215 (hazard lights' eye check), #218 (cameras' eye).
- Web (the owner's "c128 sleazeburg web display proportions are wrong"): **merged #209** (d8a6f82). The core draws
  the 40-column screen at 2 pixels per C64 pixel but reports the one-pixel shape; site/c128/play.html's EJS_ready
  wraps EJS_GameManager's getRetroArchCfg to add RetroArch's 4:3. Unverified in a browser; asked on #200.

## Verification

- Earlier stages: each merged with `make test-c128` all green (27/27 at 4b-ii, 2m28s) and the C64 prg
  byte-identical to $S/base; 3b's look traced (436 looks as the model, none gives up, latest end at line
  296.6); 3a's 3000-frame drive 0 late frames; 4a's packed walls match car.box for all 196x196 cells.
- Stage 5a: `node --test "tools/*.test.mjs"` 70/70; `make` + cmp: the C64 prg identical to $S/base; `make
  c128` (13115 bytes of bank 1 packed to 10190, bank1_end $f924); cams128.test.mjs 3/3 alone (4.3 s: the
  spot's character and colour; 100 frames on modern, clock, look and glyphs each frame, 34 lit, none late, the
  picture lit and unlit; classic: the clock still, a lit camera put back, the picture the C64's);
  `make test-c128` 30/30 in 2m23s.
- Unverified by eye: the cameras' look (build/screenshot-c128-cam.png, a CI artifact; zoomed here: head, light
  and pole where meant); the hazard lights (#215); the sounds by ear (#212).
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
- cams.asm after brakes.asm: braking's init wrote its tables over the cameras' looks (the glyphs read as a
  quarter-squares ramp); the release build hid it by page alignment. Hence the order and the guard.

## Next

5b, designed (browser: js/cams.js; a crime the camera sees x1.5, hurry = police.chase_wait 0; the sidewalk line
said before its crime; top-ups (police.asm:929 officer_down, :1036 cruiser) unboosted). Room: io_late 3 bytes;
bank-0 gaps $3d45-$3d7f (59), $44ec-$44ff (20), $3735-$3747 (19). Common: status heat/points/cool $eb9e-$eba2,
player_at $0400, cam_lo/hi zp $02-$05 (window top-left), car.ground $7f (4 = pavement/plaza), foot.on $56c.
1. tools/cams.mjs: per camera a 24x24-cell (8 px) sight table from sees() (d<=90, wall every 4 px), unit tests.
2. Bank 0 (`.if C128 != 0`): `jsr boost` at status.heat_a: if cam_flat, clear it; else if CAM_SEES (common,
   $ff none) valid: CAM_SAW = it, A += A/2 rounded up, chase_wait = 0, CAM_MARK = 1; then A = max(A,
   cam_least), cam_least = 0. say's `jmp said` -> said128 (CAM_MARK = 0). take_io: jack128 (cam_least = the
   gap to 2 if heat < 2, A = 32). add_flat for the top-ups. pave_io: say first, then heat_a. A per-pass hook:
   CAM_CRIME (from bank 1) -> add_heat. C64 prg identical.
3. Bank 1 cams.asm per fresh frame, modern: sight (first camera whose table holds player_at's cell); watching
   (heat>0 and seen: cool = 450); reckless (in a car, |fwd|>640 or ground 4 and >307, 200 frames per camera,
   CAM_CRIME = 4); on CAM_SAW: flash 50 frames, a CAM_SEEN line if 300 frames since the last and CAM_MARK
   still 1; per kind, the on-screen camera's look (flashing: lit in clock mod 25 7-12, 19-24).
4. cams-model.mjs and e2e tests (sight, x1.5, hurry, line, flash, reckless, watching, top-ups); `make
   test-c128` green. Then 5c, stage 6. Remove worktrees $S/base, $S/main128, $S/webfix, $S/headsrc at the end.

## Subagent files

None.
