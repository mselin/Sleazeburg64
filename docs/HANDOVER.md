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
2. Find room. Check: the room script shows no negatives: done.
3. Implement. Check: make, make c128 RC 0; no new warnings vs main: done (warnings the same).
4. Tests. Check: they pass, and the new one fails on main: done.
5. Docs (ROADMAP #225, #228; NOTES' room, build options, come_back), PR (closes #228), merge when green:
   PR open, waiting on CI.

## Established

- Every game starts on foot at the hospital in the shipped builds (`WAKE=1`, the Makefile): `inits` ends with
  `police.fresh_city`, as the new game after jail does; `awake` → `step_out` (shared with `busted_io`), MSG_WAKE,
  `put_at` Y = 9. Test builds without `WAKE` start in the red car at START_X, START_Y. Details: NOTES' "Every
  game starts at the hospital" bullet, and main.asm's header.
- In a WAKE test, the first pass holds fire (foot.init's fire_was 1, as from the title page): pass 0 then FIRE
  is a fresh press, a punch.
- Panel row 0 on foot: `'$000000 HEAT ***** HP?????          FIST'`; row 1 is redrawn a frame after getting in.
- Owner's calls, flagged in the PR: the first message is shorter (no fund, no jobs) and the player faces east.
- Room left (C64/Sleazeburg128): `io_code` 1/6, the texts 3/1, `extra_late` 9/≥16, `low_more` 4/4,
  `tile_room3` 0/0. The next feature needing I/O-area room has to find it first.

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

- Sleazeburg64, branch `claude/confident-euler-70sqzi` (from main c160b9f): 2b80294 (the asm, Makefile, tests,
  NOTES, ROADMAP), then the C128 and disk tests on foot, assist.asm's afresh comment, NOTES' build options and
  this file. PR closes #228.

## Verification

- make, make c128: OK, warnings the same as main's. Tool unit tests 78/78. tools/emulator-test.sh: OK.
- e2e, all files: pass (police 51, cams128 10, c128 6, disk 2, foot 18, pickups 9, honk 8, assist128 14, car 15,
  water 5, traffic 21, panel 5, people 11, gun 4, heat 3, riders 3, riders128 3, radio128 4, radio-game 2,
  title-page 2, pack 2, player 1, screen 2, city-viewer 22, music 8, radio 2).
- On main, with the branch's tests: the WAKE test fails at "the player first, fire held from the start" (the
  player starts in the car).
- Not checked: real hardware; by eye, the start picture beyond `assertPicture`.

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

#228 is done once its PR merges. Candidates, for the owner to pick: #198 (the car radio holds in about a third
of frames flat out), #205 (a late frame after a screen swap on Sleazeburg128), #187 (banners along the top of the
view), #46 (car handling from the design), #35 (fighting on foot: fists and the knife). Room is the first thing
to check for any of them.

## Subagent files

None.
