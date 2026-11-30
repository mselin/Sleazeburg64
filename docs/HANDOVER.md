# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 29 November 2026: "do the spin

Also remove modern version, only classic version should stay with c64.

However begin work for c128 version, which should have modern and classic modes. Also c128 version should have
a radio with different tunes, where c64 version will have only title page tune, and car radio tune."

And then: "Also add links etc. to c128 version to mselin github profile and mselin.github.io page, as well as to
the Sleazeburg64 page. c128 version should be called Sleazeburg128"

Then: "Have the car sprites and people sprites changed in size? Also police cars didn't look like police cars
yet, and sirens weren't blaring, nor red/blue lights blinking."

Then, 30 November: "make a Sleazeburg128 logo for the title picture"

## Plan

1. PR 9-20 (#152-#179): merged. The spin (#177; #46 keeps weight open); modern out of the C64 (#123), its notes
   in the ROADMAP's Sleazeburg128 section with issues #171-#178 (PR 20).
2. PR 21 (closes #174): the first Sleazeburg128, the classic game in C128 mode, `make c128`, its x128 test
   (`tests/e2e/c128.test.mjs`) and its page (`site/c128/`, linked from `site/index.html`, deployed at
   `https://mselin.github.io/Sleazeburg64/c128/`). Check: full `make test`, CI, page deployed. Status: merged
   as #180 at 604341e; the page waits on `main`'s deploy.
3. Links to Sleazeburg128. Both sites take their game lists from mselin.github.io's `games.json`
   (`.github/scripts/games.py` writes the homepage cards; mselin/mselin's `games_table.py --check` compares its
   README rows with the published file). Sleazeburg128 has nothing to play in a browser, so `games.json` gets an
   optional `download` link (card "Download", row "Download it"). Committed locally on
   claude/confident-euler-70sqzi, on top of both `main`s' new Games section: mselin.github.io be7d0a8 (also its
   README's table), mselin 0eb493e. Order: PR 21's page live, then the homepage PR merged and deployed, then the
   profile PR (its check reads the published file). Check: both merged. Decision: Sleazeburg128 lives in this
   repository; it can move if the owner makes mselin/Sleazeburg128.
4. The owner's police question: done. Sizes changed by #126 (car 19×10 → 20×11, people 1/1.2); the police
   car's own picture was never made (#171); siren and lights in a VICE chase: findings on #171.
5. PR 22 (closes #181): Sleazeburg128's logo, 128 on the title picture's plaque for 64 (`tools/logo128.mjs`).
   Check: `tools/logo128.test.mjs`, the x128 test, CI. Status: tests pass locally; to be opened.
## Established

- **Where the rules come from.** The game's rules and look: `specs/design.md` in mselin/gta-c64, read as
  `git show origin/main:specs/design.md` (never changed from here: `.claude/CLAUDE.md`, "Stay in this
  repository"). Unclear or missing there: say so in an issue there. The two opened from here, mselin/gta-c64#108
  (officers' pace and arrest on foot) and #111 (the share of patrol cars), are answered by mselin/gta-c64#116
  (merged): officers walk at 47 × PERSON and arrest within 7 × PERSON; patrols are 7 % of traffic. At the C64's
  scale 1, `people.COP_PACE` (47 px/s) and `police.ARREST` (7) match; the patrol share is PR 7.
- **"The design doc" in the protocol.** Its finishing step moves lasting decisions into the design doc, but
  sessions here may not change mselin/gta-c64's `specs/design.md` (`.claude/CLAUDE.md`). Here they go into
  `docs/ROADMAP.md` (how the C64 does it, where it differs) and `docs/NOTES.md` (memory, tools, threads); a
  design gap goes to an issue in mselin/gta-c64.
- **Merging.** Branch, pull request, merge commit once every check passes, without asking; behind `main`: merge
  `main` in and wait again (`.claude/CLAUDE.md`). CI: `.github/workflows/build.yml`, checks `build` and
  `All checks passed`.
- **Testing.** `make test` runs everything in VICE (x64sc) with JavaScript models held to the program frame by
  frame (`tests/e2e/play.mjs` `World`, `pass()`); about 25 minutes. Last full run (PR 19): 180 pass, tools 27.
- **Memory is the constraint.** The map of it, and what is left where, is in `docs/NOTES.md` ("Commodore 64
  port"). Since 27 November 2026, code that runs now and then lives under the I/O area (`$d000`-`$dfff`) and
  runs through `io_gate` (`src/main.asm`), interrupts off; the panel's messages are there too
  (`status.say` copies one out). Code run every frame must fit the small gaps (`HIGH_CODE`, tile rooms, the
  stack page, `low_code`).
- **Frame time.** One screen test (`tests/e2e/screen.test.mjs`, "whatever is on the screen not shown") fails
  with about 15 more cycles in every frame with no heat: keep such frames as they are.
- **Done on the roadmap**: everything up to the play page and the police; `docs/ROADMAP.md` has each.
- **Space for the siren switch.** The C64 reads only joystick port 2, and fire is getting in and out and the
  handbrake, so the browser's horn button is Space here: read once a frame only while in a police car, with
  CIA1's port A set to output for the scan and back to input after (`src/title.asm` leaves it input).
- **Tests that stop mid-frame** (the helicopter's, PR 16): a test that stops at a label mid-frame must `pass()`
  once with the same joystick before changing it. The helicopter as built, and the late frame: `docs/NOTES.md`.
- **Not tried on real hardware:** everything C64 has run only in VICE. The owner tests on a C64 and a C128D.

## Changes

- PR 22, on claude/confident-euler-70sqzi: `tools/logo128.mjs` (the digits, drawn over 64 with the stripes'
  middles cut), `tools/picture.mjs` (`c128` draws it), `Makefile` (the dependency), `tests/e2e/c128.test.mjs`
  (the picture as the build makes it), `tools/logo128.test.mjs`, ROADMAP, NOTES, `assets/README.md`.
- PR 21 (#180, merged at 604341e): `src/c128.asm` (BASIC 7 line, mover, MMU set-up), the game built
  with `-D C128=1` (`io_in`/`all_ram` macros in `src/c64.inc`; `top_low` and the hole at `$ff00`-`$ff04`;
  `grip_of`, `m18`, lanes and colours moved), `tools/picture.mjs` (the c128 layout of the title picture),
  `Makefile` (`c128`, `test-c128`), `tests/e2e/vice.mjs` (`machine: 'c128'`, C128 ROMs fetched pinned into
  `.cache/`), `tests/e2e/c128.test.mjs`, CI (`make c128`, both pages validated, `public/c128/`), the pages,
  `docs/NOTES.md` ("3. Sleazeburg128"), `docs/ROADMAP.md` (#174 done in its first form). The C64 build is not
  byte-identical to before by design (`grip_of` and `m18` moved); the full test suite holds it.

## Verification

- Sleazeburg128 in x128 (`node --test tests/e2e/c128.test.mjs`): the file's BASIC 7 line and end; the title
  picture pixel-exact; fire starts the game with `$ff00` = `$3e` and C128 mode kept (`$d505` bit 6 clear); the
  panel; 100 frames held to the C64's models. It fails with the C64's picture layout or one pixel wrong.
  `html-validate` passes both pages. Builds in this checkout are byte-identical to the scratch worktree's.
- Full `make test` with these changes, locally: passed (27 unit, 182 end-to-end, the C128 two among them).
- A load from `build/sleazeburg128.d64` in x128 with an emulated 1571 and true drive emulation (scratch script,
  not a test): it reached `start` with `$ff00` = `$3e`, `$d505` = `$b7` (C128 mode, 40 columns) and showed the
  title picture. Not checked there after fire (the tests hold the game).
- The logo (PR 22): `node --test tools/*.test.mjs` 32 pass (5 new); `tests/e2e/c128.test.mjs` 2 pass with the
  picture pixel-exact in x128. In the C64's cells 94 of the plaque's pixels take another colour, against 64's
  105. The no-op logo fails the new tests; the digits' shapes are judged by eye only (the test reads `DIGITS`).
- Unverified anywhere: real hardware (the owner's C64 and C128D); a 1571 load outside VICE; sounds only as
  registers.

## Dead ends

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

Open PR 22 (the logo, closes #181) and merge it when green. Once
`https://mselin.github.io/Sleazeburg64/c128/` is live, step 3: push the two link commits, homepage first, each
merged when green.

## Subagent files

- `docs/handover/c128.md`: C128 research (boot, x128 in tests, memory, modes); folded into `docs/NOTES.md`
  ("3. Sleazeburg128") and deleted.
- `docs/handover/police-check.md`: a chase in VICE; done, folded into the comment on #171 and deleted.
