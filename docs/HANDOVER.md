# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 30 November 2026: "do #178, the sirens". Issue #178: "Backup is heard coming: a radio-called
police car's siren, on at once and heard from twice as far". A car sent is switched on as it is sent, marked as
answering a call (the mark clears when its siren goes off or the player takes it), and heard from 2 x NOTICE.
Tests: the police model and a test in `tests/e2e/police.test.mjs`.

## Plan

1. `src/police.asm`: the mark, `respond`, `hear`; room for them. Check: `make`, `make c128`, `make music`,
   room.sh over game, C128, `SPAWN=0 CARS=16`, `HONK=0` all >= 0. Status: done (C64 police_high 0, late 0).
2. JS model (`tests/e2e/play.mjs` backup/officerDown/lit switch, `traffic-model.mjs` lit). Check: the
   police and heat tests pass. Status: done.
3. A test in `tests/e2e/police.test.mjs`: backup marks a patrol car and switches it on in the same frame; the
   siren sounds with it between NOTICE and 2 x NOTICE away; the mark goes when the player takes it. Check: passes.
   Status: done (two tests, "heard coming").
4. ROADMAP (police: "Heard coming", the C64's halving) and this file. Check: written. Status: done.
5. Full `make test` (about 10 minutes, in a subagent or background). Check: all pass, no late frames.
   Status: done (all pass; `make test-music` fails, as on main: Verification).
6. PR "Closes #178"; merge when green. Status: open, mselin/Sleazeburg64#185.

## Established

- **The design** ("Heard coming", mselin/gta-c64#140; browser `respond(c)`): a car sent by backup or officer
  down (only one not chasing yet) has lights and siren on at once and `respond` set; `sirenNear` hears it from
  `NOTICE.car * BACKUP.hear` (2); `copLightsStep` clears `respond` when the siren is off or it is the player's
  car. Only the police close (`around`, NOTICE) flash the border: the reach is the siren's sound only.
- **The C64's way**: the mark is bit 7 of `police.lit_on` ($81: on and answering). `respond` (police_extra,
  falls into `gate_join`) marks a patrol car and joins it; `backup` and `all_units` call it. Everything that
  turns a switch off writes 0 (lit_off, `unhook` at heat 0, `new_car`, `foot.asm` out), so the mark goes with
  it. `lit_set` ORs 1 in (keeps the mark); `take_cop` takes `lit_on & 1` into `mine_on` (own_switch EORs it).
- `hear` (police_high, falls into `within`): with `lit_x` bit 7 set, the difference (A high, Y low) shifted
  right as a signed number first: heard within -300..+301 px each way (the halving rounds down). The model must
  do the same: `(((d << 16) >> 17) + 150) & 0xffff) <= 300`.
- `within` keeps X now (pha/pla for tax/txa): the `ldx looked` after it in `watch` and `ldx lit_x`/`stx lit_x`
  in `lit_kept` went. `off_x`/`off_y` still need theirs (they use X themselves).
- Room (room.sh, scratchpad `room/room.sh`, prints FREE per `.cerror`): moved `pave_wait`, `roll`, `wail`,
  `tone` to tile_room1 (3 left) and `space_down`, `lit_now`, `lit_x` to low_more (4 left). After: C64
  police_high 0, late 0, low_code 10; C128 police_high 0, late 1, low_code 0 (C128 has none there); 16 cars
  police_high 15, late 2. Tables sized by SLOTS (17 with 16 cars) must stay put.
- Tests read variables by label (`play.mjs` 60-63: `police.wail`, `tone`, `mine_on`...): moving them is safe.
- With no heat, switches (and so the mark) go off only the first time a car is shown in view (`lit_shade`'s
  `unhook`; the model's `show`). Clearing them in every frame with no heat costs 3+ bytes in police_high (0
  free) and the C128's low_code (0 free): kept lazy and written down in ROADMAP as where the C64 differs. The
  second test puts a wrecked traffic car in view so that the clearing happens.

## Changes

- Sleazeburg64, branch `claude/confident-euler-70sqzi` (from main 42dc1d7): `src/police.asm`;
  `tests/e2e/play.mjs` (`respond`, used by `backup` and `officerDown`), `traffic-model.mjs` (`litSwitch`:
  `hear`, the mark kept), `foot-model.mjs` (`mineOn` takes `lit & 1`), `police.test.mjs` (two tests, "heard
  coming"); `docs/ROADMAP.md` ("Backup is heard coming" on the C64, and the #171 entry).

## Verification

- `make`, `make c128`, `make music` assemble; rooms as above.
- `node --test tests/e2e/police.test.mjs`: the 41 earlier tests passed; the two new ones pass.
- `make && make c128 && make music && make test`: all pass (tools 32/32, e2e 185/185 with the C128's, the
  emulator test); no late frames.
- `make test-music` fails: "the game started from the title screen does not look like the game started
  directly". Row 3 of the panel still says `FIRE: HANDBRAKE. STANDING STILL: GET OUT` in the chain, where the
  direct start shows the election fund. It fails the same way on main 42dc1d7 (a scratch worktree, the same
  picture), so it is not #178's. CI does not run it. Not looked into yet.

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

Merge mselin/Sleazeburg64#185 when CI is green (merge main in if it is behind). Candidates after: why
`make test-music` fails on main (above); #172, the C64's two tunes; Sleazeburg128's #175 and #176.

## Subagent files

- None for #178.
