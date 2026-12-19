# Size pass: the passers-by, the player on foot, the gun, Big Honk

## Assignment

Make src/people.asm, src/foot.asm, src/gun.asm and src/honk.asm smaller with exactly the same behaviour, for
the jobs (#9). No code that runs every frame, or in the busy frames, made slower. Branch `claude/size-pass-3`.

## Result

489 bytes, all exact. Room left per region (scratchpad `room.sh`, plus the two regions it does not list),
before and after:

| region | before | after | saved |
| --- | --- | --- | --- |
| io_code | 1 | 14 | 13 |
| io_more | 26 | 108 | 82 |
| texts (io_late) | 23 | 55 | 32 |
| more (people_more) | 4 | 7 | 3 |
| late | 57 | 127 | 70 |
| high | 0 | 255 | 255 |
| low_more (gap before SCREEN_A, $3000; room.sh does not list it) | 0 | 33 | 33 |
| tile_room5 (gun's `bullet_who`) | 1 | 2 | 1 |

low_code, gap and top did not change. Some bytes saved in io_code and io_more are in police.asm: `people.nx`,
`ny` are in zero page now, so police's `side_by` and `free_place` assemble shorter (no text change there).

## Changes (file:line as of the last commit)

Every frame or busy frame: none slower; several faster (noted).

people.asm
- `nx`, `ny` are `car.px`, `py` (511): `kind` (496) no longer copies them there for `car.kind_at`, which keeps
  them; and every use is zero page. car.px is scratch (car, foot, gun, police, water all set it before use).
  Faster.
- `near_car` (1002) and `uv` (988): the start that `struck` and `push_io` shared word for word, and the
  products along and across the car. `uv` replaces `axis_at`, which `struck` called twice an axis; `struck`
  is about 45 cycles faster even with the two calls. `uv` keeps its table place in its own `ldx #` (self-
  modified, `uv_at`). `push_io` uses `uv`, then `in_pixels` (the shifts of `pixels`).
- `away` (1433) writes into `a_x`/`a_y` and `f_x`/`f_y` by Y, turned round there; `a_lo`, `a_hi` gone, `f_other`
  sits between `f_x` and `f_y` (a `.cerror` holds the layout, and `yl - xl = 3 * CROWD`). `chase_way` and
  `flee_way` share the store of `turned`.
- `scare_all` (1289): scatter's loop with the distance and turns as arguments (self-modified immediates);
  gun.fire's copy of it is gone.
- `nudge_both` (1336): both axes for punch and gun.fire; `nudge_point` picks the axis with `tya`.
- The punch's `reach_x`/`reach_y` interleave punch and stab (index 2 * face + knife), so `reach_y` is
  `reach_x`'s last four bytes and runs into it (12 bytes).
- `ground` (465): `ahead` 0 pixels, for `steps` and `pick` (pick looked at `way,x`, which 0 pixels ignores).
- `unstick` (443): pick's tail, also for `set_up`.
- `walk` shares update's `gone`/`idle` (132); `steps` drops four `ldx who` (stride keeps X; faster);
  `held_up` drops one after `steps` and its two sides share a tail.
- Tails from the flags already set: `too_far`, `in_sight`, `blocked_way`, car_in_way's dead `lda #CAR_LONG`.
- `offset` works out 2 * r - 256 without the sign test, and takes its own random byte.
- `killed` (1368): crime keeps X, so no save; `knock` works out ko as knife eor 1 (`ko_of` gone); `got_up`
  counts ko down; `under` enters `in_body` at `in_lim` (body_y as it is).

foot.asm
- `tx`, `ty` are `car.px`, `py` (79): `walk` (184) copies the position once for both `car.kind_at` and
  `blocked` (faster); `leave`'s `spot` (451) starts from `car.here` and moves the point with `water.nudge`;
  `water.at_car`'s `foot.tx,y` still works.
- The sine tables are the cosines four on: `beside_y`/`beyond_y` (632) are four bytes before their x tables,
  and `spot` takes beyond 20 bytes on with one `adc`. `way_y` is two bytes before `way_x` (620).
- `cycle` is `people.cycle` (625; its own copy only when CROWD is 0).
- `span` (403) uses the flags of the caller's `sbc`; `taken` (665) and `out_here` copy the position in a loop
  (`.cerror`: pf, pl, ph evenly apart); `take_io` negates the speed in place; `out_here` sets `police.cop`
  before `park` so A = 0 carries on.

gun.asm
- `from_y`, `vy_lo`, `vy_hi` (256) are two bytes before their x tables (18 bytes).
- `fire_io` starts the bullet from `people.nudge_both` and scares with `people.scare_all`; `signed` and
  `high` gone. `near_car` ends on `spent_rts`.

honk.asm
- `reach_yh`, `reach_xh`, `reach_y`, `reach_x` and `axis` overlap in 9 bytes (469).
- `struck`'s `across`/`down` (331) are one sequence on X; `wants` (219) returns `cmp`'s carry; `within` (390)
  ends on the carry of `cpy #0`; `update`'s run ends `bcc move` into `move` (faster: no `jmp`).

## Verification

- `make` and `make c128` assemble; so do the test builds SPAWN=0, HONK=0, SPAWN=0 ITEMS=0, SPAWN=0 CARS=16.
  (CROWD=0 did not assemble before either: pickups.asm needs people.)
- Index tables read every frame (honk, foot's walk, people.cycle, gun) do not straddle a page, as before.
  `foot.beside_*` does now, read only in `leave` (a cycle there, now and then).
- e2e, with the VICE lock: people, gun, foot, honk, water, police, player all pass. The full `make test`
  (with the lock) passes, exit 0, no test failing; `node --test "tools/*.test.mjs"` passes (79).

## Open questions

- room.sh does not list low_more (the gap before $3000) or the tile_room pages; this pass freed 33 bytes in
  low_more.
- Left alone for the frame time: the walk's `stride` (four near copies), `show`'s placing (as honk.show's),
  the speed checks in honk.speedy, car_under and leave, foot's `try_it` tx/ty choice (13 bytes, 1-2 cycles a
  frame on foot more).
