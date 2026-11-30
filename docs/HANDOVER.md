# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 29 November 2026 (the earlier parts of it are merged: PRs #177-#183): "Have the car sprites and
people sprites changed in size? Also police cars didn't look like police cars yet, and sirens weren't blaring,
nor red/blue lights blinking."

Then, 30 November: "Continue". Picked: issue #171, the police car's own look (white body, the light bar in
front of it, flashing red and blue), which answers the police part of that question.

## Plan

1. Find the room. Check: every section's spare bytes >= 0 in every build. Status: done (all builds assemble:
   `make`, `make c128`, `make music`; scratch room.sh over game, CARS=16, C128, viewer, music viewer, HONK=0).
2. `tools/assets.mjs`: `bar.bin`, 37 bytes (below). Check: `node --test tools/*.test.mjs`. Status: done (32 pass).
3. `src/sprites.asm` plan: the countdown hw, the wrap swap (colour bit 6), and `used` (sprites 7 down to
   8 - n on); `src/heli.asm`: body listed first, rotor `LIGHT_GREY | $40`. Check: the new plan test in
   `tests/e2e/traffic.test.mjs` (passes), helicopter tests, screen test timing. Status: done (passes).
4. `src/police.asm`: `lit_shade` (`and #7`), `lit_hit` (an overlay entry after the body), `lit_make` (bar-only
   frame). Check: police tests, the lit car's pictures (both colours) and a white one at heat 0. Status:
   done (passes).
5. JS models (`tests/e2e/traffic-model.mjs`, `game.mjs`, `play.mjs`, `heli-model.mjs`, `police.test.mjs`).
   Check: full `make test`, no late frames. Status: done (passes).
6. ROADMAP ("Lit police cars") and NOTES (rooms), with the C64's differences: done. PR #184 "Closes #171":
   open, merged when its checks are green.

## Established

- **The design** (`specs/design.md` lines 654-675, "Lights and siren"): bar light red (10) and light blue (14),
  swapping 6 times a second; on in a chasing car with heat > 0 and in manned police cars from heat 3. Police
  car white, 20x11; the browser's bar 2 px thick, 9 long, inside the car. C64 differences to write down: the
  whole bar one colour at a time (`lit_blink & 8`); no blue bonnet and boot.
- **The car is already white** (`src/police.asm` `new_car`, `traffic.col = WHITE`). Today a lit car swaps
  the whole frame for a car-with-nubs frame in one colour: it reads as a red or blue car, not a police car.
- **Decision: an overlay sprite.** The body stays the plain white car frame; a second entry, listed right after
  it at the same place, shows a bar-only frame (3 slots, chosen by `face & 7`: ways k and k+8 give the same
  bar). Hires sprites have one colour, so the bar needs its own sprite.
- **Sprite order.** A lower hardware sprite is in front. `sprites.plan` sorts stably (equal y keeps listing
  order); the first seven kept get hw = kept+1, reuses take `b_hw - 7,x`. Counting down instead (hw =
  7 - kept mod 7; same size, same cycles) puts the later-listed of a same-y pair in front, except at the wrap
  (body hw 1, overlay hw 7). The wrap fix: an entry with colour bit 6 ($40) that gets hw 7 after its partner's
  1 swaps frame and colour with the entry before it. The VIC ignores colour bits 4-7; bit 7 marks multicolour
  (`show_frame`'s `bpl`, mux's `asl`), so bit 6 is free. This also fixes the helicopter rotor's wrap.
- **Every-frame cost.** Nothing may add cycles to frames at heat 0 (the screen test, above); the countdown is
  free, the wrap fix costs only on reuses. Rejected: storing y/x twice in `traffic.show` (9 bytes saved,
  about 120 cycles a frame with traffic).
- **Room, as it is now** (scratch `room.sh`: a copy of `src/` with each `.cerror A > B` turned into a `.warn`
  of B - A and negative fills clamped to 0): `HIGH_CODE` 3 (CARS=16: 18), tile rooms 7/1/1/3/5/0, zero page
  0 below $e0, heli_zp 5, once_sq 520, boot about 37. An overfull tile room pushes the next ones (a clamped
  fill): read the first negative one, not the sum.
- **The bar's table is symmetric**: mirrored top to bottom, way k is way 8 - k, so entry i (row 6 + r, way k
  at 8r + k) equals entry 72 - i; `bar.bin` keeps entries 0-36 and `lit_make` reads 72 - i past them
  (`cmp #BAR_HALF / bcc / eor #$ff / adc #72`). `tools/assets.mjs` throws if the symmetry fails.
- **Where things went**: `lit_want`, `lit_used`, `lit_blink` in zero page (set in `police.init`, boot);
  `lit_dir` in room 1, `lit_pointer`/`lit_bit` in room 3, `heli.corner_y` moved to room 5, `sprites.wrap` in
  room 5 (the viewer has a `tile_room5` with its code now). The 16-car test build (no heat, ever) leaves out
  `bar` (`bar = lit_make`) and skips the list-size check.
- **Tile rooms**: the city has exactly 78 tiles; `TILE_ROOM` stays 80 (not needed: kept for new tiles).
- **Merging, testing, frame time**: `.claude/CLAUDE.md`; `make test` about 25 minutes (last full run 182
  end-to-end, 27+5 tools); one screen test fails with about 15 more cycles in a frame with no heat.
- **Memory**: the map and what is where: `docs/NOTES.md` ("Commodore 64 port"). Code run every frame must fit
  the small gaps; code run now and then lives under the I/O area through `io_gate`.
