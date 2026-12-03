# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 3 December 2026: "do #198". #198: the car radio holds in about a third of frames flat out, not one in
forty as src/radio.asm and NOTES say (188 holds in 600 frames at heat 5). Its options, the owner's call because
they change how the tune sounds: leave it and correct the notes; a smaller SKIP sized to the step being played
or to a measured worst case; play from the bottom interrupt (never holds, adds interrupt time every frame).

## Plan

1. Rewrite this file for #198: done.
2. Measure. Check: holds per drive on main, and each frame's cycles by tick: done (below).
3. Prototype a per-tick SKIP table; measure the holds. Check: holds and late frames vs main over many drives:
   done. It adds late frames (below), so it is the owner's call (#232), not this PR's.
4. A uniform smaller SKIP (25, sized to MOST over lines 225-249): measure as in 3. Check: no more late frames
   than main: done (the same 354).
5. The model (tools/radio.mjs) and tests: SKIP's derivation, the radio test's lines; a test that fails on main.
   Check: they pass, and the new ones fail on main: done.
6. Notes (radio.asm, tools/radio.mjs, NOTES' radio and frame budget, ROADMAP), issues #232 (holding by the
   tick, the owner's) and #233 (late frames in circles at heat 5): done. The full e2e run: done. PR #234
   (closes #198), merged when green: in progress.

## Established

- Main c182462, heat 5, flat out north with the arrow (scratch probe198.mjs, 300 frames): 0 late, held 161.
  Frames go by twos: a colour-memory frame's pass ends at 220-249 and the radio holds; the copy frame's pass
  ends about 249, the bottom interrupt runs, and the radio plays at 264-268. So it plays about every other frame.
- The radio's cycles by entry tick (scratch cyc198.mjs, the radio test's program, the whole tune twice):
  ticks 2-4, and tick 5 with no voice in its first two frames, 388 always; tick 5 388 + about 155 a voice in its
  first two frames (at most 848); tick 0 437 + about 210 a voice starting (at most 1071); tick 1 (reading on)
  at most 1261. MOST is 1400. The frequency's octave loop is about 90 of each 155.
- A C64 note table (as Sleazeburg128's) would need about 144 bytes (notes 24-95): no room for it.
- Playing from the bottom interrupt (option 3) would make frames late: the copy frame has no slack (NOTES'
  frame budget, about 600 of 608 lines a two-frame pair at heat 5).
- Sleazeburg128 plays its radio from the bottom interrupt at 2 MHz (dial.asm): #198 is the C64's only.
- radio_code ($3bc0-$3dbf) holds police's siren_off (22 bytes) and the radio (489); 1 byte free. extra_late
  (C64) ends at $f2f7, TOP_CODE $f300: 9 free. `lda VIC_CTRL1 / bmi play` in radio.frame is redundant: lines
  256-311 read as 0-55, never in the hold window (5 bytes).
- Many drives (scratch probe198m.mjs: 5 starts x 4 angles x 3 sticks, 400 frames each, heats 3 and 5, the
  police test's quiet build; held = frames the tick stayed, which counts every frame on foot): main has 354
  late frames, nearly all at heat 5 turning (stick UP|LEFT 113, UP|RIGHT 215); the straight drives 16. Held on
  the drives not on foot: heat 3 straight 1432 of 5600, heat 5 straight 1943 of 5600.
- A per-tick SKIP (20, 24, 8, 8, 8, 17 by the entry tick, from each tick's cycles) holds 1079 and 1387 there,
  but heat 5's straight drives have 21 late frames, not 16 (all 359 vs 354): it plays the cheap ticks (2-4) in
  a colour frame's spare lines, so more of the ticks played after the bottom interrupt are the dear ones (0, 1,
  5), and they eat into the next pass. A trade-off: the owner's (#232).
- SKIP 25 (READ 13 cycles to the raster read; spare(224) 1446 >= 1387 = MOST - READ > spare(225) 1383): late
  354, the same as main (six drives moved by one, three each way); held 3963 of main's 4231, heat 5 straight
  1840, heat 3 straight 1427. It hardly holds less because a colour frame's pass mostly ends in 225-249 anyway.
  The C64 prg changes in two bytes (`sbc #BOTTOM - SKIP`, `cmp #SKIP`); the C128 prgs are byte-identical.

The durable facts are in `docs/NOTES.md` ("Sleazeburg128's modern difficulty", "Sleazeburg128's radio", the
memory map) and in each bank-1 file's header (`src/assist.asm`, `alarm.asm`, `cams.asm`, `brakes.asm`). What is
handy for the next task on top of that:

- Modern ⟺ zp `$ff` (RIDER_COL) == 13; classic 15. In a test, name the address: `title_page.difficulty` is
  unpacked over in play.
- Bank 1: src/bank1.asm at BANK1_AT ($3c5d) = radio.bridge ($3c5a) + 3; MMU presets A=$3e B=$3f C=$7e, RCR
  $d506=$0e (8K common at both ends). Includes assist, alarm, cams, brakes: brakes last (its init writes
  tables from (* + 255) & $ff00; `.cerror bank1_top > brakes.d_cols`).
- The bridge passes A = keys | KEY_ROW, X = the flags; bank 1 returns A = 1 if the music is off. dial.asm's
  `irq` calls it once a main-loop pass from the bottom interrupt (line 250), which sets 2 MHz.
- Common RAM in use: $073e-$0747 (assist bytes), $fecd-$fed3 (braking), CAM_SEES, CAM_SAW and CAM_CRIME
  ($3d7b-$3d7d in the release build; some test builds differ: name them), HAZARD_FRAME $3d80, HAZARD_LIT
  $3dbf, CAMS_FRESH $07ff (the helicopter's fifth frame's last byte: jail_io sets it, bank 1's entry calls
  cams.renew). zp is full; pages 2 and 3 are used.
  `$01bc-$01bf` is police's `rd`. The I/O-area code ends at $d5f7, 9 bytes below IO_MORE ($d600).
- Packing: build-c128.sh and tests/e2e/game.mjs assemble twice (unpacked, then `-D BANK1_PACKED=1`) and diff
  the labels; both must pack alike. 17479 → 10083 bytes, bank1_end $f8f2 (must stay below $ff00).
  c128.asm's to_bank1 is 188 bytes (≤ 255). Braking's quarter squares at brakes.LOW = $2000, under the code.
- Time: GUARD_LINE 296 is the main-loop budget (don't raise it). The cameras' watch is 4-8 lines (probe of 1500
  passes of assist128 test 11, 0 late). Not probed: a camera alarmed or down on a busy drive.
- The title page in a test, classic: run to `title_page.frame_up`, then fire (cams128.test.mjs's run()).
  Modern: D for one got_keys read (riders128). The player at STAND (230,262) is seen by camera 2.
- `assertPicture` stops at `frame.bottom`, partway into the next pass: `pass` once more before putting anything
  anywhere (the jail test's first try put the player on foot mid-pass, and the passers-by's `half` differed).
- 64tass: `<`/`>` take the whole expression after them (`#>(x + 256)`); `/` of integers is integer division;
  case-insensitive (`ROW`/`row`, `again`/`AGAIN`); a list can't wrap; lines ≤ 115 characters; `--vice-labels`
  gives scoped labels.

## Changes

- Sleazeburg64, branch `claude/confident-euler-70sqzi` (from main c182462): SKIP 25 in src/radio.asm and
  tools/radio.mjs (with BOTTOM, MOST, READ, spare), a unit test of SKIP's derivation, an e2e test flat out at
  heat 5 (radio-game), NOTES, ROADMAP and this file: PR #234, closes #198. Issues #232 and #233 filed.

## Verification

- make, make c128: OK, warnings the same as main's. Tool unit tests 79/79. The radio e2e files (radio,
  radio-game): 5/5.
- On main, with the branch's tests: the SKIP unit test fails (no READ export), and the flat-out test fails
  ("played from below the city's picture in 0 frames").
- e2e, all files: 234/234 pass. tools/emulator-test.sh: OK.
- Not checked: real hardware; by ear, the tune holding a third of the frames flat out.

## Dead ends

- bss is full; the drop timers in `low_code` overflow the autopilot build; `pla`/`pla` in boxed_in breaks
  Sleazeburg128's panel room; clearing `stolen` in down_io breaks `foot.out_here`; a label `rest` shadows
  REST (64tass is case-insensitive); the warnings diff without touching src/main.asm first is empty.
- Brakes' timing: a multiply per bisect probe, wc_of by a ror loop, a jsr guard per probe: all too slow.
- cams.asm after brakes.asm: braking's init wrote over the cameras' looks.
- Packing the tests' programs with tools/pack.mjs: every C128 test hung at the title page.

- Dropping `jsr busted_io` from jail_io: police.stolen stays set, so the hospital car becomes a police car.
- heli_font has no room for a message (m4 30 + the title tables 10 = 40).
- Never `cd /home/user/gta-c64`: read it with `git -C /home/user/gta-c64 show origin/main:<path>`.
- #198: a per-tick SKIP adds late frames (#232); a C64 note table has no room; playing from the bottom
  interrupt makes the copy frames late.

## Next

#198 is done once its PR merges. Candidates, for the owner to pick: #232 (holding the radio by the tick: the
owner's trade-off), #233 (late frames flat out in circles at heat 5), #205 (a late frame after a screen swap on
Sleazeburg128), #187 (banners along the top of the view), #46 (car handling from the design), #35 (fighting on
foot). Room is the first thing to check for any of them.

## Subagent files

None.
