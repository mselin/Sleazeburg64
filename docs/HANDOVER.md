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
2. The bank-1 call path, then anti-theft and lane assist from a08bfa9 (its assist.test.mjs, adapted).
   Check: `tests/e2e/assist128.test.mjs` in `make test-c128`; no late frames at the wheel; C64 prg
   byte-identical to main's. **assist128 green (4/4), `make test-c128` 15/15; PR open.**
3. Emergency braking. 4. Car alarms (sound through the radio's IRQ path). 5. GAGGLE cameras. Not started.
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
- Frame time at the wheel: about 4 raster lines spare; per-frame work goes in bank 1 at 2 MHz.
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

- Sleazeburg64, branch `claude/confident-euler-70sqzi` on origin/main 5b2ed48: 4ddfc2d (pushed) c128.asm RCR
  $05; dial.asm ASSISTS bytes, init zeroing, drive/engine/fit/got/park; main.asm ASSIST_*/STATUS_* exports; C128
  swaps in foot.asm (drive, park, got), traffic.asm (fit), car.asm (engine); new src/assist.asm (bank 1: roll,
  count, steer, say), called at the end of tunes.entry; Makefile deps.
- Uncommitted: models (car-model hold/flip/fast and the stop; traffic-model `modern`, `assist[]`; foot-model
  take/park copy; new assist-model.mjs; play.mjs World option `assist` = F labels, pass() compares
  readAssist/assistState); new tests/e2e/assist128.test.mjs; Makefile test-c128 runs it.
- Issue #205 filed (the get-out late frame).

## Verification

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

Wait for the stage-2 PR's CI, merge when green, unsubscribe, reset the branch on origin/main. Then stage 3, emergency braking. Remove worktrees $S/base and $S/main128 before
finishing.

## Subagent files

None.
