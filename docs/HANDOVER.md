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

1. The setting and the riders. **Merged: #204.**
2. The bank-1 call path, then anti-theft and lane assist. **Merged: #206.**
3. a) The main loop at 2 MHz in the border (#207). **Merged: #208 (738e6b6).** b) Emergency braking in bank 1.
   Steps: (i) RCR $0e (8K common bottom and top), bank 1's own vectors gone; check c128 test, C64 prg identical.
   (ii) bank-1 wall bitmap, squares table, the look; (iii) dial.asm brake/latch, masks $3f; (iv) model + tests.
   (i) done and committed (c128 5/5, radio128+riders128+assist128 11/11, C64 prg identical). **In progress: (ii).**
4. Car alarms and the assistance's sounds (chime, beeps). 5. GAGGLE cameras. Not started.
6. Docs: ROADMAP, NOTES (mention #205, #207); close #175. Not started.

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

## Design for stage 3b (decided; simplifications go in the docs)

- RCR $d506=$0e: 8K common at the bottom ($0000-$1fff: car.sine/sin_lo/axis, `ignore` rti at $1056) and the top
  ($e000-$ffff: people's on/down/x/y/spd/wait, traffic's TOP_CODE). Bank 1's NMI uses bank 0's ignore.
  `.cerror BANK1_AT < $2000`. Not common: SQUARES $bf00, city_map $4700, tile_kind $4500 (bank 1 has its own).
- Shared bank-0/1 state: free common bytes $fef5-$feff (after status:m18; zeroed in radio.init).
- Assist byte bit 6 = emergency braking (rnd<64, never police); masks `and #$7f` -> `and #$3f`.
- Bank-1 look per fresh frame, modern, in a car, bit 6: fwd u = (vel.cos + vel.sin)/256 at angle+1 (car.sine);
  detect if u > 154 or u < -51; reach table by u>>5 (max(2L, stopping)) ahead, L back; people (on, not down):
  along/across, |across| < 9, dist = along - 11.5, moving = spd and not wait; walls: bank-1 98x13 bitmap from
  binary("map.bin")/tiles.bin, the C64 box test exactly, skipped if the car is already in a wall; cars: front
  bumper's 3 points against each slot's box; steps 2,5,8..., refined to 1 px. Seen ids; sees = moving or rnd<90;
  forget after 50 frames. Brake = u^2/(512 d) - u/128, d = max(0.25, left-3), capped 60 / 27; ends at v <= 3,
  then the latch (lift off the gas, press again). Bank 0 (dial.asm engine) applies it. Reset on foot.
- Messages: EMERGENCY BRAKING ENGAGED; LIFT OFF THE GAS, THEN PRESS AGAIN (beeps in stage 4).
- Budget: busiest pass ends ~223 lines after the bottom IRQ (~89 spare); prefilter cars once a frame.

## Changes

- Sleazeburg64: stages 1, 2, 3a merged (#204, #206, #208). Branch `claude/confident-euler-70sqzi` reset on
  origin/main 738e6b6. Issues: #205 (get-out late frame, left open: the C64 has the same path), #207 (3a).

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

Stage 3b step (i): RCR $0e in src/c128.asm, drop bank 1's vector copy and tunes.nothing; c128.test.mjs checks
RCR and bank 0's NMI vector seen from bank 1. Then the look. Remove worktrees $S/base and $S/main128 at the end.

## Subagent files

None.
