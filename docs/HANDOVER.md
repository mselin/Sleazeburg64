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

1. The setting and the riders: D on the title page turns CLASSIC/MODERN; the line shows on row 0; modern swaps
   the riders' frames for the scooter riders' and sets their colour and speed. Check: `make test-c128` with a
   new e2e test pressing D, a C128 play test of scooter riders (riders128.test.mjs), tools tests for scooters.bin
   and the title picture. **Done and passing; final `make test-c128` run, then the PR.**
2. The bank-1 call path for main-loop code, then anti-theft and lane assist from a08bfa9 (assist.test.mjs).
   Check: e2e tests on modern, frame time at the wheel within budget. Not started.
3. Emergency braking. 4. Car alarms (sound through the radio's IRQ path). 5. GAGGLE cameras. Not started.
6. Docs: ROADMAP, NOTES; close #175. Not started.

## Established

- Common RAM free in both banks (RCR $d506=$04 shares $0000-$03ff): only zero page `$ff` (heli_zp $e0-$f2,
  pickups' a_* $f3-$fe). `$01bc-$01bf` is NOT free: police's `rd` (src/police.asm:750-753). Unpack and
  lay_down (src/main.asm:244-283) leave $ff alone; nothing clears zero page.
- Decided: RIDER_COL = zp $ff holds the riders' colour, SKATER (15) or SCOOTER (13); modern ⟺ SCOOTER, so
  bank-1 code can read the setting there. Spawn `lda RIDER_COL`, show and drop_io `cmp RIDER_COL` (same sizes
  as the immediates). The riders' speed is a byte `rider_spd` in tile_room2 (C128 only), set by the title page.
- Tile tables at $4000-$46ff (src/main.asm:833-841) sit below packed_start: in place at title time. Slack:
  tile_room2 ~9 bytes, tile_room3 ~7, tile_room4 ~3, page $45 ~5.
- RIDER_FRAMES = $0d80, 320 bytes (src/main.asm:124-135), below packed_start: in place at title time.
- At title time the title code runs from TITLE_HOME; unpack then overwrites it with PACK_HOME's copy, so title
  code and data are gone in play (src/main.asm:885-908).
- The C128 title picture: bitmap $c000, screen $e000, colours $e3e8-$e7d0 (`tools/picture.mjs` layout c128).
  Row 0 holds the tune's credit in light grey (`credit()`).
- Riders in code: spawn src/people.asm:599-606 (`cmp #RIDER_ODDS`, `lda #SKATER`, `lda #SKATE_SPEED`), shown
  src/people.asm:750-752 (`cmp #SKATER`), src/pickups.asm:673-675 (`cmp #people.SKATER`).
- The design's line: "DIFFICULTY: CLASSIC - PRESS D" grey (12) / MODERN yellow (7); scooters 52 px/s vs
  skaters 46. The C64/C128 game has no jobs, news or greetings: no wording to change.
- Bank 0 slack per region (bytes): code 2, io 0, low 4, text 12, high 14, more 13, more_io 7, late 1, top 2,
  stack 4, rows 4, boot 10. The packed C128 file ends near $dbe7; it must end by $ff00.
- Frame time at the wheel has about 4 lines to spare: new per-frame work must bring its own time (2 MHz in the
  bottom IRQ, or bank-1 code entered through stubs; to decide in stage 2).
- The old D key (2324033): column %11111011 on $dc00, row %00000100 on $dc01, once a press.
- src/c128.asm's mover used to copy the game down with I/O in ($3e). With stage 1's title page the game's
  image in the file runs past $d000 (game byte $bb72 and up), so those bytes came from the I/O chips and the
  title page hung in music.init (PC at `title_page.music.read_event`). Fixed: it copies in preset B (all RAM)
  and loads preset A before `jmp game.start`. Test: c128.test.mjs compares $0801- with the game at `start`.

## Changes

- Sleazeburg64, branch `claude/confident-euler-70sqzi` (uncommitted, stage 1): `tools/assets.mjs` writes
  scooters.bin again; `tools/picture.mjs` `title128()` (picture with classic's line, three top rows stashed at
  $e800); `src/title-page.asm` D key, `turn`, `next_row`/`show_row` (C128 only); `src/people.asm` RIDER_COL,
  `rider_spd`; `src/pickups.asm` drop_io; `src/main.asm` `heli_zp_end`, title_end bound; `src/c128.asm` mover
  in all RAM; tests in `tools/assets.test.mjs`, `tools/picture.test.mjs`, `tests/e2e/c128.test.mjs` (D test),
  `radio128.test.mjs`, new `riders128.test.mjs` (in `make test-c128`); `tests/e2e/people-model.mjs`
  `setRiders`, `game.mjs` `assets.riders`.

## Verification

- `make c128` builds; packed_title_end $b509 (≤ $b600), title_end $bc67 (≤ $c000).
- `build/sleazeburg64.prg` byte-identical to origin/main's (built in a worktree at $S/base); C64 title.bin same.
- `node --test tools/picture.test.mjs tools/assets.test.mjs tools/logo128.test.mjs`: 28/28 pass.
- First `make test-c128`: tests 2-4 timed out before `title_page.each_frame` (the mover, above). After the fix
  `make test-c128` (c128 + radio128): 8/8 pass. `riders128.test.mjs` 3/3; C64 `riders` + `title-page` 5/5.
  Full `make test-c128` with riders128, tools tests and the C64 byte check: running.
- Build warnings (-Wshadow) now match origin/main's (`row_left`, not `left`, which shadowed player.asm's).
- Unverified: real C128D keyboard read and timing; the look of the alternating row.

## Dead ends

- Earlier tasks': `docs/NOTES.md`, Don't. `64tass --labels` gives only top-level labels: add `--vice-labels`
  for scoped ones (`al e0 .heli:d`).
- In play, `title_page.difficulty` is gone (unpacked over); read RIDER_COL. `L['people.RIDER_COL']` is
  undefined (a constant: not in the VICE labels), so tests name the address (`RIDER_COL = 0xff`).

## Next

Stage 1: once `make test-c128` passes, run the C64 e2e suite's title test, commit, push, open the PR (flag: D key
vs joystick, the row's look, real-hardware timing, scooters 255 ≈ 50 px/s vs the design's 52), merge when green.
Then remove the $S/base worktree and start stage 2.

## Subagent files

None.
