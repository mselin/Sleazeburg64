# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 4 December 2026: "do #233". #233: late frames at heat 5 driving flat out in circles (found measuring
#198, not caused by it). Main had 113 late frames with the stick up and left and 215 up and right over 12 drives
of 400 frames each, against 16 driving straight; the worst, from (600,24) heading north, up and right: 69 late.
Not looked into: which part of the pass runs long while turning (new tiles at a corner in two directions, the
police closing in, crashes), or whether the radio's frames after the bottom interrupt add to it.

## Plan

1. Rewrite this file for #233: done.
2. Reproduce the worst drive and see each frame: its kind (screen move, colour memory, other), where its pass
   ends, which are late. Check: a scratch probe gives main's late count on that drive. Done.
3. Time each routine of the main loop in the late passes against the same kind of pass in time. Check: the
   routine (or routines) that run long when turning are named, with lines. Done (see Established).
4. Make it fit: exact savings first, then moving work out of the busy frames. Check: the turning drives at heat
   5 have no (or far fewer) late frames, the straight ones none more, the models unchanged. Exact savings done
   (59 late of 400 on the worst drive, was 70; the 120-drive probe 262, was 354): not enough. The rest gives
   something up, so it is the owner's: measured trade-offs go to #233 as a comment. Done but the comment.
5. A test that drives in circles at heat 5. Check: it fails on main and passes. Done: police.test.mjs, the
   worst drive held to at most 59 late (main 70: fails); to be lowered to 0 when the rest of #233 lands.
6. Notes (NOTES' frame budget, ROADMAP), PR "part of #233" (changes the C64 and C128 prgs), merge when green;
   the comment on #233 for the owner. Check: merged, comment posted. PR #236 open (merging when green); the
   comment is posted (issuecomment-7416132683). Then #233 waits for the owner's choice of trade-off.

## Established

- Main cde02a1 (#198 merged: the radio holds in lines 225-249). Scratch probe198m.mjs (5 starts x 4 angles x
  3 sticks, 400 frames each, heats from HEATS, the police test's quiet build HONK 0 SPAWN 0; putCar, putHeat
  with cool 60000, 60 frames, then the stick): it counts each drive's late frames and lists them.
- Scratch probe233.mjs (one drive, AT/ANGLE/STICK/HEAT/N; per pass: kind, the raster at each main-loop call
  site, the end): the worst drive (600,24) angle 0 stick 9 heat 5 has 70 late in 400; stick 1: 8; heat 3: 6.
  probe233c.mjs times car.update's parts; probe233w.mjs any routine's parts (SITES '@label' or '+label' after
  a jsr, FROM/TO/RET, NOSORT=1).
- Where the time goes (lines; worst drive, colour pass / move pass): the colour pass reaches `ready` at ~70-80
  and must publish by 250 (~172 lines). Its game part before video.follow: median 190, 90th pct 204, max 208.
  Move pass (starts ~266, publishes, copies 55-125 lines): median end 233, 90th pct 306. A late colour pass
  waits a whole frame (stuck regime). Total work per two frames > 624 lines.
- By routine (turning h5 colour/move; straight h5 colour; turning h3 colour): foot (car.update) 73/65, 37, 70;
  police.watch 37/31, 33, 17; sprites.plan 24/20, 21, 11; pickups.show 16/14, 18, 16; water 8/1; status 5/3.
- Turning adds ~36 to car.update: steer 13 (0.5 straight), trig + fwd/lat muls 16 (7), tyres + muls 12 (5),
  move_y 8 (3: angle 0 is east, straight changes only x); move_x 11 either way (an axis whose pixel changes
  runs `lead` + traffic.bump, ~8-10 lines). mul is a quarter-square table multiply (~70-90 cycles), ~10 a
  frame when turning plus a trig recompute.
- Heat 5 adds the helicopter: ~20 lines in police.watch (paint_heli on: drift `each` both axes 6.5, in_view +
  3 sprites.add 7.3, lit+face 2.8, about 1.9, paint_look 1.7, siren 2.1) and ~12 in sprites.plan (sort).
- Late colour passes on main's worst drive: 44 on time with too long a game part, 26 starting late after a long
  copy. Colour game part (start to video.follow) pct 10/25/50/75/90: 171/181/190/195/204, max 208; ~172 lines
  there (start ~75, publish by ~248). No plain passes turning flat out, so video.ahead gets no time.
- sprites.plan (probe233s.mjs): n about 5.8 things a pass; the sort 7-8 lines, the fill 13-15.
- Exact savings made (branch): the sort with no init loop and a fast path for one in place (stable as before),
  the fill with a down-counter and fewer stores; mul takes v in X/A (no copy into mv). Colour pass means:
  plan 23.5 -> 17.1, foot 73.4 -> 71.9; game part pct 164/170/183/190/198, max 202. low_more has 0 bytes left
  (spin_hit loads its operand through ldy for the test). The colour routine (video.asm, ~6800 cycles) and mul
  are already near the floor.
- Already waiting in busy (colour) frames: car.asm:569 sprite step turn, pickups.update, taking, drops reached,
  traffic.rest, people.update, frames.make, make_lit, status (row 3), main.asm `stay`. water.update skips
  screen-move frames, so at speed it runs only in colour passes.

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

- Sleazeburg64, branch `claude/confident-euler-70sqzi` (on main 9a0494e): this file; src/sprites.asm (plan's
  sort and fill), src/car.asm (mul_c/mul_s take v in X and A; spin_hit; the mv comment) in da38311; then
  tests/e2e/police.test.mjs (the circles test), docs/NOTES.md (Frame budget, #233), docs/ROADMAP.md (#233)
  in d21212c. PR #236 ("part of #233").

## Verification

- Branch: make and make c128 build, the warnings are main's set; unit tests 79/79; probe233 worst drive 59 late
  (main 70). probe198m (120 drives, heats 5 and 3; sum198.py) main h3 0/3/7 h5 16/115/213 = 354; branch
  h3 0/1/4 h5 2/94/161 = 262 (sticks up/up-left/up-right). The circles test: branch 59 (passes), main 70
  (fails). low_end $3000 in both builds (main $2ffc). Full e2e on d21212c: 235/235.
- V1 (scratch only, never committed: heli `each` skips its drift in busy frames, no making up): worst drive 50
  late; probe198m heat 5: 1/74/128 = 203 (branch 2/94/161 = 257, main 16/115/213 = 344).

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

#233 waits for the owner: the comment on #233 offers (1) the helicopter's drift skipped in colour memory frames,
(2) steering and the tyres likewise with a double step, (3) the helicopter's look every other frame, (4) accept.
On their answer: build it on a new branch, measure with probe233/probe198m (rewrite them from the notes above
if the scratchpad is gone), lower the circles test's limit (59) to what it reaches, 0 if it fits.

## Subagent files

None.
