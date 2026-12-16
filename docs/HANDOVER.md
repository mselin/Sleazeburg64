# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 16 December 2026: "Option 2", the second choice in the comment on #233 (issuecomment-7416132683):
"**Steering and the tyres skip colour memory frames, the next frame taking a double step**: no extra time there,
~25 lines less in the colour frame when turning. The car would handle in steps of two frames, unlike the browser
game's physics, and its model would change. Not measured." Implement, measure, test, document; PR "part of #233",
merge when green; results on #233, which stays open unless the late frames are gone (option 4 is the owner's).

## Plan

1. car.asm: in a busy (colour memory) frame no steer or settle, no sideways speed or tyres (grip_of still, for
   the spin); `owed` set; the next update steers twice the rate (settle twice its step, to at most the rest of
   the way) and runs the tyres' grip and 1/64 twice, then clears owed. car.place clears it at boot (zero page
   is not cleared); taken and fresh_city leave it, as the model does. Check: make, make c128 build; warnings
   main's 26; room fits. **Done.**
2. car-model.mjs the same (owed); the tests that put a car in memory clear car.owed and compare it. Check: unit
   tests, car, foot, police, traffic, honk, people, pickups e2e pass. **Done: unit 79/79, car 15/15, the group
   (honk, traffic, foot, people, pickups, police) 119/119.**
3. Measure probe233 (worst drive) and probe198m (120 drives). Check: numbers here. **Done (Verification).**
4. The circles test's limit (police.test.mjs) to the new worst; full e2e. Check: all pass. **Done: 9; 235/235.**
5. car.asm header, NOTES (#233 bullet, the car), ROADMAP (#233), this file; PR, merge when green; results on
   #233. Check: merged, comment posted.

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

- Option 1 merged as #237, option 3 as #238 (main abcc217), the handover docs as #239.
- Option 2 (branch claude/confident-euler-70sqzi from 70c53fa): src/car.asm (zp `owed`, the last byte below
  `$e0`; `update` steers only when not `busy`; `steer` and `settle` double when owed; new `tyres`: grip_of
  always, then if busy `sta owed`, else the 1/64 and grip loop once or twice; shared X-indexed `less_6`/`less_7`;
  `asr_to` gone; `place` clears owed), tests/e2e/car-model.mjs (owed), play.mjs, car/honk/traffic tests (read,
  compare and clear owed; car.test's putCar keeps the old cell and takes the program's busy while a far redraw
  comes late; the flat-out turn test turns twice after a colour frame), police.test.mjs circles limit 9, NOTES
  (#233), ROADMAP (#233, the handling), this file.

## Verification

- Option 2 (the branch): builds fit, warnings main's 26 (10 + 16); room (room2.sh, C64 and
  C128 with TITLE, C128, WAKE): zp 1 -> 0, main code 27 -> 43 (C64), 8 -> 24 (C128), boot 28 -> 26, 17 -> 15.
  Unit 79/79; car e2e 15/15; honk, traffic, foot, people, pickups, police 119/119. probe233 worst drive 9 (was
  39), straight 0. probe198m h3 0/0/0 h5 0/8/31 = 39 (was 144); the worst of the 120 is now (600,24) c000
  up-right, 20 (was 21). Circles test at limit 9 passes. Handling (scratch cmp/, main's model vs this, no
  VICE): flat out turning 1000, 0, 1000, ... where main turns 500 a frame; a one-frame tap ends within 2 px and
  2 directions, a short slalom within 5 px; long circles drift apart (chaotic). Not judged by eye.
  Full e2e (circles limit 9) 235/235, unit 79/79.
- Main 06a17b0 (#236): probe233 worst drive 59 late; probe198m h3 0/1/4 h5 2/94/161 (sticks up/up-left/
  up-right); the circles test holds the worst drive to 59. Full e2e there 235/235.
- Option 3 (f49fb1f): builds fit, warnings main's 26; unit 79/79; police e2e 52/52 (the model held every pass).
  probe233 worst drive 39 (was 50). probe198m h3 0/1/4 h5 1/45/93 = 139 (was 208), 144 in all (was 213).
  probe-lag.mjs (the model, held to the program every pass; off = re-listed vs afresh, the larger axis): worst
  drive 76 of 400 frames re-listed, 40 exact, mean 0.89 px, max 4; up 101/102 exact (one 4); up-left 4, max 1;
  (296,208) c000 up-right 56, 44 exact, max 3. Never shown or gone a frame late. Rotor and body pointers are
  last frame's, so either can change a frame late. Not judged by eye. Full e2e (limit 39) 235/235.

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

Step 5: PR "part of #233" open; merge when green, then post the results on #233 (draft scratch c233-opt2.md).
After that, #233 waits for the owner (option 4: living with what is left).

## Subagent files

None.
