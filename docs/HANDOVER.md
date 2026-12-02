# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

Finished. The owner, 1 December 2026: "do #175, the modern difficulty". #175 (part of #173): Sleazeburg128 gets
the browser game's two difficulties, CLASSIC (where a visit starts) and MODERN, set on the title page; modern
brings driver assistance (lane assist, emergency braking, anti-theft, their status lines), car alarms, GAGGLE
cameras at crossings, and scooter riders in place of skaters. The C64 build stays classic only (#123).

## Plan

All done, one pull request per stage, each merged when green.

1-4. The setting and the riders (#204); the bank-1 call path, anti-theft and lane assist (#206); the main loop
   at 2 MHz in the border (#208; #207); emergency braking (#210); the sounds through voice 3, bank 1 carried
   packed (#211); the radio's dial into bank 1 (#213); hazard lights on an alarmed car (#216).
5. GAGGLE cameras: places and look (#217); sight, reports, reckless driving, the heat held (#221); bank 1
   packed by tools/bitpack.mjs (#222); tampering, the alarm, down and back up (#223).
6. Docs (ROADMAP's #175 entry, NOTES' "Sleazeburg128's modern difficulty"), this file, CI's time limit; closes
   #175: in #223 as well, since an Actions outage held 5c's run.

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
- Common RAM in use: $073e-$0747 (assist bytes), $fecd-$fed3 (braking), CAM_SEES $3d78, CAM_SAW $3d79,
  CAM_CRIME $3d7a, HAZARD_FRAME $3d80 and HAZARD_LIT $3dbf. zp is full; pages 2 and 3 are used.
  `$01bc-$01bf` is police's `rd`.
- Packing: build-c128.sh and tests/e2e/game.mjs assemble twice (unpacked, then `-D BANK1_PACKED=1`) and diff
  the labels; both must pack alike. 17441 → 10066 bytes, 40 pages, bank1_end $f8e1 (must stay below $ff00).
  c128.asm's to_bank1 is 188 bytes (≤ 255). Braking's quarter squares at brakes.LOW = $2000, under the code.
- Time: GUARD_LINE 296 is the main-loop budget (don't raise it). The cameras' watch is 4-8 lines (probe of 1500
  passes of assist128 test 11, 0 late). Not probed: a camera alarmed or down on a busy drive.
- The title page in a test, classic: run to `title_page.frame_up`, then fire (cams128.test.mjs's run()).
  Modern: D for one got_keys read (riders128). The player at STAND (230,262) is seen by camera 2.
- 64tass: `<`/`>` take the whole expression after them (`#>(x + 256)`); `/` of integers is integer division;
  case-insensitive (`ROW`/`row`, `again`/`AGAIN`); a list can't wrap; lines ≤ 115 characters; `--vice-labels`
  gives scoped labels.

## Changes

- Sleazeburg64, #175: #204, #206, #208, #210, #211, #213, #216, #217, #221, #222 merged; #223 (stages 5c and
  6, branch `claude/confident-euler-70sqzi`) closes #175. The C64 prg is unchanged throughout.
- CI: the build job's limit is 25 minutes (was 15). main's run for 6ee1310 was cancelled at 15 on a slow
  runner; a run is about 11.
- Web (the owner's "c128 sleazeburg web display proportions are wrong"): #209 merged (d8a6f82): play.html's
  EJS_ready wraps getRetroArchCfg to add RetroArch's 4:3. Unverified in a browser; asked on #200.

## Verification

- Every stage: make and make c128 RC 0, the C64 prg byte-identical to main's, tools' unit tests green,
  `make test-c128` green (36/36 at 5c, 2m29s), and CI green before merging.
- #223's CI: a run started by hand on 0ecc3b6 went green (build in 9 minutes, under the new limit of 25).
- c128.test's test 2: bank 1 after the 6502 unpacker equals the unpacked build.
- Unverified: by ear the sounds and the cameras' warble (#212); by eye the hazard lights (#215) and the
  cameras up, flashing and down (#218; screenshots in CI's artifact); #205's late frame; anything on a real
  C128D; the play page in a browser (#200).

## Dead ends

- Brakes' timing: a multiply per bisect probe, wc_of by a ror loop, a jsr guard per probe: all too slow.
- cams.asm after brakes.asm: braking's init wrote over the cameras' looks; the release build hid it.
- The cameras looking at all 17 each pass: 18-26 lines, 19 late passes in 1500. Tile box for everything:
  still 18-25. Sight over all 17: about 4 lines more than the column lists.
- More bank-1 room by shuffling tables: packing bank 1 whole is what made room.
- Packing the tests' programs with tools/pack.mjs: every C128 test hung at the title page.
- CI in GitHub's Actions outage (2 December 2026): #223's pull request event was lost. A `workflow_dispatch`
  run on the branch went green, but the ruleset still said "Required status check "build" is expected" for
  30 minutes after. GitHub's advice was a new commit; never an empty one, nor closing and reopening.

## Next

Candidate tasks; ask the owner which:
- #219's fresh city after jail, the cameras' alarms and downs included (the browser places them afresh).
- #205: a get-out pass just after a screen swap can be late, on classic too.
- The owner's checks: #212 (ear), #215 and #218 (eye), the C128D, #200 (the play page's shape in a browser).
- #198 and the rest of `docs/ROADMAP.md`.

## Subagent files

None.
