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
3. a) The main loop at 2 MHz in the border (#207). **Merged: #208 (738e6b6).** b) Emergency braking in bank 1.
   Steps: (i) RCR $0e (8K common bottom and top), bank 1's own vectors gone (committed 9f35690); (ii) bank-1
   wall bitmap, squares table, the look (src/brakes.asm); (iii) dial.asm brake/latch, masks $3f; (iv) models
   (tests/e2e/brakes-model.mjs, assist-model.mjs, car-model.mjs) and six assist128 braking tests: wall ahead,
   backing, a person walking, a standing and a driving car, none (unseen; lane assist only), a 1500-frame drive
   in traffic. (v) The look's time: no look may abort (the model has none). Speed-ups (all exact): 1 direction
   tables, 2 lazy in-a-wall check, 3 tries in two phases, 4 each_car's range test inline, 5 cars_on unrolled
   per bumper point, 6 hit_b's lo from ox - step, 7 cars_on along f's major axis first (`cars_by`), A try_b's
   quick reject (`cars_q`), B the bisect's probes unrolled (`probe_by`, 4f/2f tables) **done**; also the
   radio player's note table (n_lo/n_hi, tools/radio.mjs), which frees ~2.9 lines on a read_event frame.
   Done when assist128 passes with aborts 0, `make test-c128` passes and the C64 prg is byte-identical to
   $S/base; then one PR, merged when green.
4. Car alarms and the assistance's sounds (chime, beeps). 5. GAGGLE cameras. Not started.
6. Docs: ROADMAP, NOTES (mention #205, #207); close #175. Not started.

## Established

- Bank 1: src/bank1.asm at BANK1_AT = game.RADIO_BRIDGE+3; c128.asm sets MMU presets A=$3e B=$3f C=$7e and
  RCR $d506=$0e (8K common at the bottom and the top; 9f35690). The radio's bottom-IRQ hook (src/dial.asm `irq`)
  runs at 2 MHz and calls `bridge` (bank 0 `sta MMU_LOAD_C`; bank 1 at +3 `jsr entry; sta MMU_LOAD_A`; bank 0
  at +9 `rts`). One fresh bottom IRQ per main-loop pass, between the commit and the next `input.read`.
- Modern ⟺ zp `$ff` (RIDER_COL) == 13 (SCOOTER); classic 15.
- Common RAM in use: `$073e-$0747` hold the assist bytes (hold, flip, fast, assist[6], car_assist); the braking
  bytes are 7 in dial.asm's top_low, $fecd-$fed3 (way_on, brake_by, latch, released, tell, speed_lo, look_dir).
  zp is full ($e0-$ff heli/arrow plus RIDER_COL); pages 2 and 3 are used (PAIRS_BACK, HELI_AT).
- car.fwd is overwritten after radio.engine, so dial.asm copies speed_lo/fast/look_dir for bank 1.
- 27% of road tiles are near a wall. The reach table uses acc 180. N1 is top-level (traffic.asm:46): game.N1.
- 64tass: a list can't go on to a new line (join tuples with `..`); far branches are an inverted branch + jmp
  (stayN). The shadow warnings for `fast`, `top`, `step`, `SPEED` are on main already.
- Bank-0 free space: radio_code ends ~$3cf3 (~205 free before $3dbf); radio_page ends ~$447d (~130 free).
- Status lines (src/status.asm): say(X) copies to msg_buf ($4050, bank 0) and sets text/most/left/offset/
  scroll_wait/redraw3; draw_row3 copies 40 bytes from text+offset to PANEL+ROW3. Modern's lines are all ≤ 40
  characters, so bank 1 can write the row itself and point `text` at PANEL+ROW3 with most=0 (no buffer).
- Old code (a08bfa9): car.anti/lane (assist byte: 0 none, 1 stopped, else 32-frame steps, bit 7 lane);
  foot take_io `jmp got` (MSG_NO if assist&$7f==1), park copies car.assist to traffic.assist,x; police.fit
  rolls the assist on modern (police always armed, else rnd<51; steps 17+r/16+r/32; lane if not police and
  rnd<51). traffic.rnd = 16-bit xorshift on seed (src/traffic.asm:154).
- Frame time at the wheel: with 3a, the busiest pass ends ~90 lines before the frame's end (223 of 312 after the
  bottom interrupt); per-frame work can go in the main loop or in bank 1.
- A get-out pass straight after a screen swap can be late on Sleazeburg128, on main's classic too (5b2ed48, the
  3000-frame drive's frame 1831: publish at line 325 of 312). Not the assist (late with assist.frame patched
  to rts as well). Filed as #205; the traffic test leaves out only get-out passes and logs them.

