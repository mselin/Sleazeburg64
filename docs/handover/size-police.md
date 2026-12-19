# Size pass: src/police.asm and src/heli.asm

Branch `claude/size-pass-1` (from main abddce1). Only `src/police.asm` changed; `src/heli.asm` is as it was.

## Assignment

Make police.asm's and heli.asm's code and data smaller with exactly the same behaviour, for the jobs (#9);
never slower in every-frame code. Report the bytes freed by region.

## Result

C64 build, free bytes per region (`room.sh build/labels.txt`), main abddce1 → branch:

| region  | before | after | freed |
|---------|-------:|------:|------:|
| low_code|     43 |    59 |   +16 |
| io_code |      1 |    46 |   +45 |
| io_more |     26 |   114 |   +88 |
| late    |     57 |    10 |   −47 |
| high    |      0 |   105 |  +105 |
| texts, more, gap, top | 23, 4, 3, 46 | the same | 0 |
| **measured total** | | | **+207** |

Not measured by room.sh: tile_room1 3 → 13 (+10), tile_room2 0 → 1, tile_room3 0 → 2; the panel page's spare
bytes after `rk` (3) now hold `first`, `second` and `bullet` (virtual, guarded by a `.cerror`). Net 217 freed.
late lost 47 because officer_down (late) took in at_wheel and all_units (high): 8 bytes less in all, high +47.

C128 game (`build/labels128.txt`): low_code 24 → 40, io_code 6 → 51, io_more 26 → 114, late 64 → 17,
high −1 → 102; texts, more, gap, top the same. `make c128` assembles.

## Changes (src/police.asm, lines as on the branch)

- make_banner's title (1980, each_column 2047; io_more, +107): drawn a column of 8 pixels at a time, a glyph
  row's half with each pixel doubled, written as whole bytes through `text_at`, in place of plotting 2×2 dots a
  pixel at a time (plot2, plot, masks, seven variables gone). `title_len` is now `title_columns` (2 a letter).
  The screens' high bytes come from `video.screen_hi` (its third entry is used: `screen_hi + 1,x` for the
  screen not shown) — **keep that table's three entries**.
- One gate (623, io_jump 1968): the seven `#io_gate` copies (10 bytes each) are a chain `ldx #n` / `.byte $2c`
  into one php / io_open / `jsr io_jump` / io_close; io_jump pushes the target from `io_lo`/`io_hi`. Callers'
  flags N, V, Z after a gate differ (none reads them); I is kept as before. (+17 in all.)
- negate_x/negate_y are one `negate` indexed by X (228); chasing and shoot_io pass X = 0 or 2.
- shoot_io's aim (signed 1387): across and down share the west-or-north step; its start copies people.cx, cy
  (from `people.at_person`) to car.px, py in a loop (.cerror on both layouts).
- put_at (1579): one loop over a place's ten bytes (the table now holds cam_lo..cam_hi + 1 first, then foot.pos
  to + 5 with its fraction byte); the hospital is place 10.
- new_car (136): the cruising speed first, white in one place. paint_io (1442): the next colour by looping (the
  eight traffic colours are all different, so the same pick as before). join_io: `lsr patrol,x`.
  officer_out, side_by (WALL compared inside), seat_officer (unseen taken in, falls into officer_out).
- cool_off (1600) shared by calm and paint_io; cant_pay (1613) and calm (1650) taken into down_io (one caller
  each; calm's A is 0 on both ways in). at_wheel and all_units taken into officer_down (898, each_car 915).
- own_switch (834): the message worked out (`.cerror` MSG_SIREN_OFF = MSG_SIREN_ON + 1). busted/wasted (1885)
  share go_down by a bit skip. downed (1910) lost a store nothing read. backup (1807) keeps the calling officer
  on the stack.
- Variables written before they are read moved off the program (732–749): chasing's/shoot_io's dxl..dyh,
  make_banner's four, backup's `b_left` are `rd`'s bytes (shove's; none runs while another uses them);
  on_foot's `slow_car`, `windowed` are `rk`'s (shove's rd_near, done before on_foot); `first`, `second`,
  `bullet` after `rk` at panel_end (`.cerror panel_end + 5 > PANEL_CLEAR`).

Nothing that runs every frame got slower: every-frame code was left alone except for variables moved from one
absolute address to another (same cycles).

## Verification

- The banner's sprite bytes (384 at `banner_sprite * 64`) dumped in police.test.mjs's bannerAndPause (a local,
  uncommitted hook) from main and from the branch: identical for BUSTED and FLATLINED, and the same on all
  ten banners of the police tests after each later change.
- `tests/e2e/police.test.mjs`: 52/52 after each batch (it covers busted, jail, wasted, shots, the paint shop,
  the pavement, patrols, backup, officers getting out, the helicopter).
- Whole suite (`make test`, under the VICE lock) on 96326c3: 79/79 unit tests, 235/235 end-to-end tests, exit 0
  (the late-frame counts included).
- `make c128` assembles.

## Open questions / ideas not done

- Other files' gates could join the chain at police.asm:623 (foot.asm:407, gun.asm:51, main.asm:207,
  pickups.asm:99, 371, 674, 1109, 1150, status.asm:406): each becomes `ldx #n` + `.byte $2c` in the chain and
  two table bytes, ~5 bytes saved each (~45). The chain entries have to sit together, before the tail.
- The band's reasons (io_more, 265 bytes) packed 5 bits a character would save ~80 bytes for a ~45-byte
  decoder (net ~35), but needs a packer in 64tass or a tool; not done.
- people.asm:556-571 and police's seat_officer both test a point against the window with two in_sight calls;
  a two-axis helper in people.asm would save ~20 there (not my file).
- heli.asm: all its pieces are packed into screen rows and font characters that are full; nothing found that
  frees measured room without moving code into those full places. tile_room1 (13 free) could take heli's
  `close` + `where` together only with 19 bytes.
