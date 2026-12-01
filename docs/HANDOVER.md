# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 30 November 2026: "do #172, the two tunes". Issue #172: the C64's two tunes, the title page's and
the car radio's. Part 1 (the player, `tools/tune.mjs`, SUNSET DRIVE on the title page) is merged (#189).
Part 2: the car radio tune, playing while the player is in a car, with room in play for a player and the tune,
raster time every frame, and a share of the SID (voice 1 the siren, voice 2 the helicopter's chop, voice 3 Big
Honk's honk). Original, with title, author and copyright (`music/README.md`). Part of #12.

## Plan

1. Room: tile characters keyed by pixels only (54 of them, 64-117); chars 120-183 ($3bc0, 512 bytes) are the
   radio's code; the page at $4400 (the old `char_colour`, never read in play) its tune and variables. Done.
2. `src/radio.asm`, `tools/radio.mjs` (compile check and model), unit tests, and an e2e test holding the 6502
   player to the model every frame. Done.
3. Playing at the end of the main loop, held when the raster is in [216, 250). Late-frame and frame-budget tests
   unchanged. Done (SKIP 34).
4. In a car only, sharing the SID (`tests/e2e/radio-game.test.mjs`). Done.
5. The panel's row 3 `RADIO SID FM: NEON MILE` in a car with no message (light blue). Done.
6. NEON MILE credited, a VICE recording sent to the owner, ROADMAP and NOTES, full `make test`, PR "Closes
   #172", merged when green. In progress: the PR.

## Established

The durable facts are now in `docs/ROADMAP.md` (the two tunes' entry; the arrow's 16 px) and `docs/NOTES.md`
("Our own two tunes"). What is only useful to someone changing the radio:

- Room after it (room.sh after `make`): radio_code 1 byte free (main.asm:816), the page at $4400 10
  (main.asm:841), EXTRA_CODE 0, $2000 10, $3800 10, $d600 9. Anything more in the radio needs room found first.
- Its most in a frame: 1,261 cycles (`tests/e2e/radio.test.mjs` test 2, `MOST` 1400). SKIP 34 comes from the
  1,750 or so cycles between line 216 and the bottom interrupt (`tools/radio.mjs` comment).
- Where the main loop ends (scratch, traffic build, long drive, 1500 frames): mostly 124-208, 38 frames in
  [216, 250); with the radio in, 0 missed and it never ran into the bottom interrupt.
- The variables are emitted by `tools/radio.mjs` as the model starts them, so nothing sets them at start;
  `radio.init` (once_sq) only sets voices 2 and 3's pulse width to $0800 (voice 1's is police init's).
- The golf that made room for row 3: `read_event` and `next_pattern` inlined in `read_on`, the slide falling
  into `fhi`, `voff` in the page, no `note` (pnote stays till the step's last frame, so SPEED 3 or more; the
  octave table's +1 is in i_n1/i_n2, `tools/radio.mjs` PLUS1), no `ostart` table.
- SID owners and what the radio restores while each sounds: `tools/radio.mjs` RESTORE (voice 1: +5, +6; voice 2:
  +7, +8, +12, never +13, which heli.asm sets at each spawn; voice 3: +14, +19, +20).
- VICE's monitor reads the SID's registers back as written, so e2e tests check them with `vice.read(0xd400,
  25)`. The program cannot.
- Row 3 changes only when a message expires (redraw3): every lasting change of `foot.on` goes through
  `foot.asm` hint, which says a message.

## Changes

Branch `claude/confident-euler-70sqzi` from main 21cb7e2.
- `tools/assets.mjs` (tile characters by pixels only), `src/main.asm` (radio_code, radio_data, `jmp
  radio.frame`), `src/police.asm` (`siren_off`; downed ends in `jmp radio.frame`), `src/pickups.asm`
  (`A_LOWEST`), `src/irq.asm` (header), `src/status.asm` (draw_row3 -> `radio.idle`, `fund`, `spaces`).
- New: `src/radio.asm`, `tools/radio.mjs`, `tools/radio.test.mjs`, `tests/e2e/radio.test.mjs`,
  `tests/e2e/radio-game.test.mjs`, `music/neon-mile.txt`; the Makefile's build/radio-tune.inc rule.
- Tests changed: `tools/assets.test.mjs` (per-character colours become "no two alike, end by 120"),
  `tests/e2e/pickups-model.mjs` (A_HIGH 194), `tests/e2e/panel.test.mjs` (the radio in a car, the fund on foot).
- Docs: `music/README.md`, `docs/ROADMAP.md`, `docs/NOTES.md`.
- Commits 3c90085, 72d4dbb, a1e9e9b, ade837a, e770bbb, and the docs commit.

## Verification

- `make`, `make c128` OK; tools tests 48/48; e2e radio 2/2, radio-game 2/2, panel 5/5, pickups 9/9.
- The model check caught each deliberate break tried (the hold's line, voice 2's restore, voice 1 over the
  siren, on-foot gates $ff).
- Full `make test`: see the PR's description and CI.
- Not verified: how NEON MILE sounds on a real 6581, and the radio on real hardware.

## Dead ends

- `radio.init` setting up the variables in once_sq: the packed copy ran 12 bytes into the interrupt vectors
  (main.asm:869). They are in the file as they start instead.
- A pulse width per instrument: 113 bytes over radio_code; every voice is $0800.
- `src/player.asm` (the title's) in play: 451 bytes and up to 2,293 cycles a frame; too big and too slow.
- Earlier tasks' dead ends: `docs/NOTES.md`, Don't.

## Next

Merge the #172 PR when green. Then candidates: Sleazeburg128's radio of several tunes (#176), which can reuse
`src/radio.asm` and `tools/radio.mjs`; whether Sleazeburg128 gets its own repository (asked, no answer yet).

## Subagent files

None (the room survey is folded into ROADMAP and NOTES).
