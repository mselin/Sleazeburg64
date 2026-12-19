# Size pass: traffic, pickups, status, video, main, radio, irq, waiting

## Assignment

Make the runtime code and data of src/traffic.asm, pickups.asm, status.asm, video.asm, main.asm, radio.asm,
irq.asm and waiting.asm smaller, with exactly the same behaviour, for the jobs (#9). Leave status.asm's `said`
and the message packing alone, and leave video.asm's screen copy and colour routines' timing alone. Branch
claude/size-pass-4.

## Findings

Room left per region (room.sh, C64 build), before → after:

| region   | before | after | saved |
|----------|-------:|------:|------:|
| low_code |     43 |    55 |    12 |
| io_code  |      1 |     5 |     4 |
| io_more  |     26 |    38 |    12 |
| texts    |     23 |    23 |     0 |
| more     |      4 |     9 |     5 |
| late     |     57 |   109 |    52 |
| high     |      0 |     0 |     0 |
| gap      |      3 |     3 |     0 |
| top      |     46 |   381 |   335 |

420 bytes in all, plus a byte in tile_room6 (main.asm's move_axis) and two bytes of zero page (traffic's `ia` and
`ic`, no longer used). Nothing that runs every frame is slower; most of what changed there is faster.

## Changes

Commits 10f85e5, 6ed3fc8, e329537, 68c899e and ab8dd37 on claude/size-pass-4.

- traffic.asm (top, 335):
  - `div12` is a 9-byte subtract loop (A = X = A / 12, keeps Y), not a 104-byte table. Only enter (at a
    crossing's first tile, after the mod12 check) and try_spawn use it, both now and then. `mod12` stays: honk.asm's
    `row` reads it too.
  - `look` returns A = 1 or 0; upkeep stores it in blocked (`ldx i; sta blocked,x`): 15 bytes less in each of the
    four `ahead` expansions, the same cycles.
  - `ahead`'s side checks (8 expansions with the passers-by) and `within`: the high byte with the carry of
    `cpx #256 - reach` added is 0 only for -reach..255-reach, then the low byte + reach is compared. Shorter
    and faster than adding to both bytes first.
  - far_away: the difference's low byte in Y, high on the stack, + FAR, then `cpy`/`sbc` (12 less an axis).
  - along: the fourth expansion (go_north) gets `last`, branches to moved and falls into a shared `set_entered`
    just before it; the others `jmp set_entered` (same cycles, entered stays 1 as the tests want).
  - enter: the crossing check is `and #2; lsr; eor mod12,x`; ix and iy come straight from tile_at + div12 of the
    car's x and y, and ka is one of them (ia and ic gone from zero page). The edge of the city is a table by
    direction (`edge`: 8, 8, 0, 0). The way picked counts its high byte in Y.
  - try_spawn: nx/ny written through X (`.cerror ny != nx + 2`), compares with `cpx`/`sbc`, the near check with
    the carry trick, rnd * 3 with the sign byte worked out once (2 * rnd's high byte is the same sign byte),
    sink and entered cleared with the rest.
  - bump: the old distance first so one `bcs` decides "nearer"; reach_a/reach_c hold reach + 1 so each box check
    is one `bcc`/`bcs`; its loop ends with `bne bump_each`.
- pickups.asm: cash adds $50 (rnd mod 6) + 1 times through pay (no cash_lo/hi table: io_more, io_code);
  take_io keeps X through rnd; take_drop_io sits before take_io in io_code so it reaches knife with `beq`;
  taking returns C clear when taken and one ends with `rts`; one's quick checks branch to place_all's rts
  (`none_here`); near_one clears close with `dec`; `within` with the carry trick.
- status.asm (late): the weapon's colour without weapon_ink; bar's full and part cases share `inked`; update
  branches to row3_work and falls into it at its end; scale keeps its sum's low byte in A; row 1's money and
  ammo share `digits`.
- video.asm (late): ahead loads pos_of once in `add`, `bcs slow`, and the copy's last columns pick k_last or
  start - lines with one jump less; draw_col ends its loop with `bne col_pairs` (faster).
- main.asm: move_axis `bne stay` after the clamp (`.cerror` that MAX_X and MAX_Y are over 255).

## Verification

- `make`, `make c128` (Sleazeburg128 assembles; its program files are the same size as before).
- traffic, police, pickups, panel and heat e2e tests after each step; then the whole suite at ab8dd37,
  `flock … make test`: exit 0, tools 79 pass / 0 fail, e2e 235 pass / 0 fail (late-frame tests included), and
  the emulator screenshots made.

## Open questions

- status.asm's msg_left_lo/hi (48 bytes, io_code) could be worked out in said from the length it already has
  (len * 7 + 76: every message is 18 or more long, so the max with 200 never bites): about 35 bytes. Left alone,
  as said was just rewritten.
- video.ahead repeats follow_car's clamp (target - centre, 0..MAX, - cam, ±FOLLOW: about 50 bytes). Sharing it
  costs follow_car a jsr every frame, so it was left.
- irq.asm's three handlers end with the same 11 bytes (ack, restore, rti); a `jmp` to one would save 16 but
  costs 3 cycles a frame each, after the timed writes. Left, by the rule.
- status.asm's row1_colours (40 bytes) as 8 runs would save about 13 but costs about 5 raster lines when row 1
  is drawn. Left.
