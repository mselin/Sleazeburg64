# Room survey: play-time memory for a car-radio player

## Assignment

We need about 400 bytes of memory that is free while the game is being played ("play time"), for a small
car-radio music player and its tune. Every region the build checks has only 0-12 bytes free. A separate plan
already packs the panel's text messages (src/status.asm, MESSAGES, m0-m22) 6 bits a character; don't re-survey
those. Find OTHER play-time room: bytes that are unused, or could be freed cheaply, during play.

This was read-only: no source, test or tool was changed. Already known and not repeated here: room.sh's figures,
a full zero page, and the stack (64 bytes kept, measured 16 deep).

## Findings

In short: **B and A together free 784 bytes and cost little.** B alone (528 bytes in one block) is enough for 400.

| # | What | Where | Bytes | Effort | Risk |
|---|------|-------|------:|--------|------|
| B | Duplicate tile characters | $3bb0-$3dbf (chars 118-183), one block | 528 | small | low |
| A | `char_colour` page, unread in the game | $4400-$44ff, one page | 256 | a few lines | low |
| - | SQUARES' negative halves (only an option) | $be01-$beff, $c101-$c1ff | 510 | high | medium |
| C | Font characters that no text uses | 10 chars; 8 + 24 bytes next to the helicopter's font sections | 80 | low | medium |
| D | Padding in the busted/flatlined reasons | IO_MORE (under I/O) | 34 gross, ~20-25 net | low | low |
| E | Small items | see below | 8-12 each | - | - |

### B. Duplicate tile characters: 528 bytes, $3bb0-$3dbf

- **What.** `tools/assets.mjs:34` makes a tile character's key from its pixels and, when the character has
  colour-3 pixels, the tile's colour as well:
  `const key = bytes.join(',') + (ownColour ? `/${colour}` : '');`
  That suffix used to matter, when colour memory came from each character's colour (`char_colour`). The game
  now sets colour memory from the tile (`tile_colour` at $4600, read in `src/video.asm:1020` `read_tile`), so
  the suffix only makes copies. 112 of the 120 tile characters have colour-3 pixels, and the city has 7 tile
  colours (9-15).
- **Count.** Of the 120 tile characters (64-183), only **54 have distinct pixels**
  (`survey/dedup.py` on `build/chars.bin`). If the key is just the pixels, the tile characters are 64-117. That
  frees **chars 118-183 = $3800 + 118*8 .. $3800 + 184*8 - 1 = $3bb0-$3dbf, 528 bytes in one block.** It sits
  between the last tile character and Big Honk's frames (`HONK_FIRST_CHAR = 184`, `tools/assets.mjs:153`,
  $3dc0), and both of those stay where they are.
- **Why it is free in play.** After the change the tile tables (`tile_tl`..`tile_br`, $4000-$43ff) hold only
  117 or lower. Text uses 0-63, Big Honk's sprites start at 184, and the bar uses 248-255. So no screen cell
  ever shows codes 118-183, and the VIC never fetches $3bb0-$3dbf as character data. It is plain RAM to the CPU,
  so code or data can go there.
- **Evidence it changes nothing on screen** (a copy of the tools with only the key changed, built into scratch):
  - `max(tile tables)` goes from 183 to **117**. `tile_kind` (1280-1535) and `tile_colour` (1536-1791) in
    `tiles.bin` are byte-for-byte the same, and so are `map.bin`, the font and Big Honk. All program labels are
    the same (`diff` of the two VICE label files is empty).
  - In VICE, the game was driven along the same 1,088-frame joystick route twice (normal build, then B build),
    with a picture taken every 10 frames: **110 pictures (105 distinct), 0 differing pixels**. RAM outside the
    charset and tile tables differed only on the screens' pages ($31-$33, $35-$37): the character codes, as
    expected.
- **What else changes.**
  - `tools/assets.test.mjs:51-69` checks each tile character's colour (`tiles[1024 + ch]`, line 55). Those
    tests describe the old scheme and would be replaced, e.g. by a test that each tile's look depends only on
    `tile_colour`, or that no two tile characters have the same pixels.
  - The e2e models already use `tile_colour` (`tests/e2e/game.mjs:161-163` `cityColour`), and their tile
    lookups (`game.mjs:157`) read the built assets, so they follow the change.
  - `tests/e2e/city-viewer.test.mjs:92-93` and `tests/e2e/music.test.mjs:188` compare memory with the built
    `chars.bin`/`tiles.bin`, so they follow it too.
- **Effort:** one line in `tools/assets.mjs`, a test rewrite, and a section (with a `.cerror`/`.fill`) at
  $3bb0-$3dbf in `src/main.asm`'s charset block (lines 799-811). That block would also need a guard that the
  tile characters end by $3bb0. **Risk:** low. One possible risk: if a future tile needs a character whose
  colour-3 pixels look different per tile, it would show the wrong colour. That cannot happen now, because
  colour memory is per tile and a character's colour-3 pixels always take the colour of the tile it is in.

