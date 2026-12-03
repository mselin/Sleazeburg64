# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 3 December 2026: "do #228, every game starts at the hospital". #228: start on foot at St. Invoice
hospital (`police.HOSPITAL_X`, `HOSPITAL_Y`), the window on it, for the first game and the new game after jail
(`police.fresh_city`); a sedan parked 40 px east, standing, no driver assistance on Sleazeburg128; a first
message in the hospital's words, without the jobs; the pickups' "never where the player starts" follows the
hospital. Room is tight (io_code 1 byte on the C64, 9 on Sleazeburg128).

## Plan

1. Rewrite this file for #228: done.
2. Find room. Check: the room script (`$S/room/room.sh [-D WAKE=1] [-D C128=1]`) shows no negatives: done.
3. Implement (design below). Check: make, make c128 RC 0; no new warnings vs main: done (warnings SAME).
4. Tests: police.test's jail tests, cams128's jail test, play.mjs's freshCity (wake()); new WAKE=1 first-game
   tests (police.test, c128.test); a failing test on main. Check: they pass. Status: police.test 51/51 (the
   WAKE test after a fix); the rest running (`$S/e2e-rest.sh`, `$S/e2e/summary.txt`); main's failure not yet.
5. Docs (ROADMAP #228 and #225's "Where the C64 differs", NOTES' room, memory map, come_back), PR (closes
   #228), merge when green.

## Established

- Browser game: the player at HOSP (304, 232) facing south; `mkCar(sedan, HOSP.x+40, HOSP.y, angle 0, colour
  14)`, parked, never assisted (design.md:501, 925); pickups none within 32 px of the hospital (design.md:239).
- Design as built: weak `WAKE` (main.asm, default 0; the Makefile's two shipped builds pass `-D WAKE=1`).
  main.asm's START_CX/CY = the hospital with WAKE, else START_X/Y's middle: boot puts the window and the car
  there, pickups' START_COL/ROW follow (hospital tile 19, 14). inits with WAKE: `jsr status.init` then
  `#io_gate police.fresh_city`. fresh_city copies car_start ((344, 232), angle 0, LIGHT_BLUE, standing) and
  honk_start, `jmp awake`: `jsr step_out` (out of the car, as busted_io does: a free slot from SLOTS-1 down,
  k from the angle, `water.at_car` → `foot.out_here`: parks it, traffic.mine, foot.on), then MSG_WAKE and
  `put_at` with Y = 9 (on foot at the hospital, the window there). jail_io keeps `jsr busted_io` (it clears
  police.stolen), sets foot.on 0, car.spin 0, C128 `radio.car_assist` 0, fire_was 1. At boot foot.init,
  radio.init give the same. The player faces east (k 0, from the car's angle): the browser faces south.
- Room for it: come_back/come_back2 gone (back_io restores `ready`; downed's back does `jsr gate_back; jmp
  input.read`); gate_officer moved to low_code; busted_io's exit code shared as step_out/water.at_car; m0/m2,
  m3/m15, m11/m1 share a letter; m23 is "you wake up outside " running into m10's first 20 (said copies 40).
- The message: "you wake up outside st. invoice hospital" (40). The browser's 66-character text doesn't fit
  msg_buf (64) or the room; the fund is row 3's line. Owner's call: flag the wording and facing east in the PR.
- Room now (C64/C128, WAKE or not): io_code $d600 1/6; io_late+text $e000 3/1; extra_late 9/≥16; main code
  ≥16/2; low_more 4/4; tile_room3 $4300 0/0; once_sq has ~480 left.
- Build variants: AUTOPILOT=1 (±SPAWN=0), VIEWER=1, WAKE=1 ITEMS=0, C128 WAKE HONK=0 assemble. CROWD=0 fails
  on main too (pre-existing, no test uses it).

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

- Sleazeburg64, branch `claude/confident-euler-70sqzi` (from main c160b9f), uncommitted: src/main.asm (WAKE,
  START_CX/CY), police.asm, status.asm, water.asm, pickups.asm, Makefile; tests/e2e play.mjs (World's `wake`
  option and `wake()`, used by freshCity), pickups-model.mjs (start from the cam), police.test (jailTillFire,
  the new WAKE test), cams128.test, c128.test (WAKE, intoTheCar), disk.test (WAKE); docs ROADMAP (#225, #228),
  NOTES (come_back, #225's table, a #228 room note).

## Verification

- make, make c128: OK; warnings identical to main's (`$S/warn-main.txt`, `$S/warn-new.txt`).
- tools unit tests 78/78. police.test 50/51, then the WAKE test alone passes: it pressed fire after a release
  (a punch, arm 10) where it meant fire held from the title page (foot.init's fire_was 1); fixed.
- Not yet: the other e2e files, tools/emulator-test.sh, a test failing on main.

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

## Next

When `$S/e2e/summary.txt` says DONE: fix failures; run tools/emulator-test.sh; show the WAKE test failing on
main ($S/basewt); comments (assist.asm afresh, bank1.asm:77, jail_io); then commit, PR (closes #228), merge.

## Subagent files

None.
