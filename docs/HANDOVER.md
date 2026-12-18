# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 18 December 2026: "do #205". #205: Sleazeburg128 made a frame late getting out of the car in the pass
straight after the screen swapped (`video.after_swap` writing colour memory): the get-out costs about a
driving pass in `foot.update`, `status.update` redraws row 3 for the new message, and the frame has lost ~120
lines to colour memory. "What to look at: putting off some of the get-out's work (the panel's row 3 or the
hint) to the next pass when `busy` is set, or getting out only in a pass that is not after a swap." The owner's
comment (2 December): no longer late on the C128 after #208 (2 MHz in the border); "I'm leaving this open for
the C64 build. It has the same code path at 1 MHz throughout, and none of its tests has got out straight after
a screen swap. The options above (putting off row 3 or the hint when `busy` is set) still apply there."

## Plan

1. Probe the C64: get out in a pass right after a swap (busy at `ready`), at many places, heats and builds
   (the default build, the police test's quiet one); count late frames and the publish line's margin.
   Check: numbers here. **Done on main; A/B with the fix running.**
2. Late: put off the get-out's panel work (status.say / car_shown) or the get-out itself when `busy`; not
   late: keep the margin. Either way an e2e test that gets out right after a swap and checks no frame is late.
   Check: the test fails on main if it was late, passes on the branch; unit + full e2e; warnings 26.
   **Fix made (fire deferred); test passes; full e2e to run.**
3. Docs (NOTES, ROADMAP, this file); PR "Closes #205"; merge when green. Check: merged, #205 closed.

## Established

- #205 A/B (scratch probe205b.mjs: creep at under SLOW, fire in a pass after a swap, held two passes; the game
  build; 6 places x 4 headings; heats 0, 5; a pass is late past ~300 lines from its start). Main: out in the
  colour pass, heat 0 220-283 (0 late), heat 5 199-451 (51/78 late). Branch: the colour pass drives on, heat 0
  196-255, heat 5 235-435 (43/75 late: east 0/24, south 16/22, west 18/20, north 9/9, filed as #247); out in
  the next pass 80-230 at heat 0, late at heat 5 only after a late colour pass. Per routine (probe205w.mjs):
  foot 45 either way, the panel 13-14 getting out (2 driving), police.watch 25-56, sprites.plan 17-49.
- Fix: fire pressed in a busy pass counts as pressed in the next (update: `lda busy / lsr / bcs fire_up`, A = 0
  so fire_was 0); a busy pass never swaps (main.asm `stay` keeps it in its cell), so the next is not busy. Room:
  HIGH_CODE had 1 byte; `update` drops a `lda joy` (ldx for arm and the zeroing) and `hint` a `lda #1`
  (status.say ends in `said`, `lda #1 / sta redraw3 / rts`, both builds): still 1. Model: foot-model.mjs
  `press`, `fireWas`. Warnings 10 + 16. New test in foot.test.mjs: fails on main (the program gets out in the
  colour pass), passes here. The `press` helpers (foot, assist128) hold fire one more pass when theirs was busy:
  assist128's anti-theft test's "getting back in" landed in a busy pass and lost the press.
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

- #233 is done and closed (#236, #237, #238, #242; the decision #243, main 18c17b3).
- #241 (branch claude/confident-euler-70sqzi, from main bcc3c9b): `music/tunes.json` `hvscBase`
  www.hvsc.de; the credits' links in music/README.md, README.md and docs/NOTES.md to www.hvsc.de;
  tools/sid.test.mjs (the manifest's origin is https://www.hvsc.de, music/README.md has no c64.org link, each
  tune's link is `<origin>/search?sid=<id>`); NOTES (the browser radio, the tunes' rights, the cloud hosts),
  ROADMAP (#241 answered), this file.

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

- A probe that ends a pass with runTo(main_loop + 3) and starts the next with the same runTo skips a pass
  (VICE runs on to the next hit): probe205b first did, and saw "consecutive colour passes" and no get-outs.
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

Merge the #241 PR when green and post the findings on #241 (it closes with the merge). Then candidate next
tasks (open issues): #205 (Sleazeburg128: a late frame getting out just after the screen swaps), #187 (banners
along the top of the view), #46 (car handling from the design). Waiting for the owner (eye, ear, hardware):
#218, #215, #212; #232 (the radio by the tick) is a trade-off for the owner.

## Subagent files

None.