### A. `char_colour` page: 256 bytes, $4400-$44ff

- **Where:** `src/main.asm:829`, `char_colour .binary "tiles.bin", 1024, 256`, at $4400 (VICE labels:
  `al 4400 .char_colour`).
- **Why it is unread in play:** `char_colour` has no other reference in `src/`, `tools/` or `tests/`. The
  shipped game's listing (TITLE=1) has **no operand anywhere in $4400-$44ff**. The page arithmetic in
  `src/video.asm:797-806` and `849-856` uses only `tile_tl`..`tile_br` ($40-$43). The last user went in commit
  9ea1658, "Make room in the frame: faster multiplying, colour memory a tile at a time".
- **Evidence:** in VICE, writing a pattern over $4400-$44ff once play began, then driving the route above, gave
  **0 differing RAM bytes and 0 differing colour cells**. A control, poisoning `tile_colour` ($4600-$464d),
  changed **840 colour cells**, so the test does detect this kind of damage.
- **Fix:** in the game (`VIEWER == 0`) replace line 829 with a section that fills to $4500 (like `#room`'s
  `.cerror`/`.fill`), and keep the `.binary` for the viewer. The viewer test compares the whole `tiles.bin`
  (`tests/e2e/city-viewer.test.mjs:92-93`), so the viewer should keep it, or the test should skip that page. If
  B is done as well, `assets.mjs:219-220` could stop writing `char_colour` altogether, but that is not needed.
- **Effort:** a few lines. **Risk:** low.

### Option, not recommended: SQUARES' negative halves, 510 bytes

`car.init` (`src/car.asm:177-240`) builds the quarter-square tables low and high at `SQUARES_START = SQUARES-255`
($be01) and `SQUARES_HI-255` ($c101), so `mul_c`/`mul_s` (`src/car.asm:370-450`) can index with a signed
difference. Using only the non-negative halves would need |x-s| on each look-up. That costs cycles in a frame
that is already tight, and it has an edge case at s=256. The two 255-byte halves would be freed. **Effort:**
high. **Risk:** medium. Listed only in case A and B are rejected.

### C. Font characters no text uses: 80 bytes

