# Size pass: car, water, sprites, frames, input (branch claude/size-pass-2)

## Assignment

Make src/car.asm, src/water.asm, src/sprites.asm, src/frames.asm and src/input.asm smaller with exactly the
same behaviour, no cycles more in the hot paths (car.update and what it calls, the sprite interrupts).

## Changes (all exact; bytes by region, room.sh before -> after)

Total 215 bytes: low_code 43 -> 196 (+153), more 4 -> 33 (+29), top 46 -> 47 (+1), and low_more (not in
room.sh: SCREEN_A - low_end) 0 -> 32 (+32). C128 build assembles.

low_code (car.asm unsectioned code, sprites.asm):
- car.asm:1629-1653 `sine`: sin_lo holds only directions 0-128 (129 bytes, not 256); past half a turn,
  `sine_neg` gives 0 - sin_lo[X - 128] and Y = $ff (the low byte of -256 is 0, as 256's is). `.cerror`s
  check every direction against the old table. -121. Positive path 1 cycle less, negative 1 more (+1 when
  sin_lo - 128 + X crosses a page, which it always does unless sin_lo is at $xx80).
  tests/e2e/car.test.mjs reads the 129 bytes and builds the 256 from them as the routine does.
- car.asm:368-386 `trig`: sn first, then cos from X + 64 (sine keeps X): no `ldx trig_dir`. -3 and 4
  cycles less, which pays for the sine's negative path (at most 2 negatives a trig). :398 `jmp ++` ->
  `bpl ++` (size_hi is 0 or 1). -1.
- car.asm:286 update: `jsr here` once, before the inside test (hits leaves px, py). -3.
- car.asm:456/468 steer: standing still branches to the rts above (`steer_done`). -1, a cycle less.
- car.asm:660-673 engine: do_brake's borrow goes `bcc borrow` to do_reverse's `dec nf + 1`; do_reverse's
  `jmp drag` went (drag is next). -6, same or fewer cycles.
- car.asm:929 move_x: `beq axis_move` (ldy #0 just set Z). -1, same cycles.
- car.asm:996-1008 low/high (the city's edge clamps) share a tail `at_edge` (A low, Y high). -7.
- sprites.asm:282 put: `tya; asl; tay` instead of the `twice` table (same 6 cycles). -9.
- sprites.asm:340 `used`'s last byte ($fe) is `bit_clear`'s first. -1.

more (car_more, water.asm):
- car.asm:1511 kind_at: `lda py; ldx py + 1; jsr tile_of` (no copy into t16); `tile16` went. -15, faster.
  Nothing outside car.asm reads t16 (it is kinds + 4, which survey doesn't use).
- car.asm:1352 hits: `open` inlined (jsr survey; lsr). -4, 12 cycles less.
- water.asm:45-89 update: `bcs dry`/`beq dry`/`bne dry` to an rts instead of branch-over-rts; flood moved
  up to follow update; `twice_back` became `nudge_back`, falling into nudge (:125). -10, faster.

top (car_extra):
- car.asm:820 hold_turn: `jmp ++` -> `bpl ++` (a quarter square's high byte is under $40). -1.

low_more (frames.asm, from PLAYER_FRAMES):
- frames.asm:60 point: `lsr; bcs; lsr; bcs` for the flip bits (no second load). -3.
- frames.asm:80 point: the buffer number kept on the stack across make. -3. The late path `lsr; lsr; clc`
  for `and #$fc; lsr; lsr`. -1.
- frames.asm:132 make: one loop for both flips, the carry (flipped left to right) kept through it and
  `bcc to` skipping the pairs_back lookup. -25. About 3 cycles more a byte (~190 cycles, 3 lines) in a
  frame being made, which is only done in frames with time to spare (not busy, screen not moving).

## Findings, not done

- car.asm `shrink_nf`/`shrink_nl` (32 bytes each), `mul_c`/`mul_s` (the `times` macro twice), trig's two
  blocks of table-address stores: one copy with X would save ~30-70 bytes each but costs cycles every
  frame (zp,x / abs,x), so left.
- sprites.asm mux `last` could `jsr split_next` on the C64 (-12 bytes, +12 cycles in the interrupt every
  frame with a reuse; C128's IRQ_LO differs). Left.
- car.asm bounce: the two shifts as a loop, -3 bytes, ~10 cycles a wall bounce. Left.
- input.asm: only test-build code beyond 3 instructions.
- Page crossings: car.times16 is now at $cdf1 in this branch, so times16 + 15 is on the next page (+1 cycle
  in tile_of for pixels 3840 and up). Its place moves with whatever comes before car_more (video_more), so
  check it once the branches are merged. sin_lo, axis_x/y, bit_set/bit_clear/used, most_turn: no crossing
  on the positive path in this layout.

## Verification

- `make`, `make c128` assemble; `node --test "tools/*.test.mjs"`: 79 pass.
- e2e with the VICE lock: car 15, water 5, foot 18, player 1, traffic 21 pass; then `make test` on e07513b:
  235 e2e + 79 unit pass, 0 fail (late-frame checks included).

## Open questions

- None.
