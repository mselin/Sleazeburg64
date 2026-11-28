# Handover: classic-only (#123)

## Assignment

Issue #123: the C64 version is the classic game only. Work only in /home/user/c123, on the local branch
`classic-only`. Do not push, commit to another branch, open pull requests, or touch /home/user/Sleazeburg64 or
/home/user/gta-c64. gta-c64 may only be read, with `git show origin/main:specs/design.md`. Remove cleanly and
completely:

- `people.difficulty` and everything that reads it.
- The title page's D key and DIFFICULTY line, including `title()`, LINE_ROW and the $c800 stash in
  tools/picture.mjs. The title picture must look as it did before PR #119.
- The scooter riders' frames (scooters.bin, scooterPixels). skaters.bin stays at SCOOTER_FRAMES; renaming
  SCOOTER_* to RIDER_* is allowed if trivial.
- In car.asm: assist, anti, lane, wait, swerve, pull, the a_*/l_* pieces, `jsr anti`, and `lda pull / sta turn`.
  Also BRAKING if only used there.
- The traffic.asm `assist` table, police.fit's assist rolling, foot.asm's assist copying, and status.asm's
  MSG_THEFT, MSG_NO and MSG_LANE, keeping message numbering consistent.
- Tests: delete assist.test.mjs, and take out the difficulty parts of title-page.test.mjs and riders.test.mjs.
- JS models: keep them in step with the program, including the random number stream.
- Docs: README line for $0d80, docs/NOTES.md, and docs/ROADMAP.md. In ROADMAP, mark the #123 work done, keep
  "What will not carry over", and say the difficulty and cursed driver assistance entries were removed by #123.
  Keep the prose plain, in full sentences.
- Never weaken or skip a test that is still meaningful.

Checks: `make -s`, the 16-car build and an AUTOPILOT=1 build must assemble; `node --test "tools/*.test.mjs"`;
the full `make test` must pass, screenshots included. Report the bytes each room gained. Commit on
classic-only with the given trailer.

## Findings

- Nothing in the reverted files changed after #121, so most of the work is the reverse of #118-#121
  (`git diff 14d0eb5 5d2e4a7 -- <file> | git apply -R`), checked file by file.
- On classic, `police.fit` never called `rnd` (`lda people.difficulty; beq +` skipped it), so removing it
  leaves the random number stream, and the models, unchanged.
- Reverting `out_here` inline made HIGH_CODE 2 bytes bigger. src/foot.asm:725 keeps a `park` helper in
  tile_room4 (called at src/foot.asm:531), so `high_end` is 48602, 6 below where it was.
- BRAKING stays: it is used outside lane assist and anti-theft.
- The title page's code stays in `title_code` above `program_end` (src/main.asm:752, src/title-page.asm:22),
  the arrangement from #119, which costs no game RAM. TITLE_HOME stays `$b200`; PACK_HOME moved from `$b500` to
  `$b300`.
- Riders: src/people.asm:63-65 (`RIDER_ODDS`, `SKATER`, `SKATE_SPEED`), src/main.asm:59 and 111-112
  (`RIDER_FRAMES`, skaters.bin). The messages are 0-17 again (src/status.asm:628).
- docs/HANDOVER.md (another session's handover) still describes the assist work. It was left alone.

## Changes

- Commit a08bfa9 (code, tools, tests). src: car, foot, main, people, pickups, police, status, title-page and
  traffic. tools: assets.mjs and its test, picture.mjs. tests/e2e: assist.test.mjs deleted; car, foot, people
  and traffic models, play.mjs, game.mjs, vice.mjs, disk, riders and title-page tests.
- Commit 70aaad2 (docs): README's `$0d80` line, NOTES (frame budget, rooms left, packed copy), ROADMAP (#123
  done, the difficulty and cursed driver assistance entries say #123 removed them).
- A third commit adds this handover file.

Bytes gained, by section (base, then now, in the TITLE=1 build):

| Section | Before | After | Gained |
|---|---|---|---|
| tile_room1 | 128 | 79 | 49 |
| tile_room2 | 155 | 64 | 91 |
| tile_room3 | 130 | 109 | 21 |
| tile_room4 | 141 | 103 | 38 |
| tile_room5 | 138 | 72 | 66 |
| tile_room6 | 159 | 58 | 101 |
| io_code | 1529 | 1516 | 13 |
| io_text | 784 | 744 | 40 |
| once | 127 | 124 | 3 |
| people_high | 1008 | 1006 | 2 |
| police_high | 729 | 725 | 4 |
| status | 1196 | 1187 | 9 |
| title_code | 638 | 153 | 485 |

## Verification

- `make -s`, the 16-car build and the AUTOPILOT=1 build assemble with no errors.
- `node --test "tools/*.test.mjs"`: 26 pass, 0 fail.
- Full `make test`: exit 0. The tools have 26 pass and 0 fail, e2e has 156 pass and 0 fail, and the start,
  autopilot and title screenshots were all made. There are no "not ok" or "error:" lines (log
  /tmp/claude-0/maketest.log).

## Open questions

- TILE_ROOM is still 96 tiles. With the rooms this free, it could go back to 128 (the city has 78); that was
  left for a later change.
