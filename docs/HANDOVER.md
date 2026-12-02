# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 1 December 2026: "do #175, the modern difficulty". #175 (part of #173): Sleazeburg128 gets the browser
game's two difficulties, CLASSIC (where a visit starts) and MODERN, set on the title page; modern brings driver
assistance (lane assist, emergency braking, anti-theft, their status lines), car alarms, GAGGLE cameras at
crossings, and scooter riders in place of skaters. The C64 build stays classic only (#123). The modern work #123
took out (a08bfa9) can come back under `C128=1`, with its tests; bank 1 holds new code and data.

## Plan

One pull request per stage, each merged when green.

1. The setting and the riders. **Merged: #204 (5b2ed48), CI green on 0c8d1ca.**
2. The bank-1 call path, then anti-theft and lane assist. **Merged: #206 (edd4ade).**
3. a) #207: the main loop at 2 MHz in the border (C128 only): bottom leaves 2 MHz on; radio.top at line 40 (dial.asm)
   goes to 1 MHz and hands on to show_frame's choice (sprites.asm IRQ_LO/HI/LINE under C128). Check: a test of
   VIC_CLOCK against the raster line (top before 48, 0 at mux/split/panel, 1 at shown); radio128's two clock
   checks changed to that rule; busiest pass and #205 measured before/after; C64 prg identical; make test-c128.
   **Done, tested; PR next.** b) Emergency braking in bank 1. Not started.
4. Car alarms and the assistance's sounds (chime, beeps). 5. GAGGLE cameras. Not started.
6. Docs: ROADMAP, NOTES; close #175. Not started.

## Established

- Bank 1: src/bank1.asm at BANK1_AT = game.RADIO_BRIDGE+3; c128.asm copies it at COMMON_AT=$0300, sets MMU
  presets A=$3e B=$3f C=$7e and RCR $d506=$05 (4K common). The radio's bottom-IRQ hook (src/dial.asm `irq`)
  runs at 2 MHz and calls `bridge` (bank 0 `sta MMU_LOAD_C`; bank 1 at +3 `jsr entry; sta MMU_LOAD_A`; bank 0
  at +9 `rts`). One fresh bottom IRQ per main-loop pass, between the commit and the next `input.read`.
- Modern ⟺ zp `$ff` (RIDER_COL) == 13 (SCOOTER); classic 15.
- Free common RAM for C128 variables with 4K common: `$0740-$0747` (filled with spaces by video.init,
  src/video.asm:80-108) and `$073e-$073f` (panel_image leftovers); both need zeroing after `inits`
  (src/main.asm:158, run once, no restart path). bss $0400-$063f is full; $0800-$0fff sprite frames.
- Bank-0 free space: radio_code ends ~$3cf3 (~205 free before $3dbf); radio_page ends ~$447d (~130 free).
- Status lines (src/status.asm): say(X) copies to msg_buf ($4050, bank 0) and sets text/most/left/offset/
  scroll_wait/redraw3; draw_row3 copies 40 bytes from text+offset to PANEL+ROW3. Modern's lines are all ≤ 40
  characters, so bank 1 can write the row itself and point `text` at PANEL+ROW3 with most=0 (no buffer).
- Old code (a08bfa9): car.anti/lane (assist byte: 0 none, 1 stopped, else 32-frame steps, bit 7 lane);
  foot take_io `jmp got` (MSG_NO if assist&$7f==1), park copies car.assist to traffic.assist,x; police.fit
  rolls the assist on modern (police always armed, else rnd<51; steps 17+r/16+r/32; lane if not police and
  rnd<51). traffic.rnd = 16-bit xorshift on seed (src/traffic.asm:154).
- Frame time at the wheel: with 3a, the busiest pass ends ~90 lines before the frame's end (223 of 312 after the
  bottom interrupt); per-frame work can go in the main loop or in bank 1.
- A get-out pass straight after a screen swap can be late on Sleazeburg128, on main's classic too (5b2ed48, the
  3000-frame drive's frame 1831: publish at line 325 of 312). Not the assist (late with assist.frame patched
  to rts as well). Filed as #205; the traffic test leaves out only get-out passes and logs them.

## Design for stage 2 (decided, revised)

- RCR $d506=$05 (4K common), `.cerror BANK1_AT < $1000`. The bytes in `.virtual panel_end + 2` (src/dial.asm,
  zeroed in radio.init, after video.init): hold, flip, fast, assist x SLOTS (traffic slots), car_assist.
- Bank-1 assist runs at the end of the radio's bank-1 `entry` (keeps A = ended) when frame.fresh=1 and modern.
- Anti-theft: car.asm:321 `jsr engine` -> C128 `jsr radio.engine`: writes fast = car.fwd+1 (car.update ran);
  if car_assist&$7f==1, thr = (fwd > BRAKING ? $ff : 0) (old a_stop exactly); `jmp car.engine`.
