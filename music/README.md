# Music

## Our own tunes

Tunes written for this game are text files here, committed and licensed like the code (GPL-2.0-or-later).
`tools/tune.mjs` says how they are written and compiles them for the title page's player, `src/player.asm`;
`tools/radio.mjs` compiles the car radio's, which has less in it (see there), for `src/radio.asm`, and
Sleazeburg128's radio of several stations from [`stations.txt`](stations.txt), for `src/bank1.asm` and
`src/dial.asm`. Each gives its title, author and copyright: the title page credits its tune in the picture, and in
a car the panel's last row names what the radio plays.

| Where it plays | Title | Author | Copyright | File |
|---|---|---|---|---|
| Title page | SUNSET DRIVE | mselin, written with Claude Code | 2026 mselin | [`sunset.txt`](sunset.txt) |
| The car radio, in play (and on Sleazeburg128's SID FM) | NEON MILE | mselin, written with Claude Code | 2026 mselin | [`neon-mile.txt`](neon-mile.txt) |
| Sleazeburg128's car radio, SID FM | HARBOUR LIGHTS | mselin, written with Claude Code | 2026 mselin | [`harbour-lights.txt`](harbour-lights.txt) |
| Sleazeburg128's car radio, HONK GOLD | BACKHANDER BOOGIE | mselin, written with Claude Code | 2026 mselin | [`backhander-boogie.txt`](backhander-boogie.txt) |
| Sleazeburg128's car radio, KICKBACK FM | ELECTION NIGHT | mselin, written with Claude Code | 2026 mselin | [`election-night.txt`](election-night.txt) |

## Tunes from the High Voltage SID Collection

The music test builds (`make music`) play a tune that is **not part of this repository and not covered by its
licence**. They remain the property of their copyright holders.

| Where it plays | Title | Author | Copyright | Source |
|---|---|---|---|---|
| Title screen | Skate or Die (intro) | Rob Hubbard | 1987 Electronic Arts | [HVSC 139169](https://www.hvsc.c64.org/search?sid=139169) |
| In the game, until 21 November 2026 | Nemesis the Warlock | Rob Hubbard | 1987 Martech | [HVSC 130260](https://www.hvsc.c64.org/search?sid=130260) |

The game no longer plays a tune from the collection: its code now runs from `$e000`, where the in-game tune
played from, and its car radio plays our own (above). Only the end-to-end tests still build a tune into the
game's city viewer, with a made-up tune of their own.

## The rules this project keeps

- **The tune files are never committed.** `make music` downloads them from the
  [High Voltage SID Collection](https://www.hvsc.c64.org) into `.cache/sid/`, which git ignores.
- **Programs built with them are test builds.** `build/sleazeburg64-music.prg` contains the title tune, so they are for trying things out on your own machine and
  are not to be published. CI does not build or upload them.
- **Title, author and copyright always travel with the tune.** They are recorded in `tunes.json`, the build
  refuses a tune file whose own header says something different, and the program shows them on screen: on the
  title screen, and in the city viewer's panel while a tune plays there.
- **Any tune file that is ever stored here as an asset** gets a row in the table above and an entry in
  `tunes.json` with the same fields, and is shown on screen the same way.

`tunes.json` also pins each file's SHA-256, so a build always uses exactly the tune that was checked.
