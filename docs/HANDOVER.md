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
   (src/alarm.asm), and bank 1 carried packed. **Done, PR open** ("Part of #175"): `make test-c128` passes
   with the new assist128 tests and the C64 prg is byte-identical to $S/base. An ear-check issue for the owner.
   b) Hazard lights on an alarmed car. Not started.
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
  speed-ups are exact (brakes-model.mjs is unchanged by them):
  - per-direction tables (dk = LOOK_DIR ^ (way & $80)) built once by brakes.init from c128.asm's mover: f, its
    size and sign, step, offsets, 4f/2f, COL_QW, a page each in d_cols ($6800 in bank 1);
  - walls by `wcx, wcy` (box's cell in the high byte), qx_page/qx_bit per column; the car's own boxes tested
    only at the first wall hit; try_a (walls) / try_b (walls and cars) by s_first, s_last;
  - cars: `prune` (|c - car| < near_r inline, s range), keep's union along the major axis widened by COL_QW,
    the minor axis first, cars_1 when one car is kept; cars_q is a `jmp` stay8 points at q_xn/q_yn/q_x1/q_y1;
  - the bisect `probe_by` 4, 2, 1 from lo_from / ox - step, guard inline;
  - people: r bound by reach (r^2 MIN_F2 <= (lim-1)^2 + (ACROSS-1)^2, MIN_F2 65242, capped 89; near_rp = r+1,
    neg_rp = 256-r); products by quarter squares v c = q(v+c) - q(v-c) (qs_lo/qs_hi, q(n) at n + 384;
    g_mul/h_mul with Y = v + 128, bases set by set_q via the `q_at` macro only when dk changes, q_dk).
- 64tass: `<`/`>` take the whole expression after them: `#>qs_lo + 1` is `>(qs_lo + 1)`. Write `#>(x + 256)`.
  (C64 code relies on it in car.asm and title.asm: leave those.) A list can't go on to a new line; far branches
  are an inverted branch + jmp (stayN).
- Bank-0 free space: radio_code ends ~$3cf3 (~205 free before $3dbf); radio_page ends ~$447d (~130 free).
- Bank 1 is carried packed (stage 4a). tools/build-c128.sh assembles twice: unpacked, then tools/pack.mjs
  packs BANK1_AT..bank1_top (from the labels, decimal or hex) to build/sleazeburg128-bank1.bin, then again
  with `-D BANK1_PACKED=1 -D BANK1_PACK_FILE=...`, and diffs the two label files (bar bank1_end, BANK1_PA*,
  PACK_BANK1) so nothing moved. c128.asm's to_bank1 copies the packed bytes to PACK_BANK1 = $d000 -
  BANK1_PAGES*256 in bank 1 and unpacks them to BANK1_AT. Now: BANK1_AT 15505, bank1_top 27535, 38 pages
  ($aa00), 9497 bytes packed, bank1_end $f66f (~2190 free before $ff00), the prg 55920 bytes. brakes'
  wall_bits are RLE'd too (`walls_rle`, unpacked by init to `.virtual` $b400-$b8f9). c128.test's test 2
  checks the unpacked bank 1 against the unpacked build.
- Status lines (src/status.asm): say(X) copies to msg_buf ($4050, bank 0); modern's lines are all ≤ 40
  characters, so bank 1 can write PANEL+ROW3 itself and point `text` at it with most=0.
- Stage 4a's design (src/alarm.asm, bank 1, per fresh frame on modern, in assist.frame after steer, before say;
  it reads `msg` before say clears it: THEFT starts the alarm, LANE the chime, BRAKE the beeps):
  - voice 3: a bank-1 `busy` byte; radio-player's voice3 (under `.if BANK1`, after the HONK check) holds the
    radio's note while busy. HONK has priority (the sound writes nothing, its timers run on); a cue has priority
    over the alarm, which counts on underneath. The frame the sound takes the voice: AD/SR, ctrl gate off.
  - the alarm: 1000 frames (20 s), notes of 12 frames (0.25 s), high 1250 Hz then low 850 Hz, pulse; each note
    a restart frame, 11 on, the low note's last frame off. The distance from player_at to the car: d = 0 in it;
    else quarter squares q(|dx|)+q(|dy|) (bank 1's q_lo/q_hi), heard if < 20306 (d < 285), level 15 - k (k the
    thresholds 100(k+1)^2 it reaches; rate table [4,4,4,4,4,5,5,5,6,7,8,8,9,9,10,0]). Not heard: the radio
    has the voice for that note. Its status line at frame 350 if near (sum < 22500, d < 300), at the next cue
    with no message up: the cop's for a police car, else one of five by rnd (CHANCES 43,86,128,171,214).
  - the chime (LANE): 988 Hz then 784 Hz triangle, 17 frames; the beeps (BRAKE): three 1760 Hz pulse beeps
    of a frame, 16 frames. tests/e2e/assist-model.mjs's Sound models all three; pass() compares voice 3
    ($d40e-$d414) with the program whenever the model knows it.
  - the alarm's car: common bytes in dial.asm's top_low: alarm_car ($ff none, SLOTS the player's car, else a
    slot) and car_cop (police.stolen on getting in: not common). It ends when its slot is off, flooded (sink),
    or no longer stopped (assist & $3f != 1), or at 1000 frames. One alarm at a time.
  - messages: say by pointer and length tables (11 lines, > 256 bytes).
- A get-out pass straight after a screen swap can be late on Sleazeburg128, on classic too: #205.

## Changes

- Sleazeburg64: stages 1, 2, 3a, 3b merged (#204, #206, #208, #210). Branch `claude/confident-euler-70sqzi`
  from main 26606bf. Issues: #205 (get-out late frame), #207 (3a).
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

## Next

Merge stage 4a's PR when green, then stage 4b: hazard lights on an alarmed car (the browser game's
specs/design.md, car alarms). Remove worktrees $S/base, $S/main128, $S/webfix and $S/headsrc at the end of #175.

## Subagent files

None.