- **Not tried on real hardware:** everything has run only in VICE. The owner tests on a C64 and a C128D.

## Changes

- On `claude/confident-euler-70sqzi`, PR #184 (Closes #171): b2321f4 (steps 1-4 as first written), f4ee976
  (`sprites.used`, the list-size check `3 + 2 * SLOTS` with the helicopter's 3 first, the tests and models,
  ROADMAP, NOTES), then the handover.

## Verification

- `make`, `make c128`, `make music`: assemble.
- Full `make test` (30 November 2026): tools 32 of 32, end-to-end 183 of 183 (one more than before: the new
  plan test), emulator test's three screenshots; no late frames. CI runs the same on PR #184.
- Unverified: real hardware (a C64 and a C128D); only VICE so far.

## Dead ends

- Counting the hardware sprites down (7 to 1) without changing `sprites.used` (which switches sprites on):
  with fewer than seven listed the wrong ones were on, and every such picture failed. Change both together.
- The first room.sh printed nothing when the build had errors (64tass stops before warnings): it now turns
  the checks into warnings. Lines with `?` (car.asm's ternary check) are left as they are.
- x128 started with joysticks on both ports booted in C64 mode: give it port 2 only (`tests/e2e/vice.mjs`).
- Making the models' World at fire left it a frame behind the C128 game: make it at the first `ready` after fire.
- Putting a new label (`way`) on a line that was an anonymous `+` moved the target of an earlier `bpl +`:
  every forward turn went wrong. Name the branch's target instead (`bpl way`).
- The helicopter's ring lagged a pixel behind while the window moved: `pickups.in_view` measures from
  `traffic.cx`/`cy`, set only in `traffic.show` (after the ring is listed) and used as scratch by
  `police.make_lit`. `heli.corner` works the corner out itself. Making `traffic.show` call a shared corner
  routine put what waits after the map 1 byte over, and costs every frame 12 cycles: don't.
- `pass()` does not compare the sprites' list, only the pictures do: a wrong `sprites.n` showed up only as a
  late frame. In the middle of the city the helicopter starts out of view; at the top (200, 24) it does not.
- A branch "always" after `adc` (`bcc` then fall through) was not always: the leaving code fell into the
  following code going up. Check the carry on both ways.
- The title with the game (`make music`) must end by $d000 (LOAD stops there): watch it when the program file grows; check with `src/title.asm`'s `.cerror` turned to a `.warn` of `*`. The helicopter's rows
  ($3748-$37f1) now wait in the title screen's room below its tune (about 1.4 KB left). Skipping zero runs
  instead fails: the music test compares the moved game whole, and `ARROW_FRAME` relies on its zeros.
- 64tass `--labels` writes only labels outside blocks: `src/title.asm` cannot see `heli.*`, so main.asm has
  `heli_rows` (and the viewer build its own).
- Room in `low_more`: data costs the same anywhere, so a table moved to `low_code` frees its bytes (PR 6).
- Ramming's code in `TOP_CODE` or `car_extra`: both are in the waiting image, which is full (and `TOP` had
  8 bytes). It went to `low_code` / `low_more`. `ram` as a label clashes with `RAM`.
- The busted and wasted tests hung after `status.init` moved out: they wrote `bcd(7)` (3 bytes) to the one-byte
  `status.ammo`, and the third byte, past `status.knife`, is now `status.say` (it was the spent `init`). They
  write one byte now (`tests/e2e/police.test.mjs`). Write a variable's own size only.
- A `.dsection` declared inside a `.section` is that section's child: `.section once_msg` alone is "not
  defined"; nest it in `.section tile_room1`. A dotted section name is a syntax error.
- Two colour routines (3c1fa91): 20 raster lines too slow, 3 late frames. Do not retry for room.
- Turning copies the right way round in spare time (`ahead`'s `none`) would save the miss 16 lines: 45 bytes,
  and EXTRA+late had 11.
- `TOP` really has 4 bytes (a 400-byte fill test overflowed it); zero page is full to `$df`. Branches cannot
  cross between sections in different rooms: glue pieces with `jmp`.
- A store to `$00ff,x` is a zero-page store that wraps round in page 0: it overwrote the CPU port at start.
  Copying into the stack page needs `sta @w` (`src/main.asm`, `lay_down`).
- Code waiting after the map must end before `HIGH_CODE` (what start runs once included): once it did not, and
  copying the code up wrote over `car.init` before it ran (the check in `src/waiting.asm` now covers it).
- Writing the border black in every frame with no heat broke the timing-tight screen test (above).
- 64tass labels are case-insensitive: a constant and a label of the same letters clash (`GET_OUT`/`get_out`,
  `WINDOW`/`window`, `pace`, `down`, `px`). Macros' names clash with labels too (`put`, `gate`).
- `status.digit` in `HIGH_CODE`: the build with sixteen cars (traffic tests) overflowed it by 18 bytes.
- Code under the I/O area must not call `crime` / `status.add_heat`: that is a second `io_gate`, whose
  return switches the I/O area back in under the caller, and the program hung. Use `status.heat_a`.
- No walls touch the roads (pavement between), and the car cannot be put within 8 px of the map's edge: the
  wall case of the push test is on the pavement by a building (330, 41), wall from y 48.

## Next

#171 is finished once PR #184 merges. Candidates for the next task (open issues): #178, backup's siren on at
once and heard from twice as far (the rest of the owner's "sirens weren't blaring" question); #172, the C64's
two tunes; then Sleazeburg128's #175 (modern) and #176 (the radio). The owner picks.

## Subagent files

- None for #171.
