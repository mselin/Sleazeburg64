# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 3 December 2026: "do #225, the new game after jail". #225: after the jail ending, the new game starts
in a fresh city (#219), but unlike the browser's (`resetGame` then `startGame`) Big Honk stays where he was
(design.md: "A new game finds him on the west bank at (808, 840)") and the player starts on foot at the police
station with the BUSTED line, where a game starts in a car at the start tile with the first message (MSG_CAR).
Keep jail_io's `stx CAMS_FRESH` (Sleazeburg128's cameras put back up).

## Plan

1. Room: about 70 lasting bytes. Check: every build assembles for real (RC 0, no errors, no -Wwrap-pc).
   Status: done (left: the C64's main code 11 bytes, 1 in the autopilot build and Sleazeburg128).
2. The restart: police.asm's new_game (low_code) after jail_io: foot off, car.spin 0, foot.hint (MSG_CAR),
   fire_was 1, main.asm's start_state to cam_lo..car.colour, honk.afresh to honk.pos..jay; Sleazeburg128:
   HAZARD_LIT 0, and bank1.asm's afresh (cams.renew, sounds.gone, assist.afoot, brakes.afoot, CAR and CAR_COP
   0). Check: make, make c128 RC 0, all 16 builds. Status: done.
3. An old bug the new stolen-car jail test found: busted or wasted in a stolen police car, cruiser put the heat
   back to 2 in the same pass. Fix: cruiser does nothing while paused (5 bytes; the C64's drop timers moved from
   tile_room5 to extra_late for them). Check: police.test's jail/bust/wasted tests pass; the stolen test fails
   without the check. Status: done.
4. Tests: police.test's jail tests (jailTillFire: in the car at the start, MSG_CAR, not stolen, fire held), the
   stolen-car jail test, a Big Honk jail test in a build with him; cams128's jail test (the car's assist, alarm
   and hazard bytes); each fails with its change taken out. Status: done.
5. Docs (ROADMAP #225 done, NOTES room note and Sleazeburg128 note, this file), make e2e, PR closing #225 (it
   changes the C64 prg), merge when green. Status: docs done; e2e passed; PR #230 open, CI to pass.

## Established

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

- Sleazeburg64, #225, branch `claude/confident-euler-70sqzi` (from main 2556ea4): src/main.asm (start in boot,
  start_state, inits_done, cam_lo/cam_hi moved), car.asm (place gone, the multiply's shared tail `signed`),
  honk.asm (afresh), pickups.asm and traffic.asm (variables and tables moved for room), police.asm (new_game,
  jail_io, cruiser's paused check), assist.asm and brakes.asm (`afoot` labels), bank1.asm (afresh); tests:
  play.mjs (newGame), honk-, brakes- and assist-model.mjs, police.test.mjs, cams128.test.mjs. The C64 prg
  changes (45643 bytes), and Sleazeburg128's (56582).

## Verification

- make, make c128 RC 0; all 16 builds (and SPAWN=0) RC 0 with no errors or wrap; warnings as main's
  ($S/wbase.txt); src lines ≤ 115; tools' unit tests 78/78.
- Negative checks, each failing as it should: new_game's Honk copy (the Honk jail test, "Big Honk fire: a new
  game"); jail_io's `sta stolen` (the stolen-car jail test, "the traffic fire: a new game"); new_game's
  `sta foot.fire_was` (busted $99, "the player fire: a new game"); cruiser's paused check (the stolen test);
  bank 1's afresh and the HAZARD_LIT clear (cams128's jail test).
- make e2e: 231/232; the one fail was pack.test still stopping at the removed `car.place`. Now it stops at
  police.init's entry (after the unpacking and the copies up, before anything is set up): pack.test 2/2.
  tools/emulator-test.sh RC 0.
- Unverified: anything on a real C64 or C128D; by eye, the new game's first picture (the tests compare it with
  the model's).

## Dead ends

- bss is full: the drops' timers can't move there. In low_code they run the autopilot build 5 bytes into the
  passers-by's frames (main.asm's check): extra_late on the C64 instead.
- pla/pla in boxed_in (to skip cruiser) breaks Sleazeburg128's panel room.
- Clearing `stolen` in down_io breaks foot.out_here (the car left is a police car still): jail_io clears it.
- A label named `rest` shadows REST (64tass is case-insensitive): -Wshadow warnings. Named `inits_done`.
- pave_look in the pass that goes down: not reachable as far as the code shows (wasted in a car comes from
  gun.update, after police.watch; struck on foot skips it; boxed in is slow). Not changed.
- Brakes' timing: a multiply per bisect probe, wc_of by a ror loop, a jsr guard per probe: all too slow.
- More bank-1 room by shuffling tables: packing bank 1 whole is what made room.
- Packing the tests' programs with tools/pack.mjs: every C128 test hung at the title page.
- CI in an Actions outage: a lost pull request event wants a new commit; never an empty one, nor closing and
  reopening.

## Next

Merge PR #230 (closes #225) when green; merge main in if it falls behind.
Then candidate tasks; ask the owner which:
- #205: a get-out pass just after a screen swap can be late, on classic too.
- The owner's checks: #212 (ear), #215 and #218 (eye), the C128D, #200 (the play page's shape in a browser).
- #198 and the rest of `docs/ROADMAP.md`.

## Subagent files

None.