- Lane: foot.asm:137 `jsr car.update` -> C128 `jsr radio.drive`: `ora hold; eor flip; jmp car.update` (hold
  LEFT|RIGHT, flip = the side to drop). Not on input.read: foot's get-out needs fire with no direction.
- fast=$80 means car.update did not run since bank 1 last looked; bank 1 counts only when it ran, then sets $80.
  traffic.tick goes up after car.update in a pass, so bank 1 uses tick-1 (the value car.update saw).
- fit: traffic.asm:973 `jsr police.new_car` -> C128 `jsr radio.fit`: assist,x = 0 classic, else $7e civilian /
  $7f police; bank 1 rolls marked slots with its own xorshift seed (traffic's stream unchanged).
- got (foot.asm:726 `jmp hint` -> `jmp radio.got`) copies assist,x to car_assist, then hint; for a stopped car it
  skips hint (sets status.car_shown=1, as hint would) so NO comes alone; park (foot.asm:535) copies back.
  Bank 1 sees foot.on 1->0 and says NO if car_assist&$7f==1; clears wait/swerve/pull on foot.
- Messages from bank 1 straight into PANEL+ROW3 (text=PANEL+ROW3, most=0, offset=0, left=frames_of as
  status.asm's); texts in bank 1, screen codes. Colour as status.row3_colour: want_ink=WHITE, ink_due=1 if
  row3_ink differs (a frame after the text, as the game's own lines); no redraw3.
- Models: car-model anti + fast; traffic-model modern markers; foot-model take/park copy; new assist-model.mjs
  mirrors bank 1; World option `assist`; pass() compares the ASSISTS bytes and bank-1 vars (ram01).

## Changes

- Sleazeburg64: stages 1-2 merged (#204, #206). Branch `claude/confident-euler-70sqzi` reset on origin/main edd4ade.
  Uncommitted (3a): src/sprites.asm IRQ_LO/HI/LINE (C128: radio.next_*; C64: $fffe/$ffff/VIC_RASTER, same
  bytes); src/dial.asm irq sets top at TOP_LINE=40 and stays at 2 MHz; new radio.top. tests/e2e/c128.test.mjs: new
  clock test (drive 150 frames, then 5 parked cars and 4 people stacked down the screen for 50, so the multiplexer's
  interrupt follows top); radio128.test.mjs: shown at 2 MHz, the main loop 1 MHz only on lines 48-249;
  assist128.test.mjs's traffic test counts get-out passes again (no exclusion for #205; passes).
- Issues filed: #205 (the get-out late frame), #207 (stage 3a).

## Verification

- Stage 3a: `make test-c128` 16/16 pass (clock test: top on line 40 every frame, mux after top in 48/50 crowd
  frames; the traffic test no longer logs #205's late get-out). `make`: C64 prg and unpacked byte-identical to
  $S/base. A/B, 3000-frame drive ($S/ab4-debug.test.mjs): busiest pass at the wheel publishes 223 lines after
  the bottom interrupt on modern+assist (was 304 of 312), 219 on classic (was 299); 0 late frames; frame 1831's
  get-out pass at 223 (was late). Top entered on line 40 in all 3000 frames. Unverified: a real C128D.
- Stage 2: `make c128` builds; `make` C64 prg and unpacked prg byte-identical to $S/base (main's).
  assist128: anti-theft and clean-car tests pass in x128 (models agree every pass, no late frames). Lane test
  failed: the swerve put the car against a building at (501,229) (model agrees); now put back at its start
  facing east after the swerve (putCar; that pass not counted late). Traffic test: roll stats pass, models
  agree; one late frame, the get-out at 1831 (#205), counted per pass with get-outs left out and logged.
  Re-run: all 4 pass (log: `late getting out (#205): frames 1831`). After the bank1.asm reflow, `make c128 &&
  make`: C64 prg and unpacked byte-identical to $S/base again. `make test-c128`: 15/15 pass.
- A/B ($S/ab-debug, ab2, ab3 in a main worktree): late at 1831 in modern+assist (line 13), assist rts (11),
  classic branch (12), classic main (11). Busiest pass at the wheel: 304 with assist, 299 without.
- Stage 1: CI green on 0c8d1ca, merged as #204.
- Unverified (stage 1, in its PR): real C128D keyboard read and timing; the look of the alternating row.

## Dead ends

- Earlier tasks': `docs/NOTES.md`, Don't. `64tass --labels` gives only top-level labels: add `--vice-labels`
  for scoped ones (`al e0 .heli:d`).
- In play, `title_page.difficulty` is gone (unpacked over); read RIDER_COL. `L['people.RIDER_COL']` is
  undefined (a constant: not in the VICE labels), so tests name the address (`RIDER_COL = 0xff`).
- `$01bc-$01bf` is not free: police's `rd` (src/police.asm:750-753).

## Next

Stage 3a (#207): open the PR (Part of #175, closes #207 and #205 if CI agrees; flag the radio128 check change and
that a real C128D has not run it), wait for CI, merge. Then 3b, emergency braking. Remove worktrees $S/base and
$S/main128 before finishing.

## Subagent files

None.