- Unused screen codes: **0 '@', 26 'z', 33 '!', 35 '#', 37 '%', 39 ''', 43 '+', 60 '<', 61 '=', 62 '>'**
  (`survey/font.py`).
- Every text was checked: the panel messages, the busted/flatlined reasons (`src/police.asm:2059-2076`), the
  panel rows, titles and digits. Together they use only ` "$&()*,-./0-9:?a-y`. `msg_buf` never held a 0 byte
  in view.
- Two blocks join the font slots that already hold helicopter data (`src/main.asm:799-808`):
  - char 26, $38d0-$38d7, just before `heli_font` (27-31, $38d8);
  - chars 60-62, $39e0-$39f7, just after `heli_font2` (59, $39d8).
  That is 32 bytes next to existing sections. The other 48 bytes are 8-byte pieces at $3800, $3908, $3918,
  $3928, $3938 and $3958.
- **Risk:** medium. The music README says tune credits are always shown with a tune. The current in-game
  credit, "music: nemesis the warlock" / "rob hubbard (c) 1987 martech" (`build/tune-ingame.inc`), fits the
  used set. A future title with 'z', '!' or '+' would not. **Effort:** low.

### D. Padding in the reasons: about 20-25 bytes net

`r0`-`r4` (`src/police.asm:2070-2074`) are `centred(...)` to 40 characters each: 200 bytes for 166 characters,
so 34 bytes of spaces. The band is cleared to spaces anyway (`police.asm:1985-1989`) before the 40-byte copy
(`1990-2000`). Storing each reason's length or start column (5 bytes) and copying only the text would save about
20-25 bytes. They are in IO_MORE, under I/O. The saving only helps the player if other code moves there to make
room elsewhere.

### E. Small items

- **$0740-$0747, 8 bytes:** in the panel screen's off-screen tail, between `PANEL_CLEAR` ($0740) and bss
  ($0748). `video.init` clears it once (`src/video.asm:88-104`) and it is never shown or read. Poisoned in VICE:
  no RAM or colour difference other than stack residue at $01e4-$01ed (see Verification). Good for player
  variables.
- **$33f0-$33f7, 8 bytes:** screen A's gap before its sprite pointers ($33f8). Poisoned in VICE with no
  effect. This may already be among room.sh's small figures.
- **TILE_ROOM 80 -> 78** (`src/main.asm:815`): 2 bytes in each of the 6 tile tables, 12 in all. It gives up the
  2 spare tiles kept for the helicopter.
- **`frame.count`/`missed`** (`src/irq.asm:67-68`, updated at 226-228 and 248-250): 4 bytes of bss and about 16
  bytes of IRQ code. Only the tests read them. Not recommended: the tests use them to check frame timing.
- **The 64th byte of each Big Honk frame:** 8 scattered bytes. Not worth it.

### Checked and not usable

- **Unread variables:** no zero-page or bss variable is written but never read (`survey/unread.py` over the
  listing).
- **Start-only code or data in play memory:** no play-memory label is referenced only from start code
  (`survey/startonly.py`). All the inits sit in once-only places that play reuses: `once_sq` -> SQUARES,
  `once_msg` -> `msg_buf`, `late_once` -> COP_FRAMES, `once_basic`, `boot`. The game never restarts.
- **Sprite frames:** all 21 people frames are used. `PAIRS_BACK` ($0200) is needed at run time.
- **Test-only code in the shipped build:** `AUTOPILOT` (`src/input.asm`) and the `MUSIC` test build
  (`src/music.asm`) are build flags, so they are not in the game.

## Changes

None to the repository, apart from this report (and the `docs/handover/` folder it is in).

One slip, now undone: an early `64tass ... -m` call wrote its listing to a stray file named `-m` in the
repository root. I checked that it was mine (a 64tass listing header from this session) and removed it
(`rm -- ./-m`). `git status` is clean apart from this report.

## Verification

Commands, run from `/home/user/Sleazeburg64`. `S` is the scratch directory
`/tmp/claude-0/-home-user/6c62b96f-3c9f-5ca0-b106-1607ee123095/scratchpad/survey`.

- **Shipped build with listing and labels:**
  `64tass --cbm-prg --ascii --quiet -Wall -Wno-implied-reg -I src -I build -D TITLE=1 --vice-labels --labels $S/vice.txt -L $S/list.txt -o $S/game.prg src/main.asm`
- **Play build for VICE** (unpacked, TITLE=0):
  `64tass --cbm-prg --ascii --quiet -Wall -Wno-implied-reg -I src -I build --vice-labels --labels $S/play.labels -o $S/play.prg src/main.asm`
- **Listing and asset analysis:**
  - `python3 $S/dedup.py`: 54 distinct tile patterns of 120.
  - `python3 $S/font.py`: the unused font codes.
  - `python3 $S/unread.py` and `python3 $S/startonly.py`: nothing found.
  - `grep '$44[0-9a-f][0-9a-f]' $S/list.txt`: 0 lines.
  - `grep -rn char_colour src tools tests`: only `main.asm:829`.
- **B build:**
  - `cp tools/*.mjs $S/btools/`, then `sed` on `$S/btools/assets.mjs` to make the key `bytes.join(',')`, then
    `node $S/btools/assets.mjs $S/bbuild`.
  - Then `64tass ... -I src -I $S/bbuild -I build --vice-labels --labels $S/playb.labels -o $S/playb.prg src/main.asm`.
  - Results: the build passed all `.cerror` room checks, the label files were identical, the highest tile char
    was 117, and the kinds and colours were the same.
- **VICE experiments** (with `tests/e2e/vice.mjs`):
  - `node $S/poison.mjs FROM TO` runs a 1,088-frame route twice, the second time with a pattern written over
    FROM-TO at `ready`. It compares RAM ($0002-$cfff, $e000-$ffff) and colour memory:
    - `4400 44ff`: 0 RAM bytes, 0 colour cells.
    - `4600 464d` (control): 840 colour cells.
    - `0740 0747`: 0 colour cells. RAM differed only at $01e4-$01ed.
    - `33f0 33f7`: 0 colour cells. RAM differed only at $01e4-$01ed.
    - Those two were run at the same time. The $01e4-$01ed bytes are stack below the deepest point the game
      reaches, left from before start, not game state.
  - `node $S/look.mjs` drives the route in `play.prg` and `playb.prg` and compares a picture every 10 frames.
    Result: 110 pictures, 105 distinct, **0 differing**. RAM differed only on screen pages $31-$33 and $35-$37.

## Open questions

1. **Credit glyphs (C).** Will the car radio show its tune's credits in the panel? If so, which characters will
   future titles need? That decides whether 'z', '!' or '+' can be given up.
2. **Tests for B.** Is it acceptable to replace the char-colour tests in `tools/assets.test.mjs:51-69`, since
   the game no longer uses a character's own colour?
3. **Spare tiles.** Are the 2 spare tiles (TILE_ROOM 80) still wanted? They only matter if the 12 bytes are
   needed.
4. **Zero page.** The player will need a pointer or two. With zero page full, does it share `tmp` ($0c) inside
   the IRQ, or use self-modified absolute addresses in the freed block?
5. **The SQUARES trade.** Only worth it if A and B are both turned down.
