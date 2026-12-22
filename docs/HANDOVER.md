# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 18 December 2026, on #247 (issuecomment-7853324635: options 1 the police cars' own checks wait in
colour memory frames, 2 Big Honk stands still in them too, 3 leave it): "Do option 1". #247: on the C64's game
build at heat 5, driving slowly, the frame that works out colour memory is often late (87 of 204 in the probe).

## Plan

1. Measure; exact savings (none worth having); options on #247. Done; the owner chose 1.
2. Option 1: in a busy pass, lit_switch stops after backup_tick and own_switch; watch skips patrols and the
   cars' loop; `around` and patrol_near kept. Model, a test that fails on main, docs. Done.
3. Verify: builds and room, warnings 10 + 16, unit, full e2e, emulator-test.sh, the probe. Done.
4. PR "Part of #247", merge when green; on #247 the result, and ask whether to live with what is left. Check:
   merged, comment posted. Done: #249 merged (main 1a04d13), issuecomment-7857201524.
5. The owner, 22 December 2026: "Close 247". Closed (issuecomment-7937928239); ROADMAP and NOTES say so. Done
   when this docs PR merges.

## Established

- #247 (scratch probe247.mjs per call site, probe247w.mjs a routine's parts, probe247s.mjs every pass by the
  frame counter with SKIP/REALLY/CAP, prof247*.mjs stepping profiles, cf247.mjs estimates; heat 5, in the car,
  under 180 speed, 6 places x 4 headings x 200 passes, the game build): a pass has ~296 lines from its start
  (16 after the bottom interrupt, line 250) to line 250 next frame; a late pass also carries that interrupt
  (~16 lines), so publish times split at 310/320. Colour pass: colour memory ~106 lines (7.3 cycles a
  character), edges 15 (column) or 19 (row), the rest ~150 median; 87 of 204 late (swap 46, other ~222 of
  3190, the other mostly stuck at the top edge or boxed in). Heading doesn't matter: east had 2 police cars
  near (median), the rest 5-6; police.watch 30-50 lines with 5-6 (lit_switch 12-16, the per-car loop 17-22).
  Swap passes leave ~11 lines idle (median). Really skipping in colour passes: police per-car work
  (with_heat to its jsr on_foot) 87 → 66; with honk.update too 55; water.update ~4 lines more. At most 4 or 3
  chasing (police.allowed's cpy status.heat): 87, 96 (no lever). Top speed 1024 (4 px a frame): flat out a
  colour frame about every other frame.
- For option 1: lit_switch starts with `jsr backup_tick` (keep it running); watch clears `around` at its top
  (keep the frame before's); shove clears traffic.blocked for a charging car. Room: HIGH_CODE (police, foot) 1
  byte; extra_late 9, panel page 5, stack page 4, texts 3, io 1.
- #241 survey (git grep -i hvsc; Makefile; .github/workflows/build.yml): CI runs `make`, `make c128`, `make
  test`; none builds `build/tune-*` (only `$(MUSIC_PRG)`, `make music`, via tools/sid.mjs:106, which curls
  `hvscBase` + path when `.cache/sid/` lacks the file). music.test.mjs writes made-up tunes with its own
  manifest, and sid.mjs never fetches then. ROMs come from raw.githubusercontent.com (vice.mjs, vice-lib.sh);
  site/ has no HVSC link. www.hvsc.de/download/C64Music serves both pinned files byte for byte (sha256), and
  www.hvsc.de/search?sid= the same page as c64.org's. Through this session's proxy www.hvsc.c64.org answered
  too; the certificate it shows a browser was not seen from here.
- #233's probes (scratch probe198m.mjs many drives, probe233.mjs one drive's per-call-site lines, probe233w.mjs
  any routine's parts) and its timings are in git (HANDOVER.md at main ce9de15) and docs/NOTES.md.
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

- #205 is done and closed (#248, main f44f9ba).
- #247 option 1 (branch claude/confident-euler-70sqzi, from main f44f9ba): src/police.asm (header; watch: the
  no-heat path `stx around`, with heat `lda busy / bne cars_done` before the cars' loop, `inc around`;
  lit_switch: after backup_tick and own_switch `ldx busy / beq + / rts / + stx around`; patrols after the
  busy test), tests/e2e/play.mjs (policeWatch takes busy: ownSwitch alone, no patrols, no loop, chaseWait
  only), tests/e2e/police.test.mjs (the new test), docs/NOTES.md (Frame budget), docs/ROADMAP.md (#247), this
  file. The first full e2e: 236/237, the stolen car's one-frame Space press lost in a busy pass, so own_switch
  runs every frame (before the busy test). patrols moved after the test (no bytes): 72 late → 69.
  PR #249 merged (main 1a04d13) after main 088ad32 (#246, the panel's messages packed six bits a character)
  was merged into it.
- #247 closed, 22 December 2026 (live with 69 of 204; option 2 not done). Branch restarted from main b2a7096
  (#250 the size pass, #251 jobs): docs/ROADMAP.md (#247 closed), docs/NOTES.md (Frame budget), this file.

## Verification

- Room: HIGH_CODE 1 byte as before, extra_late 1 (was 9); Sleazeburg128 builds; warnings 10 + 16. Unit 79/79.
  The new test passes, and fails on main's police.asm (the officer out in the colour pass). Full e2e 237/237
  (the final code); emulator-test.sh ok. Probe (probe247s.mjs, N=200): colour late 87 → 69 of 204,
  publish p50 305 → 287; all 355 → 338 of 3598. Not judged by hand or on real hardware.
- After merging main 088ad32: both build; warnings 12 + 18, the same as main (its status.asm adds `packed`);
  HIGH_CODE 1 byte, extra_late 9. Unit 79/79; e2e police, panel and music 66/66. CI again on the push.

## Dead ends

- A probe that ends a pass with runTo(main_loop + 3) and starts the next with the same runTo skips a pass
  (VICE runs on to the next hit): probe205b first did, and saw "consecutive colour passes" and no get-outs.
  The same for back-to-back hops (to of one = from of the next). Raster line deltas wrap after a frame: count
  frames by `frame.count`. A switch for an option in src won't build (HIGH_CODE): move the PC from the probe.
- #247: the swap pass has no time for the edges; the split's waits are timed to the cycle; colour memory any
  faster needs a colour map as big as the city map; fewer chasing cars doesn't help.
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

Nothing in hand. Candidates: #187 (banners along the top of the view), #46 (car handling). Waiting for the owner
(eye, ear, hardware): #218, #215, #212; #232 (the radio by the tick) is a trade-off for the owner.

## Subagent files

None.
