# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 3 December 2026: "do #225, the new game after jail". #225: the new game after jail starts as a game
starts: Big Honk back at (808, 840), the player in the red car at the start with the car's message; keep
jail_io's `stx CAMS_FRESH`.

## Plan

1. Do #225: done, but by another session first (#227, merged; #225 closed). This branch's own version was put
   aside for main's (merge ee1c637). Check: main has Big Honk's reset, the start's car and message.
2. Find what main's #225 still misses, with tests run on main first: done. Big Honk, the car and the message
   were right. The gap: busted or wasted in a stolen police car with the police around, the new game began
   with heat 2 (`police.cruiser` ran after `boxed_in` in the pass that goes down). Check: a test failing on main.
3. Fix it and tighten the tests (#230): done. Check: the tests pass, builds clean, no new warnings.
4. Docs, PR #230 retitled, merged when green: in progress.

## Established

- `police.cruiser` now returns while `paused` (the pass that goes down; `go_down` sets it, and `downed` pops
  ready so a paused pass runs no main loop). play.mjs's model does the same.
- Its 5 bytes filled the C64's `tile_room5`: `pickups.dlife_lo`/`dlife_hi` moved to `extra_late` on the C64
  only (a `.segment` in pickups.asm). Room after: C64 tile_room5 1, extra_late 2; C128 0 and 1 (room script).
- Not fixed, unreachable: `stolen` staying 1 after jail if no traffic slot were free (`busted_io` runs
  `foot.out_here` when one is; busted in a car always frees the police car's slot; wasted is on foot only).
- Not a bug: `radio.alarm_car+1` (carCop) left set after jail on Sleazeburg128: set again whenever a car is
  taken, and only anti-theft starts the player's car alarm. The hazard light: `alarm.lit_y` writes HAZARD_LIT
  only on a change from bank 1's `sounds.lit`, so a test that sets one must set both.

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

- Sleazeburg64, PR #230 (branch `claude/confident-euler-70sqzi`): `src/police.asm` (cruiser's paused check),
  `src/pickups.asm` (the drop timers), `tests/e2e/play.mjs` (the model); tests: police.test.mjs's stolen-car
  jail test and a `busted-honk` build test (Big Honk back from elsewhere), jailTillFire checking fire held
  stays in the car and the first message; cams128.test.mjs's jail test starting from a dirty car (assist,
  alarm, hazard light). Docs: NOTES (room), ROADMAP (#225's entry). The C64 prg and Sleazeburg128's change.

## Verification

- On main (07782ad8's tree), the stolen-car jail test fails: "no heat", 2 !== 0. With the fix it passes.
- make and make c128 RC 0; the warnings the same as main's (line numbers aside); tools' unit tests 78/78;
  cams128's "new game after jail" passes.
- Unverified: real hardware; the full e2e locally (CI runs it).

## Dead ends

- bss is full; the drop timers in `low_code` overflow the autopilot build; `pla`/`pla` in boxed_in breaks
  Sleazeburg128's panel room; clearing `stolen` in down_io breaks `foot.out_here`; a label `rest` shadows
  REST (64tass is case-insensitive); the warnings diff without touching src/main.asm first is empty.
- Brakes' timing: a multiply per bisect probe, wc_of by a ror loop, a jsr guard per probe: all too slow.
- cams.asm after brakes.asm: braking's init wrote over the cameras' looks.
- Packing the tests' programs with tools/pack.mjs: every C128 test hung at the title page.

## Next

Candidate tasks; ask the owner which:
- #228: every game starts at St. Invoice hospital, on foot, the car beside it (ROADMAP has the to-do).
- #205: a get-out pass just after a screen swap can be late, on classic too.
- The owner's checks: #212 (ear), #215 and #218 (eye), the C128D, #200 (the play page's shape in a browser).
- #198 and the rest of `docs/ROADMAP.md`.

## Subagent files

None.
