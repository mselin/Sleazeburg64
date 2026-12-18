# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 17 December 2026: "make the C64 jobs, starting with deliveries" (#9). Asked where the room should
come from (about 600-800 bytes needed, about 70 free), the owner chose "Squeeze, give nothing up": pack the
panel's messages, draw J and X without sprites if that is cheaper, hunt bytes elsewhere; delivery first, the
job's lines on the message row until the top banners (#187) exist; if it still falls short, stop and report.

## Plan

1. Room: pack the panel's messages (6 bits a character or better), keeping every test green. Check: bytes
   freed per region, `make test` green. **Done (its own PR): C64 freed io_more 26, texts 20, extra_late 99,
   TOP 44; panel e2e 5/5 locally.**
2. Room: a size pass over the code, giving nothing up (the owner's choice, 18 December 2026, after being told
   it was short by about 700 bytes). Four agents, one group of files each, branches claude/size-pass-1..4
   (worktrees /home/user/sp1..4, brief in the scratchpad's size-pass-brief.md), exact savings only, then
   one PR of them all. Check: room.sh totals, `make test` green. **In progress.**
3. Jobs, delivery: J markers at the five spots, start within 12 px, the two delivery jobs in order (pay, time,
   lap), the drop 650-1300 px away, X there, done within 14 px, the timer and title on row 2, pay into cash,
   done / botched on the message row, fail on time-out, busted or wasted, the arrow. Check: e2e tests.
4. Docs (ROADMAP, NOTES), PR closing nothing (#9 stays open for the other jobs), merge when green.

## Established

- #241 survey (git grep -i hvsc; Makefile; .github/workflows/build.yml): CI runs `make`, `make c128`, `make
  test`; none builds `build/tune-*` (only `$(MUSIC_PRG)`, `make music`, via tools/sid.mjs:106, which curls
  `hvscBase` + path when `.cache/sid/` lacks the file). music.test.mjs writes made-up tunes with its own
  manifest, and sid.mjs never fetches then. ROMs come from raw.githubusercontent.com (vice.mjs, vice-lib.sh);
  site/ has no HVSC link. www.hvsc.de/download/C64Music serves both pinned files byte for byte (sha256), and
  www.hvsc.de/search?sid= the same page as c64.org's. Through this session's proxy www.hvsc.c64.org answered
  too; the certificate it shows a browser was not seen from here.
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

- Branch claude/c64-jobs-deliveries: the messages packed (`status.packed`, `status.said` unpacks). Its own PR,
  for room only; the jobs come on a later branch.

## Verification

- #241: unit tests 79/79; sid.test.mjs fails with main's manifest (origin www.hvsc.c64.org) and passes with
  this one. `make music` with `.cache/sid/` emptied fetched Skate or Die from www.hvsc.de, the same bytes as
  before, and built; `node tools/sid.mjs ingame` fetched Nemesis the Warlock, the same bytes. `make test-music`
  passed (title screen, LOAD and RUN from a disk, the game from the title screen, the title tune 9.1 s of
  sound). No code changes, so no e2e run beyond CI.
- Main ce9de15 (#233 option 2): builds fit, warnings 10 + 16 = 26; unit 79/79, full e2e 235/235. Late frames
  on the worst drive 9 of 400 (from 70), 39 over the 120 drives (from 354). Handling not judged by eye or on
  real hardware.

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

Waiting for the owner. Branch claude/c64-jobs (work in progress, does not assemble: the room checks fail) has
the jobs written: src/jobs.asm, the pickups carrying five J slots and the X (pickups.ALL), the shared marker
frame (jobs.letter), the shared arrow (pickups.arrow_round, t_lo/t_hi, s_from), the four messages, the hook in
police.down_io (jobs.lost) and the tick in main.asm. Measured with the room checks off (main.asm's measuring
`.virtual $8000`): jobs_code 387 bytes, jobs_tick 143, jobs_show 209, jobs_data 89; the pickups' changes about
110 more (MORE_CODE and low_more both over), the four messages packed about 115 (the texts 111 over). About
1050 in all, against about 300 free after the packing (#246) and msg_left out of io_code (48). Untested.

## Subagent files

- docs/handover/size-police.md on claude/size-pass-1: police.asm, heli.asm. Running.
- docs/handover/size-car.md on claude/size-pass-2: car, water, sprites, frames, input. Running.
- docs/handover/size-people.md on claude/size-pass-3: people, foot, gun, honk. Running.
- docs/handover/size-rest.md on claude/size-pass-4: traffic, pickups, status, video, main, radio, irq, waiting.
  Running.