## Design for stage 3b (decided; simplifications go in the docs)

- RCR $d506=$0e: 8K common at the bottom ($0000-$1fff: car.sine/sin_lo/axis, `ignore` rti at $1056) and the top
  ($e000-$ffff: people's on/down/x/y/spd/wait, traffic's TOP_CODE). Bank 1's NMI uses bank 0's ignore.
  `.cerror BANK1_AT < $2000`. Not common: SQUARES $bf00, city_map $4700, tile_kind $4500 (bank 1 has its own).
- Shared bank-0/1 state: 7 bytes in top_low (dial.asm), $fecd-$fed3. car.box is reached through box_bridge
  (RADIO_BOX_BRIDGE $3c84, bank 1's half at the same address in bank1.asm).
- Assist byte bit 6 = emergency braking (rnd<64, never police); masks `and #$7f` -> `and #$3f`.
- Bank-1 look per fresh frame, modern, in a car, bit 6: fwd u = (vel.cos + vel.sin)/256 at angle+1 (car.sine);
  detect if u > 154 or u < -51; reach table by u>>5 (max(2L, stopping)) ahead, L back; people (on, not down):
  along/across, |across| < 9, dist = along - 11.5, moving = spd and not wait; walls: bank-1 98x13 bitmap from
  binary("map.bin")/tiles.bin, the C64 box test exactly, skipped if the car is already in a wall; cars: front
  bumper's 3 points against each slot's box; steps 2,10,18... (STEP 8), then a bisect of 4,2,1. Seen ids; sees = moving or rnd<90;
  forget after 50 frames. Brake = u^2/(512 d) - u/128, d = max(0.25, left-3), capped 60 / 27; ends at v <= 3,
  then the latch (lift off the gas, press again). Bank 0 (dial.asm engine) applies it. Reset on foot.
- Messages: EMERGENCY BRAKING ENGAGED; LIFT OFF THE GAS, THEN PRESS AGAIN (beeps in stage 4).
- Budget: busiest pass ends ~223 lines after the bottom IRQ (~89 spare); prefilter cars once a frame.
- The look's time (bottom IRQ at 2 MHz: 126 CPU cycles a line; VICE LIN/CYC count 63 VIC cycles a line). It
  gives up at GUARD_LINE 296 (main-loop budget: don't raise it); the guard is checked before each try and each
  probe, so a look can end ~3 lines past it. Tries start on lines 270-276. Exact speed-ups (the model,
  brakes-model.mjs, is unchanged by them): wall tries by `wcx, wcy` = (lx 256 + ox) / 8, whose high byte is
  box's cell (Qx = (lx + ox/256) >> 3); a try adds f to them, as STEP is 8. `qx_page, qx_bit` tables per Qx.
  Cars: `prune` drops those the bumper can't reach before lim1 (|f| >= 181/256 along the major axis, so a hit
  needs s > near-13 and s < (far+13) 1.414) and sets s_first, s_last; cars are tried only for sd in
  [s_first, s_last). ox, oy (and step_x/y) are kept only with cars. The bisect: lo from ox - step (cars) or
  from wcx - f (`lo_from`, walls only; low 3 bits of ox are fixed across tries), guard inline.
- Speed-ups 1-3 (in src/brakes.asm, exact: the model is unchanged): brakes.init now runs from c128.asm's mover
  after the game copy (preset C), so it can read car.sine/AXIS. Per direction k = LOOK_DIR ^ (way & $80)
  (car.sine: SIN[k+128] = -SIN[k], axisOf(k^128) = -axisOf(k), checked for all k) it stores DIR_VARS (f,
  fmag/fbig/fsig, step, the 12 offset bytes) a page each in d_cols ($6800 in bank 1) and the axis less 4
  (d_axm, d_aym). The look reads them in place (COL_STEP, COL_OFF: `,x` by dk). walls starts 1; the car's
  three boxes are tested only at the first wall hit (walled -> verify; in a wall: walls = pwalls = 0, as if
  never on). Tries: try_a (walls only) until s_first, try_b (walls and cars, ox/oy from wcx by ox_of) until
  s_last, then try_a again. abort restores the stack from look_sp (it can be reached from verify's jsr).
  Speed-ups 4-6: each_car tests |c - car| < near_r (lim1 + 23) inline; cars_on tries the three bumper
  points in turn (.for with .block), leaving X = dk for try_b's step; hit_b (at_b) takes lo from ox - step.
  A: keep unions the kept boxes along maj (qlo, qhi); stay8 widens them by COL_QW's w = ceil(5 |f across|
  / 256) (the side points are 5 f across from the middle one along maj); cars_q (try_b only) skips the car
  test if the middle point is outside. B: DIR_VARS gained COL_HV4, COL_HV2 (4f, 2f) and COL_QW; lo_set,
  probe2, probe1 are `probe_by` 4, 2, 1 (1: f's own columns), no shifts. bank1_end $fbef (~785 bytes free
  before $ff00); tables end at shl5 $b300 (free to $cfff).

## Changes

- Sleazeburg64: stages 1, 2, 3a merged (#204, #206, #208). Branch `claude/confident-euler-70sqzi` on
  origin/main 738e6b6 + 9f35690 (8K common RAM; not pushed) + the uncommitted 3b work. Issues: #205 (get-out late frame, left open: the C64 has the same path), #207 (3a).

## Verification

- Stage 3b: tracer (wall drive, one car; frames 50-66) after A and B: every look ends 278:60-297:44, aborts 0
  (frame 57, a read_event frame, aborted at 296:17 before them). Before: assist128 tests 8 and 10 aborted.
  tools/radio.test.mjs 12/12 (n_lo/n_hi = NOTE_FREQS, as the octave sums).
- Stage 3b (i): c128 5/5, radio128+riders128+assist128 11/11, C64 prg identical.
- Stage 3a: `make test-c128` 16/16 pass (clock test: top on line 40 every frame, mux after top in 48/50 crowd
  frames; the traffic test no longer logs #205's late get-out). `make`: C64 prg and unpacked byte-identical to
  $S/base. A/B, 3000-frame drive ($S/ab4-debug.test.mjs): busiest pass at the wheel publishes 223 lines after
  the bottom interrupt on modern+assist (was 304 of 312), 219 on classic (was 299); 0 late frames; frame 1831's
  get-out pass at 223 (was late). Top entered on line 40 in all 3000 frames. Unverified: a real C128D.
- Stage 2: models agree every pass in assist128 (anti-theft, clean car, lane, traffic); `make test-c128` 15/15;
  C64 prg byte-identical to $S/base. A/B (3000-frame drive): late at 1831 with or without the assist (#205).
- Stage 1: CI green on 0c8d1ca, merged as #204.
- Unverified (stage 1, in its PR): real C128D keyboard read and timing; the look of the alternating row.

## Dead ends

- Brakes timing: smul per bisect probe (~8 lines a hit), wc_of by a ror loop (~160 cycles), a jsr guard per
  probe: all too slow. `abort` must leave by look_end (the timing test runs to look_end).
- Earlier tasks': `docs/NOTES.md`, Don't. `64tass --labels` gives only top-level labels: add `--vice-labels`
  for scoped ones (`al e0 .heli:d`).
- In play, `title_page.difficulty` is gone (unpacked over); read RIDER_COL. `L['people.RIDER_COL']` is
  undefined (a constant: not in the VICE labels), so tests name the address (`RIDER_COL = 0xff`).
- `$01bc-$01bf` is not free: police's `rd` (src/police.asm:750-753).

## Next

Stage 3b: assist128 is running after A and B (all must pass, aborts 0 in tests 8 and 10). If a look still
aborts: C, a lazy sw/mul8 (only with a car in range) and a cheaper kept-car path; re-trace (`SCEN=edge|wall
FROM= TO= DUMP= node --test $S/tr/aebtr.test.mjs`). Then fix assist128.test.mjs's line-8 comment (now about one
in three), `make test-c128`, `make`, `cmp build/sleazeburg64.prg $S/base/build/sleazeburg64.prg`; commit,
push, PR "Part of #175" ($S/pr3b.md), merge when green. Then stage 4 (car alarms). Remove worktrees $S/base,
$S/main128 and $S/headsrc at the end.

## Subagent files

None.
