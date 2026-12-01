# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 1 December 2026: "do #196, the late frames  Also add web emulator link to c128 version too".
#196: on the C64 (and C128), heat 5 at the wheel with the paint shop's arrow shown, flat out, frames are late.
The police test's late-frame check (tests/e2e/police.test.mjs, the helicopter over the car with the arrow) comes
back when it is fixed: `const late = await missed(vice, Q);` before putHeat, and `assert.equal(await missed(vice,
Q) - late, 0, 'no frame was late');` after `await arrowIn('driving')`.

## Plan

1. Measure where a colour memory (busy) frame's time goes. Check: scratch probelate6.mjs. **Done** (Established).
2. Take work out of the frames, exactly (nothing seen or heard changes). Check: scratch probelate10 (N=600,
   heat 5, arrow) 0 late, radio holds not up. **Done**: 17 -> 0 late, held 190 (main 188): swap_pair,
   heli.lit, car.survey (uncommitted).
3. Restore the police test's late-frame check; models and tests for what changed; `make test`. Check: passes.
4. NOTES, ROADMAP, PR "Closes #196"; merged when green unless the change shows (then the owner's eye).
5. An issue: the radio holds in about a third of frames flat out, not "one in forty". **Done**: #198.
6. Web emulator link for Sleazeburg128: the only route found (EmulatorJS's vice_x128 core) carries Commodore's
   C128 ROMs, so it is the owner's decision (rights): told 1 December 2026, options (a) EmulatorJS from its CDN,
   (b) self-hosted (publishes ROMs; not recommended), (c) no link. Nothing done until the owner picks.

## Established

- Main loop (src/main.asm:190-236): frame.wait, video.after_swap (busy = swapped: draw_edges + colour, ~130
  lines), ready: the logic, sprites.plan, video.follow, video.ahead, `jmp radio.frame` (plays unless the raster is
  216-249). Bottom interrupt at 250 (~16 lines): a frame not committed by then is late.
- Flat out the frames go S B S B (S moves the screen: follow ~75 publishes, the copy runs to ~249; B: colour
  memory, ready ~89-104, follow ~219-249). The pair's chain is ~600 of 608 lines.
- The cascade behind the late frames (scratch pl6-new.log): a B frame whose ahead ends at 249 -> the interrupt ->
  radio.frame at 267 plays (>= 256) -> the S frame starts ~18 lines late -> the next B's follow at 267: late.
- swap_pair runs in every S frame flat out (the pair alternates each character step).
- The radio, heat 1 flat out (pl6-h1.log): 0 late, but it held in 27 of 38 busy frames. Pre-existing.
- Profile (probelate7, wall cycles, busy/normal): car 2660/2006, sprites.plan 1537/1296, heli 1128/1080 (was
  1352/1276), police.watch 936/940, pickups.show 911/859, pickups.update 100/457; logic total 9104/8397.
- Room (scratch room.sh): HIGH_CODE 14 free, MORE_CODE 9, extra_late 0, io_late 7. main.asm:776's 37 is the
  boot area (what start runs once), overwritten at run time: not room. Zero page is full (to $df).
- probelate10 (N=600, heat 5, arrow): main b18c04c 17 late, radio held 188; now 3 late (frames 63, 80, 102), held
  204; now with status.update skipped (~250 cycles a frame) 0 late, held 193. All the late frames are while
  the car speeds up (frames 60-105), none flat out after.
- What makes the late B frames heavy (scratch probelook2): flat out east (vx 1024, 4 px a frame) car.lead runs
  every frame, and survey (src/car.asm) caches the 3 by 3 tiles round the car's middle for the last two tiles.
  Each new middle tile (every 4 frames, every other B frame) rebuilt the 3 by 3: ~10-11 lines, against ~2
  cached (frame 79 late: survey from 131.59 to 142.5; frame 77: 124.19 to 126.16). The rebuild was 9 jsr
  survey_tile (~33 cycles each) plus ~44 a row.
- survey's callers use only A (car.lead, open/hits, water.asm:58), and none keeps anything in qx..t16 across it
  (each writes them before reading): the 5 kind marks live there (`kinds = qx`). The bss is full up to
  PANEL_CODE (main.asm:803's .cerror): no room for new variables there.
- Web emulators: vc64web (the C64 page's) is C64 only. EmulatorJS 4.2.3 (GPL-3.0) `EJS_core = "c128"` loads
  vice_x128 from data/cores or cdn.emulatorjs.org; the core's wasm embeds the C128 ROMs. cdn.emulatorjs.org is 403
  from here; a browser run of it here was refused: don't retry it.

## Changes

Branch `claude/confident-euler-70sqzi` from main b18c04c. Uncommitted: src/video.asm swap_pair (adc/sbc #3 with
the carry, patched in: ~930 cycles, was more), src/heli.asm lit (one in_view, the rest listed from it; `show` gone),
src/car.asm survey (a new tile's 9 read from one pointer, each marking its kind; survey_tile gone),
tools/assets.mjs (throws if a tile kind is over 4), tests/e2e/police.test.mjs (the late-frame check back).

## Verification

- probelate10 N=600 heat 5 with the arrow: 0 late, radio held 190 (main b18c04c: 17 late, 188).
- probelook2: survey's rebuild ~446 cycles (was ~576); the cached path ~123.
- Builds fit, C64 and C128 (scratch room.sh, `-D C128=1`). `make test` passes (53 tools, 197 e2e, emulator).
- probelate6 FROM=50 N=110: 0 late; the busiest colour memory frame publishes at 245 (late at 249).
- Not tried on real hardware.

## Dead ends

- Earlier tasks': `docs/NOTES.md`, Don't. Patching police.hook to skip the helicopter is invalid: patch
  heli.about to `rts`. Pre-copying in busy frames (16 vs 17 late). XOR #4 for the swap (high bytes $2f: not exact).
  18 copies (no room: 1233 bytes). HEAT=0 in the probes is busted: use HEAT=1. Pre-swapping the next copy in
  ahead's no-time exit (raster 216-227): still 3 late, radio held 221 (worse).

## Next

PR "Closes #196" (b8a0c76 and the docs after it), merge when green. Then only the Sleazeburg128 web emulator
link remains, waiting on the owner's (a)/(b)/(c); remove scratch worktree wt-main.

## Subagent files

None.
